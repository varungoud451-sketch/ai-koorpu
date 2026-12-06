// Checks plan-based exports: each plan can export what it should and gets HTTP 402 (naming the plan) for what it should
// not; real renders at the chosen size and frame rate, caption files, captions-only WebM with transparency, the cache,
// and the demo "View as plan" switch. Needs samples/clip1.mp4 (node scripts/make-samples.js). Run: node scripts/export-test.js
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0;
const check = (ok, label, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) fails++;
};
const sample = path.join(root, 'samples', 'clip1.mp4');
if (!fs.existsSync(sample)) {
  console.log('samples/clip1.mp4 is missing: run node scripts/make-samples.js first.');
  process.exit(1);
}

// ---------- config rules (no server) ----------
const cfg = await import('../src/config/plans.js');
check(cfg.requiredPlanFor('export.resolution:1080p') === 'pro' && cfg.requiredPlanFor('export.resolution:4k') === 'creator', '1080p needs Pro, 4K needs Creator');
check(cfg.requiredPlanFor('export.fps:60') === 'pro' && cfg.requiredPlanFor('export.quality:high') === 'pro', '60 fps and High quality need Pro');
check(cfg.requiredPlanFor('export.format:srt') === 'pro' && cfg.requiredPlanFor('export.format:captions_only') === 'pro', 'caption files and captions only need Pro');
check(cfg.planAllows('free', 'export.quality:low') && cfg.planAllows('free', 'export.quality:medium') && !cfg.planAllows('free', 'export.no_watermark'), 'Free: low/medium quality, with watermark');
check(cfg.requiredPlanFor('skills') === 'creator' && cfg.planAllows('pro', 'music.tracks:5') && !cfg.planAllows('pro', 'music.tracks:6') && cfg.planAllows('creator', 'music.tracks:20'), 'music tracks 5 (Pro) / 20 (Creator), skills Creator only');
const sz = cfg.exportSize('1080p', 1080, 1920);
check(sz.width === 1080 && sz.height === 1920 && cfg.exportSize('4k', 1920, 1080).height === 2160 && cfg.exportSize('720p', 1080, 1080).width === 720, 'export sizes keep the edit’s shape');

// ---------- a temporary server with three accounts and one finished edit each ----------
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'koorpu-export-'));
const secret = crypto.randomBytes(24).toString('hex');
const now = Date.now();
const accounts = {
  free: { id: 'google:free1', email: 'free@example.com' },
  pro: { id: 'google:pro1', email: 'pro@example.com', plan: 'pro' },
  creator: { id: 'google:cre1', email: 'creator@example.com', plan: 'max' }, // the old name of Creator still works
};
const users = {};
for (const [k, a] of Object.entries(accounts)) {
  a.job = crypto.randomUUID();
  users[a.id] = { id: a.id, kind: 'google', email: a.email, name: k, picture: '', completed: [a.job], jobs: [a.job], createdAt: now, lastLoginAt: now, ...(a.plan ? { plan: a.plan } : {}) };
  const dir = path.join(data, 'jobs', a.job);
  fs.mkdirSync(path.join(dir, 'footage'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'transcript'));
  fs.copyFileSync(sample, path.join(dir, 'footage', 'clip1.mp4'));
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify({
    width: 1080, height: 1920, fps: 30,
    segments: [{ clip: 'footage/clip1.mp4', in: 0, out: 2.5 }, { clip: 'footage/clip1.mp4', in: 5, out: 7, zoom: 1.1 }],
    captions: { enabled: true, wordsPerCaption: 2, size: 72, position: 'bottom' }, audio: { lufs: -14 },
  }));
  fs.writeFileSync(path.join(dir, 'transcript', 'index.json'), JSON.stringify({ items: [{ role: 'footage', file: 'footage/clip1.mp4', hasAudio: true, words: 'transcript/clip1.json' }] }));
  fs.writeFileSync(path.join(dir, 'transcript', 'clip1.json'), JSON.stringify({ words: [
    { s: 0.2, e: 0.6, w: 'Hello' }, { s: 0.6, e: 1.1, w: 'and' }, { s: 1.1, e: 1.6, w: 'welcome.' },
    { s: 5.2, e: 5.7, w: 'This' }, { s: 5.7, e: 6.2, w: 'is' }, { s: 6.2, e: 6.8, w: 'Koorpu.' },
  ] }));
  fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify({ total: 4.5 }));
  fs.writeFileSync(path.join(dir, 'job.json'), JSON.stringify({
    id: a.job, status: 'done', stage: 'done', progress: 100, version: 1, revisions: 0, owner: a.id, createdAt: now,
    files: { reference: { path: 'reference.mp4' }, footage: [{ path: 'footage/clip1.mp4', name: 'clip1.mp4' }] }, options: {}, watermark: k === 'free', outputSeconds: 4.5,
  }));
  const body = Buffer.from(JSON.stringify({ uid: a.id, exp: now + 86400000 })).toString('base64url');
  a.cookie = `koorpu_session=${body}.${crypto.createHmac('sha256', secret).update(body).digest('base64url')}`;
}
fs.writeFileSync(path.join(data, 'users.json'), JSON.stringify(users));

