// Checks My Music: generated music, tempo detection, the waveform, uploads (type, 20 MB limit, rights checkbox, plan
// track limits with HTTP 402 naming the plan), private files, rename/delete, the Studio music choice (402 for Free), and
// real renders where koorpu-build mixes the music (trim/loop, fades, ducking, beat alignment) into edits and exports.
// Needs samples/clip1.mp4 (node scripts/make-samples.js). Run: node scripts/music-test.js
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
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'koorpu-music-'));
fs.mkdirSync(path.join(data, 'jobs'));
process.env.DATA_DIR = data;
const music = await import('../server/music.js');
const ff = (args) => spawnSync('ffmpeg', ['-y', '-v', 'error', ...args], { encoding: 'utf8' });

// ---------- generated music and analysis (no server) ----------
const media = path.join(data, 'media');
fs.mkdirSync(media);
for (const mood of ['calm', 'upbeat']) {
  const f = path.join(media, `${mood}.wav`);
  const g = music.generateMusic(f, mood);
  const a = await music.analyseFile(f);
  check(Math.abs(a.bpm - g.bpm) <= 1.5, `generated ${mood} music is found at its tempo`, `${g.bpm} → ${a.bpm} BPM`);
  const P = 60 / g.bpm;
  const off = Math.min(a.firstBeat % P, P - (a.firstBeat % P));
  check(off < 0.05, `… and its beats are found in the right place (${mood})`, `${Math.round(off * 1000)} ms off the grid`);
  check(a.peaks.length === 120 && Math.max(...a.peaks) === 1 && a.peaks.every((v) => v >= 0 && v <= 1), `the ${mood} waveform has 120 bars from 0 to 1`);
}
ff(['-stream_loop', '2', '-i', path.join(media, 'upbeat.wav'), '-t', '12', '-c:a', 'libmp3lame', '-b:a', '128k', path.join(media, 'song.mp3')]);
ff(['-stream_loop', '4', '-i', path.join(media, 'calm.wav'), '-t', '60', '-c:a', 'aac', '-b:a', '96k', path.join(media, 'long.m4a')]);
ff(['-f', 'lavfi', '-i', 'anoisesrc=d=6:c=pink:a=0.2', path.join(media, 'noise.wav')]);
fs.writeFileSync(path.join(media, 'broken.mp3'), crypto.randomBytes(40000));
fs.writeFileSync(path.join(media, 'big.mp3'), Buffer.alloc(21 * 1024 * 1024, 7));
fs.writeFileSync(path.join(media, 'notes.txt'), 'not music');
const noise = await music.analyseFile(path.join(media, 'noise.wav'));
check(noise.bpm === null || noise.beatConfidence < 0.2, 'noise without a beat does not get a confident tempo', `${noise.bpm} @ ${noise.beatConfidence}`);
check(music.cleanName('  My <b>song</b>.mp3 ') === 'My bsong/b' || !music.cleanName('<x>').includes('<'), 'track names are cleaned');
check(music.parseMusicChoice(null).source === 'none' && music.parseMusicChoice({ source: 'generated', mood: 'upbeat' }).features.length === 0
  && music.parseMusicChoice({ source: 'track', trackId: 'a'.repeat(16) }).features[0] === 'music.upload', 'music choices: generated is free, own tracks need music.upload');
let threw = '';
try {
  music.parseMusicChoice({ source: 'track', trackId: '../../users' });
} catch (err) {
  threw = err.message;
}
check(Boolean(threw), 'a made-up track id is refused');

// ---------- a temporary server: Free, Pro and Creator ----------
const secret = crypto.randomBytes(24).toString('hex');
const now = Date.now();
const accounts = {
  free: { id: 'google:mfree', email: 'free@example.com' },
  pro: { id: 'google:mpro', email: 'pro@example.com', plan: 'pro' },
  creator: { id: 'google:mcre', email: 'creator@example.com', plan: 'creator' },
};
const users = {};
for (const [k, a] of Object.entries(accounts)) {
  a.draft = crypto.randomUUID();
  users[a.id] = { id: a.id, kind: 'google', email: a.email, name: k, picture: '', completed: [], jobs: [a.draft], createdAt: now, lastLoginAt: now, ...(a.plan ? { plan: a.plan } : {}) };
  const dir = path.join(data, 'jobs', a.draft);
  fs.mkdirSync(path.join(dir, 'footage'), { recursive: true });
  fs.copyFileSync(sample, path.join(dir, 'footage', '01_clip1.mp4'));
  fs.copyFileSync(sample, path.join(dir, 'reference.mp4'));
  fs.writeFileSync(path.join(dir, 'job.json'), JSON.stringify({
    id: a.draft, status: 'draft', stage: 'queued', progress: 0, version: 0, revisions: 0, owner: a.id, createdAt: now,
    files: { reference: { name: 'ref.mp4', path: 'reference.mp4', size: 1 }, footage: [{ name: 'clip1.mp4', path: 'footage/01_clip1.mp4', size: 1 }] }, options: {},
  }));
  const body = Buffer.from(JSON.stringify({ uid: a.id, exp: now + 86400000 })).toString('base64url');
  a.cookie = `koorpu_session=${body}.${crypto.createHmac('sha256', secret).update(body).digest('base64url')}`;
}
fs.writeFileSync(path.join(data, 'users.json'), JSON.stringify(users));

