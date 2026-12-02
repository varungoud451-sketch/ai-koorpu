// Google login (OAuth 2.0 authorization-code flow) with a signed, HttpOnly session cookie.
// When GOOGLE_CLIENT_ID/SECRET are not set, login is off and every request runs as the local user.
import crypto from 'node:crypto';
import { config, authEnabled, isProduction } from './config.js';
import { upsertGoogleUser, getUser, LOCAL_USER, quotaFor } from './users.js';

const SESSION_COOKIE = 'koorpu_session';
const STATE_COOKIE = 'koorpu_oauth_state';
const SESSION_DAYS = 30;

// ---------- cookies ----------

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function cookie(name, value, { maxAge, req }) {
  const secure = isProduction || req.secure || req.headers['x-forwarded-proto'] === 'https';
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

const sign = (data) => crypto.createHmac('sha256', config.sessionSecret).update(data).digest('base64url');

function makeSession(userId) {
  const body = Buffer.from(JSON.stringify({ uid: userId, exp: Date.now() + SESSION_DAYS * 86400000 })).toString('base64url');
  return `${body}.${sign(body)}`;
}

function readSession(token) {
  if (!token || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  const expected = sign(body);
  if (mac.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  try {
    const s = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return s.exp > Date.now() ? s : null;
  } catch {
    return null;
  }
}

// ---------- middleware ----------

/** Sets req.user (or null). With login off, everyone is the local user. */
export function attachUser(req, _res, next) {
  if (!authEnabled) {
    req.user = LOCAL_USER;
    return next();
  }
  const s = readSession(parseCookies(req.headers.cookie)[SESSION_COOKIE]);
  req.user = s ? getUser(s.uid) : null;
  next();
}

export function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please sign in with Google to continue.' });
  next();
}

/** Blocks a new edit (and its uploads) once the free edits are used up. */
export function requireQuota(req, res, next) {
  const q = quotaFor(req.user.id);
  if (q.limited && q.left <= 0) {
    return res.status(403).json({ error: `You’ve used your ${q.limit} free edits.`, code: 'quota_exhausted' });
  }
  next();
}

/** Extra CSRF protection on top of SameSite=Lax: state-changing requests must come from this site. */
export function sameOriginOnly(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (!origin) return next(); // same-origin fetches from older browsers / curl
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  try {
    if (new URL(origin).host === host) return next();
  } catch {
    /* fall through */
  }
  res.status(403).json({ error: 'Cross-site request blocked.' });
}

// ---------- routes ----------

function redirectUri(req) {
  const base = config.publicUrl || `${req.headers['x-forwarded-proto'] || req.protocol}://${req.headers['x-forwarded-host'] || req.headers.host}`;
  return `${base}/auth/google/callback`;
}

export function authRoutes(app) {
  app.get('/api/me', (req, res) => {
    const q = req.user ? quotaFor(req.user.id) : { limited: authEnabled, used: 0, left: null, limit: config.freeEdits };
    res.json({
      authEnabled,
      user: req.user && req.user.id !== LOCAL_USER.id ? { name: req.user.name, email: req.user.email, picture: req.user.picture } : null,
      quota: q,
    });
  });

  app.get('/auth/google', (req, res) => {
    if (!authEnabled) return res.redirect('/');
    const state = crypto.randomBytes(16).toString('hex');
    const params = new URLSearchParams({
      client_id: config.google.clientId,
      redirect_uri: redirectUri(req),
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    });
    res.set('Set-Cookie', cookie(STATE_COOKIE, state, { maxAge: 600, req }));
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
  });

  app.get('/auth/google/callback', async (req, res) => {
    const fail = (msg) => res.status(400).type('html').send(`<p>Sign-in failed: ${msg.replace(/[<>&]/g, '')}</p><p><a href="/">Back to AI Koorpu</a></p>`);
    if (!authEnabled) return res.redirect('/');
    const expected = parseCookies(req.headers.cookie)[STATE_COOKIE];
    if (!req.query.code || !req.query.state || req.query.state !== expected) return fail('the sign-in link expired or was tampered with. Please try again.');
    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code: String(req.query.code),
          client_id: config.google.clientId,
          client_secret: config.google.clientSecret,
          redirect_uri: redirectUri(req),
          grant_type: 'authorization_code',
        }),
        signal: AbortSignal.timeout(15000),
      });
      const tokens = await tokenRes.json();
      if (!tokenRes.ok || !tokens.id_token) return fail(tokens.error_description || tokens.error || 'Google did not return an ID token.');
      // The ID token came straight from Google's token endpoint over TLS, so its claims can be trusted;
      // still check audience, issuer, expiry and verified email.
      const claims = JSON.parse(Buffer.from(tokens.id_token.split('.')[1], 'base64url').toString('utf8'));
      if (claims.aud !== config.google.clientId) return fail('token was issued for a different app.');
      if (!['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss)) return fail('unexpected token issuer.');
      if (claims.exp * 1000 < Date.now()) return fail('token expired.');
      if (!claims.email_verified) return fail('your Google email address is not verified.');
      const user = upsertGoogleUser({ sub: claims.sub, email: claims.email, name: claims.name || claims.email, picture: claims.picture || '' });
      res.set('Set-Cookie', [
        cookie(SESSION_COOKIE, makeSession(user.id), { maxAge: SESSION_DAYS * 86400, req }),
        cookie(STATE_COOKIE, '', { maxAge: 0, req }),
      ]);
      res.redirect('/#start');
    } catch (err) {
      fail(`could not reach Google (${err.message}).`);
    }
  });

  app.post('/auth/logout', (req, res) => {
    res.set('Set-Cookie', cookie(SESSION_COOKIE, '', { maxAge: 0, req }));
    res.json({ ok: true });
  });
}
