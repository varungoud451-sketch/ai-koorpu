// Sign-in: Google (OAuth 2.0 authorization-code flow) and, in DEMO_MODE, a guest account.
// Sessions are signed, HttpOnly cookies. When AUTH_REQUIRED is off, everyone is the local user.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config, authRequired, demoMode, googleConfigured, isProduction, DATA_DIR } from './config.js';
import { recordSignup } from './signups.js';
import { upsertGoogleUser, createGuestUser, getUser, LOCAL_USER, quotaFor, getWhatsApp } from './users.js';
import { planOf, realPlanOf, featuresFor, entitlementsFor } from './plans.js';
import { PLAN_LABELS } from './products.js';

const SESSION_COOKIE = 'koorpu_session';
const STATE_COOKIE = 'koorpu_oauth_state';
const NEXT_COOKIE = 'koorpu_next';
const SESSION_DAYS = 30;

// Step-by-step record of Google sign-ins (DATA_DIR/google-signin.log, git-ignored), so a failed sign-in shows where it
// stopped. No codes, tokens or emails are written; the file is cut to the last 200 lines.
const AUTH_LOG = path.join(DATA_DIR, 'google-signin.log');
function authLog(req, step) {
  try {
    const ua = String(req.headers['user-agent'] || '').replace(/[^\x20-\x7e]/g, '').slice(0, 120);
    const line = `${new Date().toISOString()}  ${step}  host=${req.headers.host || '?'}  browser=${ua}\n`;
    let old = '';
    try { old = fs.readFileSync(AUTH_LOG, 'utf8'); } catch { /* first line */ }
    fs.writeFileSync(AUTH_LOG, (old + line).split('\n').slice(-201).join('\n'));
    console.log(`[google sign-in] ${step}`);
  } catch {
    /* logging must never break sign-in */
  }
}

// Pages that need a signed-in user. Visiting one signed out redirects to /signin?next=<page>.
export const PROTECTED_PAGES = ['/studio', '/edits', '/music', '/skills', '/settings'];

// ---------- cookies ----------

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) {
      try {
        out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        /* ignore malformed cookie */
      }
    }
  }
  return out;
}