const port = 3992;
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
const call = async (who, method, p, body, headers = {}) => {
  const r = await fetch(base + p, {
    method, headers: { ...(who ? { Cookie: accounts[who].cookie } : {}), Origin: base, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined,
  });
  return r;
};
const json = async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) });
async function upload(who, file, { rights = true, name } = {}) {
  const form = new FormData();
  if (rights !== null) form.append('rights', String(rights));
  if (name) form.append('name', name);
  form.append('track', new Blob([fs.readFileSync(path.join(media, file))]), file);
  const r = await fetch(`${base}/api/music`, { method: 'POST', headers: { Cookie: accounts[who].cookie, Origin: base }, body: form });
  return json(r);
}
const libDir = (who) => path.join(data, 'music', crypto.createHash('sha256').update(accounts[who].id).digest('hex').slice(0, 24));
const filesIn = (who) => (fs.existsSync(libDir(who)) ? fs.readdirSync(libDir(who)).filter((f) => /\.(mp3|wav|m4a)$/.test(f)) : []);

try {
  // ---------- Free: generated music only ----------
  let r = await json(await call('free', 'GET', '/api/music'));
  check(r.status === 200 && r.body.canUpload === false && r.body.requiredPlan === 'pro' && r.body.generated.length === 2, 'Free: no uploads (Pro needed), two generated moods offered');
  r = await upload('free', 'song.mp3');
  check(r.status === 402 && r.body.requiredPlan === 'pro' && r.body.code === 'upgrade_required' && r.body.error.includes('Pro'), 'Free uploading a track gets 402 naming Pro', `${r.status} ${r.body.requiredPlan}`);
  check(filesIn('free').length === 0, '… and nothing is stored');
  r = await json(await call('free', 'POST', `/api/drafts/${accounts.free.draft}/start`, { music: { source: 'track', trackId: 'a'.repeat(16) } }));
  check(r.status === 402 && r.body.requiredPlan === 'pro' && /generated music/.test(r.body.error), 'Free choosing an own track for an edit gets 402 naming Pro', `${r.status} ${r.body.error}`);
  r = await json(await call('free', 'POST', `/api/drafts/${accounts.free.draft}/start`, { music: { source: 'generated', mood: 'disco' } }));
  check(r.status === 400, 'an unknown generated mood is refused', String(r.status));
  const job = JSON.parse(fs.readFileSync(path.join(data, 'jobs', accounts.free.draft, 'job.json'), 'utf8'));
  check(job.status === 'draft', 'refused starts leave the draft untouched (no edit used)');
  const gen = await call('free', 'GET', '/api/music/generated/upbeat');
  check(gen.status === 200 && (gen.headers.get('content-type') || '').includes('audio'), 'anyone signed in can preview generated music', gen.headers.get('content-type'));
  check((await call(null, 'GET', '/api/music')).status === 401, 'My Music needs sign-in');

  // ---------- Pro: uploads with checks ----------
  r = await upload('pro', 'song.mp3', { rights: null });
  check(r.status === 400 && r.body.code === 'rights_required' && filesIn('pro').length === 0, 'without the rights checkbox the upload is refused and removed', `${r.status} ${r.body.code}`);
  r = await upload('pro', 'notes.txt');
  check(r.status === 415, 'a non-audio file type is refused', String(r.status));
  r = await upload('pro', 'broken.mp3');
  check(r.status === 415 && filesIn('pro').length === 0, 'a broken mp3 is refused and removed', `${r.status} ${r.body.error}`);
  r = await upload('pro', 'big.mp3');
  check(r.status === 413 && filesIn('pro').length === 0, 'a file over 20 MB is refused', `${r.status} ${r.body.error}`);
  r = await upload('pro', 'song.mp3', { name: 'Morning beat' });
  const t1 = r.body.track;
  check(r.status === 200 && t1?.name === 'Morning beat' && Math.abs(t1.duration - 12) < 0.3 && Math.abs(t1.bpm - 118) <= 1.5 && t1.peaks.length === 120,
    'Pro uploads an mp3: name, length, tempo and waveform saved', `${r.status} ${t1?.duration}s ${t1?.bpm} BPM`);
  check(!JSON.stringify(r.body).includes(data) && !('file' in (t1 || {})), 'no file paths are sent to the browser');
  r = await upload('pro', 'long.m4a');
  const t2 = r.body.track;
  check(r.status === 200 && Math.abs(t2.duration - 60) < 0.5, 'an m4a uploads too', `${t2?.duration}s`);
  r = await upload('pro', 'calm.wav');
  check(r.status === 200, 'a wav uploads too');
  const meta = JSON.parse(fs.readFileSync(path.join(libDir('pro'), 'tracks.json'), 'utf8'));
  check(meta.every((t) => t.rightsConfirmedAt > 0), 'the rights confirmation is recorded with each track');

  // Private files
  let a = await call('pro', 'GET', `/api/music/${t1.id}/audio`);
  check(a.status === 200 && (await a.arrayBuffer()).byteLength === fs.statSync(path.join(media, 'song.mp3')).size, 'the owner can play their track');
  a = await call('pro', 'GET', `/api/music/${t1.id}/audio`, null, { Range: 'bytes=0-99' });
  check(a.status === 206, 'the player can seek (range requests)', String(a.status));
  check((await call('creator', 'GET', `/api/music/${t1.id}/audio`)).status === 404, 'another user cannot play it (private)');
  check((await call(null, 'GET', `/api/music/${t1.id}/audio`)).status === 401, 'nor can someone signed out');
  check(!fs.existsSync(path.join(root, 'web', 'dist', t1.id)) && libDir('pro').startsWith(path.join(data, 'music')), 'tracks live in the private music folder, not the website');

  // Rename / delete
  r = await json(await call('pro', 'PATCH', `/api/music/${t2.id}`, { name: '  Calm <loop> ' }));
  check(r.status === 200 && r.body.track.name === 'Calm loop', 'rename works and strips odd characters', r.body.track?.name);
  r = await json(await call('pro', 'DELETE', `/api/music/${t2.id}`));
  check(r.status === 200 && r.body.tracks.length === 2 && !filesIn('pro').some((f) => f.startsWith(t2.id)), 'delete removes the track and its file');
  check((await call('creator', 'DELETE', `/api/music/${t1.id}`)).status === 404, 'nobody else can delete it');

  // Track limit: Pro 5, the 6th needs Creator
  await upload('pro', 'song.mp3');
  await upload('pro', 'song.mp3');
  r = await upload('pro', 'song.mp3');
  check(r.status === 200 && r.body.tracks.length === 5, 'Pro can keep 5 tracks', String(r.body.tracks?.length));
  r = await upload('pro', 'song.mp3');
  check(r.status === 402 && r.body.requiredPlan === 'creator' && r.body.feature === 'music.tracks:6', 'the 6th track on Pro gets 402 naming Creator', `${r.status} ${r.body.feature}`);
  r = await json(await call('creator', 'GET', '/api/music'));
  check(r.body.canUpload && r.body.maxTracks === 20, 'Creator can keep 20 tracks');
  r = await upload('creator', 'song.mp3');
  check(r.status === 200, 'Creator uploads');

  // Plan changes: Pro viewed as Free cannot use own tracks (server-side check)
  await call('pro', 'POST', '/api/demo/view-as', { plan: 'free' });
  r = await json(await call('pro', 'POST', `/api/drafts/${accounts.pro.draft}/start`, { music: { source: 'track', trackId: t1.id } }));
  check(r.status === 402 && r.body.requiredPlan === 'pro', 'after moving to Free, own tracks cannot be used (402)', String(r.status));
  await call('pro', 'POST', '/api/demo/view-as', { plan: null });
  r = await json(await call('pro', 'POST', `/api/drafts/${accounts.pro.draft}/start`, { music: { source: 'track', trackId: 'f'.repeat(16) } }));
  check(r.status === 404, 'a track that is not in My Music is refused', String(r.status));
} finally {
  child.kill();
}

