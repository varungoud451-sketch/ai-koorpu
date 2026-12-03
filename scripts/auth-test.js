// Checks login protection, owner-only jobs and the free-edit limit against a throwaway server.
// Run: node scripts/auth-test.js   (starts its own server on port 3999 with test settings)
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'koorpu-auth-'));
const SECRET = 'test-secret-' + crypto.randomBytes(8).toString('hex');
const PORT = 3999;
const BASE = `http://127.0.0.1:${PORT}`;

// Two users: alice has 1 edit left, bob has used all 3.
fs.writeFileSync(path.join(data, 'users.json'), JSON.stringify({
  'google:alice': { id: 'google:alice', email: 'alice@example.com', name: 'Alice', completed: ['j1', 'j2'], jobs: ['j1', 'j2'] },
  'google:bob': { id: 'google:bob', email: 'bob@example.com', name: 'Bob', completed: ['j1', 'j2', 'j3'], jobs: ['j1', 'j2', 'j3'] },
}));
const session = (uid) => {
  const body = Buffer.from(JSON.stringify({ uid, exp: Date.now() + 3600e3 })).toString('base64url');
  return `koorpu_session=${body}.${crypto.createHmac('sha256', SECRET).update(body).digest('base64url')}`;
};

const server = spawn(process.execPath, ['server/index.js'], {
  cwd: root,
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: data, GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'test-secret', SESSION_SECRET: SECRET, PUBLIC_URL: 'https://ai-koorpu.fly.dev', FREE_EDITS: '3' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
server.stdout.on('data', (d) => (log += d));
server.stderr.on('data', (d) => (log += d));
for (let i = 0; i < 50 && !log.includes('running at'); i++) await new Promise((r) => setTimeout(r, 200));

let fails = 0;
const check = (ok, label, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) fails++;
};
const req = (p, opts = {}) => fetch(BASE + p, { redirect: 'manual', ...opts });

try {
  check((await req('/health')).status === 200 && (await (await req('/health')).text()) === 'OK', '/health returns 200 OK');
  const me = await (await req('/api/me')).json();
  check(me.authEnabled === true && me.user === null, '/api/me: login on, signed out');
  check((await req('/api/drafts', { method: 'POST' })).status === 401, 'upload/draft route needs login (401)');
  check((await req('/api/jobs', { method: 'POST' })).status === 401, 'one-shot upload route needs login (401)');
  check((await req('/api/jobs/abc12345-0000/result')).status === 401, 'result download needs login (401)');
  const r = await req('/auth/google');
  const loc = r.headers.get('location') || '';
  check(r.status === 302 && loc.startsWith('https://accounts.google.com/o/oauth2/v2/auth') && loc.includes(encodeURIComponent('https://ai-koorpu.fly.dev/auth/google/callback')),
    'Sign in redirects to Google with the production callback URL');
  check(/koorpu_oauth_state=.*HttpOnly.*SameSite=Lax/.test(r.headers.get('set-cookie') || ''), 'OAuth state cookie is HttpOnly + SameSite=Lax');
  const forged = await req('/auth/google/callback?code=x&state=forged');
  check(forged.status === 302 && (forged.headers.get('location') || '').startsWith('/signin?error=expired') && !/koorpu_session=[^;]+./.test(forged.headers.get('set-cookie') || ''), 'callback rejects a forged state (no session, back to /signin)');
  const tampered = session('google:bob').replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
  check((await req('/api/drafts', { method: 'POST', headers: { cookie: tampered } })).status === 401, 'tampered session cookie rejected');

  const alice = { cookie: session('google:alice') };
  const meA = await (await req('/api/me', { headers: alice })).json();
  check(meA.user?.email === 'alice@example.com' && meA.quota.left === 1, 'Alice signed in with 1 of 3 edits left', JSON.stringify(meA.quota));
  const draft = await req('/api/drafts', { method: 'POST', headers: alice });
  const d = await draft.json();
  check(draft.status === 201 && d.id, 'Alice can create a draft (upload)');
  check((await req(`/api/jobs/${d.id}`, { headers: { cookie: session('google:bob') } })).status === 404, "Bob can't see Alice's job");
  check((await req(`/api/jobs/${d.id}`, { headers: alice })).status === 200, 'Alice can see her own job');
  const evil = await req('/api/drafts', { method: 'POST', headers: { ...alice, origin: 'https://evil.example.com' } });
  check(evil.status === 403, 'cross-site POST blocked');

  const bob = { cookie: session('google:bob') };
  const bd = await req('/api/drafts', { method: 'POST', headers: bob });
  const bj = await bd.json();
  check(bd.status === 403 && bj.code === 'quota_exhausted', 'Bob (3/3 used) is blocked from starting another edit', bj.error);
  // Bob can't sneak around the limit with the one-shot upload route either.
  check((await req('/api/jobs', { method: 'POST', headers: bob })).status === 403, 'Bob blocked on the one-shot upload route too');

  // Alice's last edit: an in-progress edit counts, so she can't start two at once.
  const users = JSON.parse(fs.readFileSync(path.join(data, 'users.json'), 'utf8'));
  const jobDir = path.join(data, 'jobs', 'fakejob-0001');
  fs.mkdirSync(jobDir, { recursive: true });
  fs.writeFileSync(path.join(jobDir, 'job.json'), JSON.stringify({ id: 'fakejob-0001', status: 'awaiting_approval', owner: 'google:alice', files: { reference: null, footage: [] }, stage: 'planning' }));
  users['google:alice'].jobs.push('fakejob-0001');
  fs.writeFileSync(path.join(data, 'users.json'), JSON.stringify(users));
  console.log('  (restart with Alice having one edit in progress)');
} finally {
  server.kill();
}

// Restart so the server re-reads users.json, then check the in-progress count.
const server2 = spawn(process.execPath, ['server/index.js'], {
  cwd: root,
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: data, GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'test-secret', SESSION_SECRET: SECRET, PUBLIC_URL: 'https://ai-koorpu.fly.dev', FREE_EDITS: '3' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log2 = '';
server2.stdout.on('data', (d) => (log2 += d));
for (let i = 0; i < 50 && !log2.includes('running at'); i++) await new Promise((r) => setTimeout(r, 200));
try {
  const meA = await (await fetch(`${BASE}/api/me`, { headers: { cookie: session('google:alice') } })).json();
  check(meA.quota.left === 0, 'an edit in progress counts toward the limit', JSON.stringify(meA.quota));
  check((await fetch(`${BASE}/api/drafts`, { method: 'POST', headers: { cookie: session('google:alice') } })).status === 403, 'so Alice cannot start a 4th edit in parallel');
} finally {
  server2.kill();
  fs.rmSync(data, { recursive: true, force: true });
}
console.log(fails ? `\n${fails} FAILED` : '\nAll auth checks passed');
process.exit(fails ? 1 : 0);
