// Records a REAL agent-team run for the "Replay a sample run" button.
//
//   node scripts/record-replay.js <reference.mp4> <footage.mp4> [more footage…]
//
// Starts a private server on port 3970 with the real Claude CLI (the API key in .env, or the Claude sign-in in
// .claude-home on your own computer), uploads the videos, starts a team edit with notes, and polls the job every
// second. Saves to replay/:
//   run.json        what was recorded (date, notes, timings) + the job's state every second (plan, turns, outputs)
//   trace.json      every tool call, approval, fallback and replan of the run
//   reference.mp4   the reference video, output.mp4 the finished edit
// The web app plays this back at /replay, clearly labelled as a replay. Nothing here is faked: if the run fails,
// nothing is saved.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scrubPaths } from './scrub-paths.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [reference, ...footage] = process.argv.slice(2);
if (!reference || !footage.length) {
  console.log('Usage: node scripts/record-replay.js <reference.mp4> <footage.mp4> [more footage…]');
  process.exit(1);
}
const NOTES = 'Open with a strong hook, make the captions bigger and end with a short call to action.';
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'koorpu-replay-'));
const port = 3970;
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const child = spawn(process.execPath, ['server/index.js'], {
  cwd: root,
  env: {
    ...process.env,
    PORT: String(port), HOST: '127.0.0.1', DATA_DIR: data, NODE_ENV: 'development', AUTH_REQUIRED: 'false', AGENT_MODE: 'team',
    CLAUDE_HOME: process.env.CLAUDE_HOME || path.join(root, '.claude-home'), EMAIL_PROVIDER: 'dry_run', SHEETS_WEBHOOK_URL: '', PUBLIC_DEMO: 'false',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let out = '';
child.stdout.on('data', (d) => (out += d));
child.stderr.on('data', (d) => (out += d));
const stop = (code) => {
  child.kill();
  fs.rmSync(data, { recursive: true, force: true, maxRetries: 3 });
  process.exit(code);
};
for (let i = 0; i < 100 && !out.includes('running at'); i++) await sleep(200);
if (!out.includes('running at')) {
  console.log(out);
  stop(1);
}

const call = async (method, p, body) => {
  const r = await fetch(base + p, { method, headers: { Origin: base, ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) }, body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${j.error || ''}`);
  return j;
};
const fileForm = (field, files) => {
  const fd = new FormData();
  for (const f of files) fd.append(field, new Blob([fs.readFileSync(f)], { type: 'video/mp4' }), path.basename(f));
  return fd;
};

const draft = await call('POST', '/api/drafts');
await call('POST', `/api/drafts/${draft.id}/files`, fileForm('reference', [reference]));
await call('POST', `/api/drafts/${draft.id}/files`, fileForm('footage', footage));
const t0 = Date.now();
await call('POST', `/api/drafts/${draft.id}/start`, { notes: NOTES, outputLength: 'footage' });
console.log(`Recording job ${draft.id} (real Claude agents)…`);

const snapshots = [];
let last = '';
let job;
for (;;) {
  job = await call('GET', `/api/jobs/${draft.id}`);
  const snap = { status: job.status, stage: job.stage, stageLabel: job.stageLabel, progress: job.progress, team: job.team, quality: job.quality, brief: job.brief };
  const key = JSON.stringify(snap);
  if (key !== last) {
    snapshots.push({ t: Date.now() - t0, ...snap });
    last = key;
    process.stdout.write(`\r${Math.round((Date.now() - t0) / 1000)} s · ${job.stageLabel || job.stage} · ${job.progress}%   `);
  }
  if (job.status === 'error') {
    console.log(`\nThe run failed: ${job.error}. Nothing saved.`);
    stop(1);
  }
  if (job.status === 'done' && !job.brief?.reviewing) break;
  await sleep(1000);
}

const trace = (await call('GET', `/api/jobs/${draft.id}/trace`)).entries;
const dir = path.join(root, 'replay');
fs.mkdirSync(dir, { recursive: true });
const jobFolder = path.join(data, 'jobs', draft.id);
fs.copyFileSync(path.join(jobFolder, 'output.mp4'), path.join(dir, 'output.mp4'));
fs.copyFileSync(reference, path.join(dir, 'reference.mp4'));
const traceStart = trace[0]?.t || t0;
// The replay is public: this computer's folders (user name, temp job folder) are replaced by neutral names.
fs.writeFileSync(path.join(dir, 'trace.json'), scrubPaths(JSON.stringify(trace.map((e) => ({ ...e, rt: e.t - traceStart })), null, 1)));
fs.writeFileSync(path.join(dir, 'run.json'), scrubPaths(JSON.stringify({
  recordedAt: new Date(t0).toISOString(),
  durationMs: Date.now() - t0,
  notes: NOTES,
  reference: path.basename(reference),
  footage: footage.map((f) => path.basename(f)),
  final: { status: job.status, version: job.version, team: job.team, quality: job.quality, brief: job.brief },
  snapshots,
}, null, 1)));
console.log(`\nSaved replay/ (${snapshots.length} snapshots, ${trace.length} trace entries, ${Math.round((Date.now() - t0) / 1000)} s).`);
stop(0);
