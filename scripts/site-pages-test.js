// Checks the public site pages' server parts: the Pricing waitlist, the sign-up list, the Showcase API and its media
// files, and that the new pages load. Run: node scripts/site-pages-test.js
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0;
const check = (ok, label, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) fails++;
};

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'koorpu-site-'));
// A showcase with one listed video and one unlisted file next to it.
fs.mkdirSync(path.join(data, 'showcase'));
fs.writeFileSync(path.join(data, 'showcase', 'demo-after.mp4'), 'fake mp4');
fs.writeFileSync(path.join(data, 'showcase', 'secret.mp4'), 'not listed');
fs.writeFileSync(path.join(data, 'showcase', 'showcase.json'), JSON.stringify([
  { id: 'demo', title: 'Demo edit', category: 'clinics', durationSec: 42, after: 'demo-after.mp4', before: 'missing-before.mp4', poster: null },
  { id: 'gone', title: 'Files missing', category: 'podcasts', after: 'gone-after.mp4' },
]));

const port = 3996;
const child = spawn(process.execPath, ['server/index.js'], {
  cwd: root,
  env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: data, GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '', AUTH_REQUIRED: 'true', DEMO_MODE: 'true', SHEETS_WEBHOOK_URL: '', EMAIL_PROVIDER: 'dry_run', SMTP_USER: '', SMTP_PASS: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let out = '';
child.stdout.on('data', (d) => (out += d));
child.stderr.on('data', (d) => (out += d));
for (let i = 0; i < 60 && !out.includes('running at'); i++) await new Promise((r) => setTimeout(r, 200));
const base = `http://127.0.0.1:${port}`;
const req = (p, opts = {}) => fetch(base + p, { redirect: 'manual', ...opts });
const post = (p, body, headers = {}) => req(p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

try {
  // Pages: public, served by the single-page app.
  for (const p of ['/', '/showcase', '/pricing', '/about', '/some-missing-page']) {
    const r = await req(p);
    check(r.status === 200 && (r.headers.get('content-type') || '').includes('text/html'), `${p} loads without sign-in`, String(r.status));
  }

  // Showcase API: public, only entries whose files exist, URLs instead of file names.
  const sc = await req('/api/showcase');
  const { videos } = await sc.json();
  check(sc.status === 200 && videos.length === 1, 'showcase lists only videos whose files exist', `${videos.length}`);
  check(videos[0]?.afterUrl === '/showcase-media/demo-after.mp4' && videos[0].beforeUrl === null, 'showcase gives media URLs and drops a missing before clip');
  check(videos[0]?.categoryLabel === 'Doctors & clinics', 'showcase adds the category label');
  check((await req('/showcase-media/demo-after.mp4')).status === 200, 'a listed showcase file is served');
  check((await req('/showcase-media/secret.mp4')).status === 404, 'an unlisted file in the folder is not served');
  check((await req('/showcase-media/showcase.json')).status === 404, 'showcase.json itself is not served');
  check((await req('/showcase-media/..%2F..%2Fusers.json')).status === 404, 'path tricks are refused');

  // Waitlist: public, validated, saved once, cross-site blocked, rate-limited.
  let r = await post('/api/waitlist', { email: 'Fan@Example.com', plan: 'pro' });
  check(r.status === 200, 'waitlist accepts a valid email and plan', String(r.status));
  r = await post('/api/waitlist', { email: 'fan@example.com', plan: 'pro' });
  check(r.status === 200, 'joining twice is fine');
  check((await post('/api/waitlist', { email: 'not-an-email', plan: 'pro' })).status === 400, 'bad email refused');
  check((await post('/api/waitlist', { email: 'a@b.co', plan: 'enterprise' })).status === 400, 'unknown plan refused');
  check((await post('/api/waitlist', { email: 'a@b.co', plan: 'max' }, { Origin: 'https://evil.example' })).status === 403, 'cross-site waitlist post blocked');
  const list = JSON.parse(fs.readFileSync(path.join(data, 'signups.json'), 'utf8'));
  check(list.length === 1 && list[0].email === 'fan@example.com' && list[0].source === 'pricing-waitlist' && list[0].plan === 'pro', 'sign-up saved once, lower-cased, with source and plan');
  await post('/api/waitlist', { email: 'b@b.co', plan: 'max' });
  await post('/api/waitlist', { email: 'c@b.co', plan: 'max' });
  r = await post('/api/waitlist', { email: 'd@b.co', plan: 'max' });
  check(r.status === 429, 'waitlist is rate-limited (5 per hour per address)', String(r.status));

  check(out.includes('Sign-up list: local file only'), 'start-up log names the sign-up list mode');
  // Still protected: the editor API needs sign-in.
  check((await req('/api/jobs')).status === 401, 'editor API still needs sign-in');
} finally {
  child.kill();
  await new Promise((r) => setTimeout(r, 300));
  fs.rmSync(data, { recursive: true, force: true, maxRetries: 3 });
}

// recordSignup on its own: Google sign-in rows and formula-looking names.
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'koorpu-signups-'));
process.env.SHEETS_WEBHOOK_URL = 'https://example.com/not-a-google-script';
const { recordSignup, sheetsMode } = await import('../server/signups.js');
check(sheetsMode() === 'local file only', 'a non-Google webhook URL is ignored');
check(recordSignup({ email: 'user@gmail.com', name: 'User\u0000 Name', source: 'google-signin' }).ok, 'Google sign-in recorded');
check(recordSignup({ email: 'user@gmail.com', name: 'User', source: 'google-signin' }).duplicate, 'same Google user is not saved twice');
check(!recordSignup({ email: 'x', source: 'google-signin' }).ok, 'bad email refused');
const saved = JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR, 'signups.json'), 'utf8'));
check(saved.length === 1 && saved[0].name === 'User  Name', 'control characters removed from names');
fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });

console.log(fails ? `\n${fails} check(s) failed` : '\nAll site page checks passed');
process.exit(fails ? 1 : 0);