/** maxAge null = session cookie (deleted when the browser closes). */
function cookie(name, value, { maxAge, req }) {
  const secure = isProduction || req.secure || req.headers['x-forwarded-proto'] === 'https';
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax${maxAge === null ? '' : `; Max-Age=${maxAge}`}${secure ? '; Secure' : ''}`;
}

const sign = (data) => crypto.createHmac('sha256', config.sessionSecret).update(data).digest('base64url');

function makeSession(userId, days) {
  const body = Buffer.from(JSON.stringify({ uid: userId, exp: Date.now() + days * 86400000 })).toString('base64url');
  return `${body}.${sign(body)}`;
}

function readSession(token) {
  if (!token || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  const expected = sign(body);
  if (!mac || mac.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  try {
    const s = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return s.exp > Date.now() ? s : null;
  } catch {
    return null;
  }
}

/** Only allow same-site paths like "/studio" as a post-login destination (no "//evil.com"). */
export function safeNext(v) {
  const s = String(v || '');
  return /^\/(?!\/)[\w\-/?=&#.%]*$/.test(s) && !s.startsWith('/auth/') ? s : '/studio';
}

// ---------- middleware ----------

/** Sets req.user (or null). With AUTH_REQUIRED off, everyone is the local user. */
export function attachUser(req, _res, next) {
  if (!authRequired) {
    req.user = LOCAL_USER;
    return next();
  }
  const s = readSession(parseCookies(req.headers.cookie)[SESSION_COOKIE]);
  const u = s ? getUser(s.uid) : null;
  // A guest session only works while demo mode is on.
  req.user = u && (u.kind !== 'guest' || demoMode) ? u : null;
  next();
}

export function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please sign in to continue.', code: 'signin_required' });
  next();
}

/** Server-side guard for app pages: signed-out visitors go to /signin and come back afterwards. */
export function protectPages(req, res, next) {
  if (req.method !== 'GET' || req.user) return next();
  const isProtected = PROTECTED_PAGES.some((p) => req.path === p || req.path.startsWith(`${p}/`));
  if (!isProtected) return next();
  res.redirect(302, `/signin?next=${encodeURIComponent(req.originalUrl)}`);
}

/** Blocks a new edit (and its uploads) once the free edits are used up. */
export function requireQuota(req, res, next) {
  const q = quotaFor(req.user.id);
  if (q.limited && q.left <= 0) {
    const paid = q.credits?.some((c) => c.plan !== 'free');
    return res.status(403).json({ error: paid ? 'You’ve used all your edits. Buy more on the Pricing page.' : `You’ve used your ${q.limit} free edits. Get 3 more without a watermark for ₹25 on the Pricing page.`, code: 'quota_exhausted' });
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

function planLabelFor(user) {
  if (!user || user.id === LOCAL_USER.id) return user ? 'Unlimited' : 'Free';
  const plan = planOf(user);
  if (plan !== 'free') return PLAN_LABELS[plan];
  return quotaFor(user.id).credits?.some((c) => c.plan === 'feel_it' && c.left > 0) ? PLAN_LABELS.feel_it : PLAN_LABELS.free;
}

export function authRoutes(app) {
  app.get('/api/me', (req, res) => {
    const signedIn = Boolean(req.user && req.user.id !== LOCAL_USER.id);
    res.json({
      authRequired,
      demoMode,
      googleConfigured,
      // Kept for older clients.
      authEnabled: authRequired,
      user: signedIn
        ? { name: req.user.name, email: req.user.email, picture: req.user.picture, kind: req.user.kind || 'google' }
        : null,
      // With sign-in off, the local user can always use the Studio.
      canUseStudio: Boolean(req.user),
      quota: req.user ? quotaFor(req.user.id) : { limited: true, used: 0, left: config.freeEdits, limit: config.freeEdits },
      plan: planOf(req.user),
      // Name for the account menu: the best active paid plan, "Feel It" while its edits last, else Free.
      planLabel: planLabelFor(req.user),
      features: featuresFor(req.user),
      // What the plan unlocks (src/config/plans.js), and in demo mode the plan chosen with "View as plan".
      entitlements: entitlementsFor(req.user),
      realPlan: realPlanOf(req.user),
      viewAs: demoMode && req.user?.viewAs ? req.user.viewAs : null,
      // Show the "Get updates on WhatsApp" step once, after the first Google sign-in (until saved or skipped).
      whatsappOnboarding: req.user?.kind === 'google' && !getWhatsApp(req.user.id).wa_onboarded,
    });
  });

  app.get('/auth/google', (req, res) => {
    const next = safeNext(req.query.next);
    if (!authRequired) return res.redirect(next);
    if (!googleConfigured) return res.redirect(`/signin?error=google_not_configured&next=${encodeURIComponent(next)}`);
    const state = crypto.randomBytes(16).toString('hex');
    const params = new URLSearchParams({
      client_id: config.google.clientId,
      redirect_uri: redirectUri(req),
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    });
    res.set('Set-Cookie', [cookie(STATE_COOKIE, state, { maxAge: 600, req }), cookie(NEXT_COOKIE, next, { maxAge: 600, req })]);
    authLog(req, `1 sent to Google (redirect_uri ${redirectUri(req)})`);
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
  });

  app.get('/auth/google/callback', async (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    const next = safeNext(cookies[NEXT_COOKIE]);
    const fail = (code) => res.redirect(`/signin?error=${code}&next=${encodeURIComponent(next)}`);
    if (!authRequired || !googleConfigured) return res.redirect('/signin');
    authLog(req, `2 back from Google: code=${req.query.code ? 'yes' : 'no'} error=${String(req.query.error || 'none').slice(0, 60)} state=${!req.query.state ? 'missing' : req.query.state === cookies[STATE_COOKIE] ? 'ok' : cookies[STATE_COOKIE] ? 'mismatch' : 'no-cookie'}`);
    if (req.query.error) return fail('google_cancelled'); // user pressed Cancel on Google's screen
    if (!req.query.code || !req.query.state || req.query.state !== cookies[STATE_COOKIE]) return fail('expired');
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
      if (!tokenRes.ok || !tokens.id_token) {
        console.warn('Google token exchange failed:', tokens.error, tokens.error_description);
        authLog(req, `3 token exchange failed: ${String(tokens.error || tokenRes.status).slice(0, 60)} ${String(tokens.error_description || '').slice(0, 120)}`);
        return fail('google_failed');
      }
      // The ID token came straight from Google's token endpoint over TLS, so its claims can be trusted;
      // still check audience, issuer, expiry and verified email.
      const claims = JSON.parse(Buffer.from(tokens.id_token.split('.')[1], 'base64url').toString('utf8'));
      const valid = claims.aud === config.google.clientId
        && ['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss)
        && claims.exp * 1000 > Date.now();
      if (!valid) {
        authLog(req, '3 ID token not valid');
        return fail('google_failed');
      }
      if (!claims.email_verified) return fail('email_unverified');
      const user = upsertGoogleUser({ sub: claims.sub, email: claims.email, name: claims.name || claims.email, picture: claims.picture || '' });
      try {
        recordSignup({ email: claims.email, name: claims.name || '', source: 'google-signin', page: next });
      } catch (err) {
        console.warn('[signups] could not record a sign-in:', err.message);
      }
      res.set('Set-Cookie', [
        cookie(SESSION_COOKIE, makeSession(user.id, SESSION_DAYS), { maxAge: SESSION_DAYS * 86400, req }),
        cookie(STATE_COOKIE, '', { maxAge: 0, req }),
        cookie(NEXT_COOKIE, '', { maxAge: 0, req }),
      ]);
      authLog(req, '4 signed in OK');
      res.redirect(next);
    } catch (err) {
      authLog(req, `3 error: ${String(err.message).slice(0, 120)}`);
      console.warn('Google sign-in error:', err.message);
      fail('google_unreachable');
    }
  });

  // Demo mode: a guest account for this browser session (same 3 free edits as a new user).
  app.post('/auth/guest', (req, res) => {
    if (!authRequired) return res.json({ ok: true, next: safeNext(req.body?.next) });
    if (!demoMode) return res.status(404).json({ error: 'Guest access is not available.' });
    const user = createGuestUser(crypto.randomBytes(12).toString('hex'));
    // Session cookie (no Max-Age): the guest account ends when the browser is closed. Token valid for 1 day max.
    res.set('Set-Cookie', cookie(SESSION_COOKIE, makeSession(user.id, 1), { maxAge: null, req }));
    res.json({ ok: true, next: safeNext(req.body?.next) });
  });

  app.post('/auth/logout', (req, res) => {
    res.set('Set-Cookie', cookie(SESSION_COOKIE, '', { maxAge: 0, req }));
    res.json({ ok: true });
  });
}