// ---------- the Sound Designer: real renders with music ----------
const jobs = await import('../server/jobs.js');
function makeJob(segs) {
  const id = crypto.randomUUID();
  const dir = jobs.jobDir(id);
  fs.mkdirSync(path.join(dir, 'footage'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'transcript'));
  fs.copyFileSync(sample, path.join(dir, 'footage', 'clip1.mp4'));
  fs.writeFileSync(path.join(dir, 'transcript', 'index.json'), JSON.stringify({ items: [{ role: 'footage', file: 'footage/clip1.mp4', hasAudio: true }] }));
  const plan = { width: 360, height: 640, fps: 30, segments: segs, captions: { enabled: false }, audio: { lufs: -14 } };
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan));
  return { id, dir, plan };
}
const build = (dir, extra = []) => spawnSync(process.execPath, [path.join(root, 'server', 'tools', 'build.js'), ...extra], { cwd: dir, encoding: 'utf8' });
const meanVolume = (f, from, len) => {
  const p = spawnSync('ffmpeg', ['-hide_banner', '-ss', String(from), '-t', String(len), '-i', f, '-af', 'lowpass=f=150,volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
  return Number((p.stderr.match(/mean_volume: (-?[\d.]+)/) || [])[1]);
};
const B = 60 / 118;
// Shots that are whole bars of the upbeat loop long (4 beats), so a correct alignment puts every cut on a beat.
const barSegs = [{ clip: 'footage/clip1.mp4', in: 0, out: r3(4 * B) }, { clip: 'footage/clip1.mp4', in: 3, out: r3(3 + 4 * B) }, { clip: 'footage/clip1.mp4', in: 6, out: r3(6 + 4 * B) }];
function r3(n) {
  return Math.round(n * 1000) / 1000;
}

// 1. Generated music (Free): looped, faded, ducked, beat-aligned
const g = makeJob(barSegs);
const summary = music.attachMusic(g.id, accounts.free.id, music.parseMusicChoice({ source: 'generated', mood: 'upbeat' }));
check(summary.source === 'generated' && summary.bpm === 118 && fs.existsSync(path.join(g.dir, 'music', 'generated.wav')), 'generated music is put into the edit folder');
check(/music\/generated\.wav/.test(music.musicPromptText(g.id)) && /118 BPM/.test(music.musicPromptText(g.id)), 'the Sound Designer is told which music to use and its tempo');
let res = build(g.dir, ['--render']);
const mix = fs.existsSync(path.join(g.dir, 'music', 'mix.json')) ? JSON.parse(fs.readFileSync(path.join(g.dir, 'music', 'mix.json'), 'utf8')) : {};
const graph = fs.existsSync(path.join(g.dir, 'render.filtergraph')) ? fs.readFileSync(path.join(g.dir, 'render.filtergraph'), 'utf8') : '';
check(res.status === 0 && fs.existsSync(path.join(g.dir, 'output.mp4')), 'the edit renders with generated music', (res.stderr || '').slice(0, 200));
check(/Music: Generated · Upbeat/.test(res.stdout) && mix.aligned?.hits === mix.aligned?.cuts && mix.aligned?.cuts === 2, 'every cut lands on a beat', `${mix.aligned?.hits}/${mix.aligned?.cuts}`);
check(graph.includes('sidechaincompress') && /afade=t=in/.test(graph) && /afade=t=out/.test(graph), 'the music fades in and out and ducks under speech');
check(mix.loops === true && fs.readFileSync(path.join(g.dir, 'render.cmd.txt'), 'utf8').includes('-stream_loop'), 'the loop repeats to fill the edit');
const withMusic = meanVolume(path.join(g.dir, 'output.mp4'), 0, 6);

// Music off (the user asked "no music" in chat) → quieter, no music input
const offPlan = { ...g.plan, audio: { lufs: -14, music: { off: true } } };
fs.writeFileSync(path.join(g.dir, 'plan.json'), JSON.stringify(offPlan));
fs.copyFileSync(path.join(g.dir, 'output.mp4'), path.join(g.dir, 'with-music.mp4'));
res = build(g.dir, ['--render']);
check(res.status === 0 && /Music: off/.test(res.stdout) && !fs.readFileSync(path.join(g.dir, 'render.filtergraph'), 'utf8').includes('[mus]'), '"music": { "off": true } removes it');
const without = meanVolume(path.join(g.dir, 'output.mp4'), 0, 6);
check(Number.isFinite(withMusic) && Number.isFinite(without) && withMusic > without + 1.5, 'the music is really in the sound (its bass and kick)', `${withMusic} vs ${without} dB`);
// Without ducking the music stays at full level under this clip's non-stop talking, so it is clearly louder.
fs.writeFileSync(path.join(g.dir, 'plan.json'), JSON.stringify({ ...g.plan, audio: { lufs: -14, music: { duck: false } } }));
res = build(g.dir, ['--render']);
const unducked = meanVolume(path.join(g.dir, 'output.mp4'), 0, 6);
check(res.status === 0 && unducked > withMusic + 2, 'ducking really lowers the music under speech', `ducked ${withMusic} dB, not ducked ${unducked} dB`);

// 2. The user's own long track: trimmed (no loop), starts where the Sound Designer says, volume/fades as set
const tk = makeJob([{ clip: 'footage/clip1.mp4', in: 0, out: 2.3 }, { clip: 'footage/clip1.mp4', in: 4, out: 6.1 }, { clip: 'footage/clip1.mp4', in: 7, out: 9.7 }]);
fs.mkdirSync(path.join(data, 'music'), { recursive: true });
// put the long track in Pro's library directly (same as an upload) so attachMusic can copy it
const longTrack = { id: 'b'.repeat(16), name: 'Long calm', ext: '.m4a', size: 1, ...(await music.analyseFile(path.join(media, 'long.m4a'))), createdAt: now, rightsConfirmedAt: now };
const lib = libDir('pro');
fs.copyFileSync(path.join(media, 'long.m4a'), path.join(lib, `${longTrack.id}.m4a`));
fs.writeFileSync(path.join(lib, 'tracks.json'), JSON.stringify([...JSON.parse(fs.readFileSync(path.join(lib, 'tracks.json'), 'utf8')), longTrack]));
const s2 = music.attachMusic(tk.id, accounts.pro.id, music.parseMusicChoice({ source: 'track', trackId: longTrack.id }));
check(s2.source === 'track' && s2.name === 'Long calm' && fs.existsSync(path.join(tk.dir, 'music', 'track.m4a')), 'the chosen track is copied into the edit folder');
fs.writeFileSync(path.join(tk.dir, 'plan.json'), JSON.stringify({ ...tk.plan, audio: { lufs: -14, music: { volume: 0.3, start: 20, fadeIn: 0.5, fadeOut: 1, alignBeats: false } } }));
res = build(tk.dir, ['--render']);
const g2 = fs.readFileSync(path.join(tk.dir, 'render.filtergraph'), 'utf8');
check(res.status === 0 && /atrim=start=20:/.test(g2) && /volume=0\.3/.test(g2) && /afade=t=in:d=0\.5/.test(g2), 'start, volume and fades from plan.json are used', (res.stderr || '').slice(0, 160));
check(!fs.readFileSync(path.join(tk.dir, 'render.cmd.txt'), 'utf8').includes('-stream_loop'), 'a track longer than the edit is trimmed, not looped');
fs.writeFileSync(path.join(tk.dir, 'plan.json'), JSON.stringify({ ...tk.plan, audio: { lufs: -14, music: { start: 20 } } }));
res = build(tk.dir, ['--render']);
const mix2 = JSON.parse(fs.readFileSync(path.join(tk.dir, 'music', 'mix.json'), 'utf8'));
check(mix2.aligned && mix2.start >= 20 && mix2.start < 20 + 60 / longTrack.bpm + 0.01, 'with beat alignment the start moves by less than one beat', `start ${mix2.start}, ${mix2.aligned?.hits}/${mix2.aligned?.cuts} cuts on the beat`);

// 3. Exports carry the same music
res = build(tk.dir, ['--export', '--tag', 't1', '--width', '360', '--height', '640', '--fps', '30']);
const ex = JSON.parse(fs.readFileSync(path.join(tk.dir, 'export', 't1.args.json'), 'utf8'));
check(res.status === 0 && ex.args.some((x) => String(x).endsWith('track.m4a')) && /music Long calm/.test(res.stdout), 'exports include the chosen music');

// 4. No music chosen → nothing added, and the prompt says so
const none = makeJob(barSegs);
check(music.attachMusic(none.id, accounts.free.id, music.parseMusicChoice(null)) === null && /No background music/.test(music.musicPromptText(none.id)), 'no music chosen: nothing added and the prompt says "none"');
res = build(none.dir, ['--render']);
check(res.status === 0 && !/Music:/.test(res.stdout) && !fs.readFileSync(path.join(none.dir, 'render.filtergraph'), 'utf8').includes('[mus]'), 'edits without music render as before');

await new Promise((r) => setTimeout(r, 300));
fs.rmSync(data, { recursive: true, force: true, maxRetries: 3 });
console.log(fails ? `\n${fails} check(s) failed` : '\nAll music checks passed');
process.exit(fails ? 1 : 0);
