// Access-flow checks for AUTH_REQUIRED / DEMO_MODE against throwaway servers. Run: node scripts/access-test.js
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0;
const check = (ok, label, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) fails++;
};

async function withServer(env, port, fn) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'koorpu-access-'));
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: root,
    // Explicit values override anything in .env (dotenv never overwrites existing variables).
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: data, GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  for (let i = 0; i < 60 && !out.includes('running at'); i++) await new Promise((r) => setTimeout(r, 200));
  const base = `http://127.0.0.1:${port}`;
  const req = (p, opts = {}) => fetch(base + p, { redirect: 'manual', ...opts });
  try {
    await fn(req);
  } finally {
    child.kill();
    fs.rmSync(data, { recursive: true, force: true, maxRetries: 3 });
  }
}

console.log('— AUTH_REQUIRED=true, DEMO_MODE=true, no Google credentials (your local setup)');
await withServer({ AUTH_REQUIRED: 'true', DEMO_MODE: 'true' }, 3991, async (req) => {
  const home = await req('/');
  check(home.status === 200, 'Home "/" is public (200)');
  for (const p of ['/studio', '/edits', '/settings']) {
    const r = await req(p);
    check(r.status === 302 && r.headers.get('location') === `/signin?next=${encodeURIComponent(p)}`, `${p} signed out → redirect to /signin?next=${p}`, `${r.status} ${r.headers.get('location')}`);
  }
  check((await req('/signin')).status === 200 && (await req('/terms')).status === 200, '/signin and /terms are public');
  for (const [m, p] of [['GET', '/api/jobs'], ['POST', '/api/drafts'], ['POST', '/api/jobs'], ['GET', '/api/jobs/abcd1234-x'], ['POST', '/api/jobs/abcd1234-x/chat'], ['GET', '/api/jobs/abcd1234-x/events']]) {
    const r = await req(p, { method: m });
    check(r.status === 401, `${m} ${p} without a session → 401`, String(r.status));
  }
  const me = await (await req('/api/me')).json();
  check(me.authRequired && me.demoMode && !me.googleConfigured && !me.user && !me.canUseStudio, '/api/me: sign-in required, demo on, Google not configured, signed out');
  const g = await req('/auth/google?next=/studio');
  check(g.status === 302 && g.headers.get('location').startsWith('/signin?error=google_not_configured'), 'Google button without credentials → friendly message on /signin (no error page)');

  const guest = await req('/auth/guest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ next: '/studio' }) });
  const setCookie = guest.headers.get('set-cookie') || '';
  const gj = await guest.json();
  check(guest.status === 200 && gj.next === '/studio', 'Continue as guest works and returns to /studio');
  check(/koorpu_session=/.test(setCookie) && !/Max-Age/i.test(setCookie) && /HttpOnly/.test(setCookie), 'guest session is a browser-session cookie (ends when the browser closes)');
  const cookie = setCookie.split(';')[0];
  const meG = await (await req('/api/me', { headers: { cookie } })).json();
  check(meG.user?.kind === 'guest' && meG.canUseStudio && meG.quota.limited && meG.quota.left === 3, 'guest has the same limit as a new user (3 edits)', JSON.stringify(meG.quota));
  check((await req('/studio', { headers: { cookie } })).status === 200, 'guest can open /studio');
  const d = await req('/api/drafts', { method: 'POST', headers: { cookie } });
  check(d.status === 201, 'guest can upload (create a draft)');
  check((await req('/api/jobs', { headers: { cookie } })).status === 200, 'guest can list My edits');
  const evilNext = await req('/auth/guest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ next: '//evil.com' }) });
  check((await evilNext.json()).next === '/studio', 'open-redirect attempt (next=//evil.com) is ignored');
  const other = (await req('/auth/guest', { method: 'POST' })).headers.get('set-cookie').split(';')[0];
  const dj = await d.json();
  check((await req(`/api/jobs/${dj.id}`, { headers: { cookie: other } })).status === 404, "another guest can't see this guest's job");
});

console.log('\n— AUTH_REQUIRED=true, DEMO_MODE=false');
await withServer({ AUTH_REQUIRED: 'true', DEMO_MODE: 'false' }, 3992, async (req) => {
  const me = await (await req('/api/me')).json();
  check(me.demoMode === false, 'demo mode off is reported to the UI (guest button hidden)');
  check((await req('/auth/guest', { method: 'POST' })).status === 404, 'guest sign-in is refused');
  check((await req('/studio')).status === 302, '/studio still redirects to /signin');
});

console.log('\n— AUTH_REQUIRED=true with Google configured');
await withServer({ AUTH_REQUIRED: 'true', DEMO_MODE: 'false', GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'x', PUBLIC_URL: 'http://localhost:3000' }, 3993, async (req) => {
  const r = await req('/auth/google?next=%2Fedits');
  const loc = r.headers.get('location') || '';
  const cookies = r.headers.get('set-cookie') || '';
  check(r.status === 302 && loc.includes('accounts.google.com') && loc.includes(encodeURIComponent('http://localhost:3000/auth/google/callback')), 'Google button goes to Google with the localhost callback');
  check(/koorpu_next=%2Fedits/.test(cookies), 'the destination (/edits) is remembered for after sign-in');
  const cb = await req('/auth/google/callback?error=access_denied', { headers: { cookie: 'koorpu_next=%2Fedits' } });
  check(cb.status === 302 && cb.headers.get('location').startsWith('/signin?error=google_cancelled'), 'cancelling on Google returns to /signin with a gentle message');
});

console.log('\n— AUTH_REQUIRED=false (single local user)');
await withServer({ AUTH_REQUIRED: 'false' }, 3994, async (req) => {
  check((await req('/studio')).status === 200, '/studio opens without sign-in');
  check((await req('/api/drafts', { method: 'POST' })).status === 201, 'API works as the local user');
});

console.log(fails ? `\n${fails} FAILED` : '\nAll access checks passed');
process.exit(fails ? 1 : 0);