const port = 3993;
const child = spawn(process.execPath, ['server/index.js'], {
  cwd: root,
  env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: data, SESSION_SECRET: secret, AUTH_REQUIRED: 'true', DEMO_MODE: 'true', GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '', RAZORPAY_KEY_ID: '', UPI_ID: '', SHEETS_WEBHOOK_URL: '', EMAIL_PROVIDER: 'dry_run', SMTP_USER: '', SMTP_PASS: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let out = '';
child.stdout.on('data', (d) => (out += d));
child.stderr.on('data', (d) => (out += d));
for (let i = 0; i < 60 && !out.includes('running at'); i++) await new Promise((r) => setTimeout(r, 200));
const base = `http://127.0.0.1:${port}`;
const call = (who, method, p, body) => fetch(base + p, {
  method, headers: { Cookie: accounts[who].cookie, Origin: base, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
});
const exportAs = async (who, settings) => {
  const r = await call(who, 'POST', `/api/jobs/${accounts[who].job}/export`, settings);
  return { status: r.status, body: await r.json() };
};
async function finish(who, st) {
  let s = st;
  for (let i = 0; i < 240 && ['queued', 'running'].includes(s.status); i++) {
    await new Promise((r) => setTimeout(r, 500));
    s = await (await call(who, 'GET', `/api/jobs/${accounts[who].job}/exports/${st.id}`)).json();
  }
  return s;
}
async function download(who, file) {
  const r = await call(who, 'GET', file.url);
  const f = path.join(data, `dl-${who}-${file.name}`);
  fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
  return f;
}
const probe = (f) => {
  const p = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate,codec_name:stream_tags=alpha_mode,ALPHA_MODE', '-of', 'json', f], { encoding: 'utf8' });
  const s = JSON.parse(p.stdout || '{}').streams?.[0] || {};
  return { w: s.width, h: s.height, fps: s.r_frame_rate, codec: s.codec_name, alpha: s.tags?.alpha_mode || s.tags?.ALPHA_MODE };
};
const expect402 = async (who, settings, plan, label) => {
  const r = await exportAs(who, settings);
  check(r.status === 402 && r.body.requiredPlan === plan && r.body.code === 'upgrade_required' && r.body.error.includes(cfg.planLabel(plan)), label, `${r.status} ${r.body.requiredPlan || r.body.error}`);
};

try {
  // ---------- Free ----------
  const info = await (await call('free', 'GET', `/api/jobs/${accounts.free.job}/export`)).json();
  check(info.available && info.plan === 'free' && info.watermark === true && info.duration === 4.5 && info.hasCaptions, 'export info: Free plan, watermark on, duration and captions known');
  let r = await exportAs('free', { format: 'video', resolution: '720p', fps: 30, quality: 'medium' });
  check(r.status === 200, 'Free can export 720p at 30 fps (medium)', String(r.status));
  let st = await finish('free', r.body);
  check(st.status === 'done' && st.settings.watermark === true && st.files.length === 1, 'the Free export finishes, with the watermark', st.error || '');
  let f = await download('free', st.files[0]);
  let p = probe(f);
  check(p.w === 720 && p.h === 1280 && p.fps === '30/1', 'Free export is 720×1280 at 30 fps', `${p.w}x${p.h} ${p.fps}`);
  const again = await exportAs('free', { format: 'video', resolution: '720p', fps: 30, quality: 'medium' });
  check(again.body.id === r.body.id && again.body.status === 'done', 'the same export again comes from the cache');
  await expect402('free', { format: 'video', resolution: '1080p', fps: 30, quality: 'medium' }, 'pro', 'Free → 1080p is refused with 402 naming Pro');
  await expect402('free', { format: 'video', resolution: '4k', fps: 30, quality: 'medium' }, 'creator', 'Free → 4K is refused with 402 naming Creator');
  await expect402('free', { format: 'video', resolution: '720p', fps: 60, quality: 'medium' }, 'pro', 'Free → 60 fps is refused (Pro)');
  await expect402('free', { format: 'video', resolution: '720p', fps: 30, quality: 'high' }, 'pro', 'Free → High quality is refused (Pro)');
  await expect402('free', { format: 'srt' }, 'pro', 'Free → SRT is refused (Pro)');
  await expect402('free', { format: 'vtt' }, 'pro', 'Free → VTT is refused (Pro)');
  await expect402('free', { format: 'captions_only', resolution: '720p', fps: 30 }, 'pro', 'Free → Captions only is refused (Pro)');
  r = await exportAs('free', { format: 'video', resolution: '8k', fps: 30 });
  check(r.status === 400, 'an unknown resolution is a 400');
  r = await call('free', 'POST', `/api/jobs/${accounts.pro.job}/export`, { format: 'video', resolution: '720p', fps: 30, quality: 'low' });
  check(r.status === 404, 'nobody can export someone else’s edit');

  // ---------- Pro ----------
  r = await exportAs('pro', { format: 'video', resolution: '1080p', fps: 60, quality: 'high' });
  check(r.status === 200, 'Pro can export 1080p at 60 fps, High', String(r.status));
  st = await finish('pro', r.body);
  f = st.files?.[0] ? await download('pro', st.files[0]) : '';
  p = f ? probe(f) : {};
  check(st.status === 'done' && st.settings.watermark === false && p.w === 1080 && p.h === 1920 && p.fps === '60/1', 'Pro export is 1080×1920 at 60 fps, no watermark', `${p.w}x${p.h} ${p.fps} ${st.error || ''}`);
  r = await exportAs('pro', { format: 'video', resolution: '2k', fps: 30, quality: 'low', captions: false });
  check(r.status === 200, 'Pro can export 2K (without burned captions)', String(r.status));
  await finish('pro', r.body);
  await expect402('pro', { format: 'video', resolution: '4k', fps: 30, quality: 'low' }, 'creator', 'Pro → 4K is refused with 402 naming Creator');
  for (const fmt of ['srt', 'vtt', 'txt']) {
    r = await exportAs('pro', { format: fmt });
    st = await finish('pro', r.body);
    const text = st.files?.[0] ? fs.readFileSync(await download('pro', st.files[0]), 'utf8') : '';
    const ok = fmt === 'srt' ? /^1\n00:00:00,\d{3} --> 00:00:0\d,\d{3}\nHello and/.test(text)
      : fmt === 'vtt' ? text.startsWith('WEBVTT') && text.includes('00:00:00.') : text.includes('Hello and welcome.') && text.includes('Koorpu.');
    check(r.status === 200 && st.status === 'done' && ok, `Pro exports ${fmt.toUpperCase()} timed to the edit`, text.split('\n').slice(0, 3).join(' | '));
  }
  r = await exportAs('pro', { format: 'captions_only', resolution: '720p', fps: 30 });
  st = await finish('pro', r.body);
  const webm = st.files?.find((x) => x.name.endsWith('.webm'));
  p = webm ? probe(await download('pro', webm)) : {};
  check(st.status === 'done' && st.files.length === 2 && p.codec === 'vp9' && p.alpha === '1' && p.w === 720, 'Pro captions only: transparent VP9 WebM + SRT', `${p.codec} alpha=${p.alpha} ${st.error || ''}`);

  // ---------- Creator ----------
  r = await exportAs('creator', { format: 'video', resolution: '4k', fps: 30, quality: 'low' });
  check(r.status === 200, 'Creator can export 4K (old "max" plan counts as Creator)', String(r.status));
  st = await finish('creator', r.body);
  f = st.files?.[0] ? await download('creator', st.files[0]) : '';
  p = f ? probe(f) : {};
  check(st.status === 'done' && p.w === 2160 && p.h === 3840, 'Creator export is 2160×3840', `${p.w}x${p.h} ${st.error || ''}`);

  // ---------- demo: View as plan ----------
  r = await call('free', 'POST', '/api/demo/view-as', { plan: 'pro' });
  const view = await r.json();
  check(r.status === 200 && view.plan === 'pro' && view.realPlan === 'free', 'demo: a Free user can view as Pro');
  r = await exportAs('free', { format: 'srt' });
  check(r.status === 200, 'demo: viewing as Pro unlocks SRT on the server', String(r.status));
  await finish('free', r.body);
  const me = await (await call('free', 'GET', '/api/me')).json();
  check(me.plan === 'pro' && me.viewAs === 'pro' && me.entitlements?.export?.watermark === false, '/api/me reports the demo plan and its entitlements');
  await call('free', 'POST', '/api/demo/view-as', { plan: null });
  await expect402('free', { format: 'srt' }, 'pro', 'demo: back to the real plan, SRT is locked again');
  r = await call('free', 'POST', '/api/demo/view-as', { plan: 'gold' });
  check(r.status === 400, 'demo: unknown plans are refused');
  const plans = await (await fetch(`${base}/api/plans`)).json();
  check(plans.products.some((x) => x.id === 'creator_month' && x.forSale === false && x.amount === null), 'Creator is listed with a placeholder price (not for sale yet)');
} finally {
  child.kill();
}

// The demo switch is refused when DEMO_MODE is off.
const child2 = spawn(process.execPath, ['server/index.js'], {
  cwd: root,
  env: { ...process.env, PORT: String(port + 1), HOST: '127.0.0.1', DATA_DIR: data, SESSION_SECRET: secret, AUTH_REQUIRED: 'true', DEMO_MODE: 'false', GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '', RAZORPAY_KEY_ID: '', UPI_ID: '', SHEETS_WEBHOOK_URL: '', EMAIL_PROVIDER: 'dry_run' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let out2 = '';
child2.stdout.on('data', (d) => (out2 += d));
for (let i = 0; i < 60 && !out2.includes('running at'); i++) await new Promise((r) => setTimeout(r, 200));
try {
  const r = await fetch(`http://127.0.0.1:${port + 1}/api/demo/view-as`, { method: 'POST', headers: { Cookie: accounts.free.cookie, Origin: `http://127.0.0.1:${port + 1}`, 'Content-Type': 'application/json' }, body: '{"plan":"creator"}' });
  check(r.status === 404, 'without DEMO_MODE there is no View as plan');
} finally {
  child2.kill();
}

await new Promise((r) => setTimeout(r, 400));
fs.rmSync(data, { recursive: true, force: true, maxRetries: 3 });
console.log(fails ? `\n${fails} check(s) failed` : '\nAll export checks passed');
process.exit(fails ? 1 : 0);
