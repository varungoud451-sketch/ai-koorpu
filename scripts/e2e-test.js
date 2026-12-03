// End-to-end test against a running server (npm start). Run: npm test
// Set QUICK=1 to only test uploads/validation without waiting for the AI edit.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { signInIfNeeded } from './session.js';

const BASE = process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`;
await signInIfNeeded(BASE);
const samples = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'samples');
const file = async (name, type = 'video/mp4') => new File([await fs.openAsBlob(path.join(samples, name))], name, { type });

let failures = 0;
const check = (ok, label) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`);
  if (!ok) failures++;
};

async function upload(parts) {
  const form = new FormData();
  for (const [field, f] of parts) form.append(field, f);
  const res = await fetch(`${BASE}/api/jobs`, { method: 'POST', body: form });
  return { status: res.status, body: await res.json() };
}

// --- validation ---
let r = await upload([['reference', await file('reference.mp4')]]);
check(r.status === 400 && /footage/i.test(r.body.error), `missing footage rejected (${r.status}: ${r.body.error})`);

r = await upload([['footage', await file('clip1.mp4')]]);
check(r.status === 400 && /reference/i.test(r.body.error), `missing reference rejected (${r.status}: ${r.body.error})`);

r = await upload([['reference', await file('not-a-video.txt', 'text/plain')], ['footage', await file('clip1.mp4')]]);
check(r.status === 415, `non-video rejected (${r.status}: ${r.body.error})`);

r = await fetch(`${BASE}/api/jobs/does-not-exist-123`);
check(r.status === 404, 'unknown job returns 404');

// --- real job ---
r = await upload([['reference', await file('reference.mp4')], ['footage', await file('clip1.mp4')], ['footage', await file('clip2.mp4')]]);
check(r.status === 201 && r.body.jobId, `job created (${r.body.jobId})`);
const id = r.body.jobId;

const status = await (await fetch(`${BASE}/api/jobs/${id}`)).json();
check(status.footage.length === 2 && status.reference?.name === 'reference.mp4', `status lists files (${status.status}/${status.stage})`);

if (process.env.QUICK) {
  console.log(failures ? `\n${failures} failed` : '\nAll quick checks passed');
  process.exit(failures ? 1 : 0);
}

// --- follow the SSE stream until done ---
console.log('\nFollowing live events (this runs the real AI edit, a few minutes)…\n');
const final = await new Promise(async (resolve) => {
  const res = await fetch(`${BASE}/api/jobs/${id}/events`);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  let lastStage = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const event = /^event: (.*)$/m.exec(chunk)?.[1];
      const data = /^data: (.*)$/m.exec(chunk)?.[1];
      if (!event || !data) continue;
      const payload = JSON.parse(data);
      if (event === 'log') console.log('   ' + payload.line.slice(0, 160));
      if (event === 'status') {
        if (payload.stage !== lastStage) console.log(`>> ${payload.stageLabel} (${payload.progress}%)`);
        lastStage = payload.stage;
        if (payload.status === 'done' || payload.status === 'error') {
          reader.cancel();
          return resolve(payload);
        }
      }
    }
  }
});

check(final.status === 'done', `job finished: ${final.status}${final.error ? ' — ' + final.error : ''}`);
if (final.status === 'done') {
  const res = await fetch(`${BASE}/api/jobs/${id}/result`);
  const bytes = (await res.arrayBuffer()).byteLength;
  check(res.ok && bytes > 1000, `result downloads (${(bytes / 1024).toFixed(0)} KB)`);
  check(fs.existsSync(path.join(samples, '..', 'jobs', id, 'plan.json')), 'plan.json written');
}

console.log(failures ? `\n${failures} failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
