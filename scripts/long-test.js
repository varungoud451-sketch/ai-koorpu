// Real end-to-end test with the long samples (npm start must be running; run make-test-media.js first).
//   node scripts/long-test.js [footage|60|90|180] [internet] [approve|skip]
// Prints status changes, answers the approval card if asked ("manual" leaves it for the web app),
// and checks the output length.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { signInIfNeeded } from './session.js';

const BASE = process.env.BASE_URL || 'http://localhost:3000';
await signInIfNeeded(BASE);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const [outputLength = 'footage', internet = '', answer = 'skip'] = process.argv.slice(2);
const file = async (p) => new File([await fs.openAsBlob(path.join(root, p))], path.basename(p), { type: 'video/mp4' });

const form = new FormData();
form.append('outputLength', outputLength);
form.append('allowInternet', internet === 'internet' ? 'true' : 'false');
form.append('reference', await file('samples/long/reference-25s.mp4'));
form.append('footage', await file('samples/long/raw-3min.mp4'));
const res = await fetch(`${BASE}/api/jobs`, { method: 'POST', body: form });
const { jobId, error } = await res.json();
if (!jobId) throw new Error(error);
console.log(`job ${jobId}  (outputLength=${outputLength}, internet=${internet === 'internet'}, answer=${answer})`);

const t0 = Date.now();
let last = '';
let answered = false;
for (;;) {
  const j = await (await fetch(`${BASE}/api/jobs/${jobId}`)).json();
  const line = `${j.status}/${j.stage} ${j.progress}%`;
  if (line !== last) console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${line}`);
  last = line;
  if (j.status === 'awaiting_approval' && !answered && answer === 'manual') {
    console.log(`  approval card is up (${j.assetRequests.length} requests); waiting for an answer in the web app…`);
    answered = true;
  }
  if (j.status === 'awaiting_approval' && !answered) {
    console.log(`  approval card: ${j.assetOptions.length} requests, sources: ${j.assetSources.join(', ')}`);
    const selections = {};
    for (const o of j.assetOptions) {
      console.log(`   - ${o.request.id} ${o.request.type} "${o.request.query}" @${o.request.start_time}s: ${o.candidates.length} options ${o.candidates.map((c) => `[${c.provider} | ${c.license}]`).join(' ')}`);
      selections[o.request.id] = o.candidates.length ? { candidate: 0 } : 'skip';
    }
    const a = await fetch(`${BASE}/api/jobs/${jobId}/assets`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ approve: answer === 'approve', selections }) });
    console.log(`  answered "${answer}" -> HTTP ${a.status}`);
    answered = true;
  }
  if (j.status === 'done' || j.status === 'error') {
    if (j.error) console.log(`  error: ${j.error}`);
    break;
  }
  await new Promise((r) => setTimeout(r, 3000));
}

const dir = path.join(root, 'jobs', jobId);
const out = path.join(dir, 'output_v1.mp4');
if (fs.existsSync(out)) {
  const dur = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out], { encoding: 'utf8' }));
  console.log(`\nOUTPUT: ${dur.toFixed(1)}s (reference 25s, raw ${209}s)  ->  ${dur > 25 ? 'LONGER than the reference ✓' : 'NOT longer ✗'}`);
  for (const f of ['style_profile.json', 'plan.json', 'asset_requests.json', 'assets/manifest.json', 'credits.txt', 'captions.ass', 'timeline.json']) {
    console.log(`  ${fs.existsSync(path.join(dir, f)) ? '✓' : '·'} ${f}`);
  }
}
if (fs.existsSync(path.join(dir, 'assets/manifest.json'))) {
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'assets/manifest.json'), 'utf8'));
  const plan = JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8'));
  const used = (plan.broll || []).filter((b) => b.source?.type === 'asset').map((b) => b.source.id);
  console.log(`  manifest: ${m.length} files; plan uses assets: ${[...new Set(used)].join(', ') || 'none'}; all plan assets listed in manifest: ${used.every((id) => m.some((x) => x.id === id))}`);
}
console.log(`total ${((Date.now() - t0) / 60000).toFixed(1)} min`);
