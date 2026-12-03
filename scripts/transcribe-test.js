// Transcription pipeline test (no Claude): progress events, hash cache, cancel.
//   node scripts/transcribe-test.js [jobDirWithClips]
// Uses 3 short clips from the given job folder (default test-output/bench, made by the benchmark).
import fs from 'node:fs';
import path from 'node:path';
import { prepareMedia, speechEngine } from '../server/media.js';

const src = path.resolve(process.argv[2] || 'test-output/bench');
const dir = path.resolve('test-output/transcribe-test');
let failed = 0;
const check = (ok, name, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
};

// A small job: the reference plus the 3 shortest clips. Each copy gets a unique tail byte so the cache starts empty.
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(path.join(dir, 'footage'), { recursive: true });
const salt = String(Date.now());
const clips = fs.readdirSync(path.join(src, 'footage')).map((f) => path.join(src, 'footage', f))
  .sort((a, b) => fs.statSync(a).size - fs.statSync(b).size).slice(0, 3);
const copy = (from, to) => {
  fs.copyFileSync(from, to);
  fs.appendFileSync(to, salt); // trailing bytes: players ignore them, but the hash changes
};
copy(path.join(src, 'reference.mp4'), path.join(dir, 'reference.mp4'));
const footage = clips.map((c, i) => {
  const p = `footage/0${i + 1}_clip.mp4`;
  copy(c, path.join(dir, p));
  return { name: path.basename(c), path: p };
});
const job = { files: { reference: { path: 'reference.mp4' }, footage } };

const engine = await speechEngine();
check(engine.kind === 'faster-whisper', 'faster-whisper engine with the local model', JSON.stringify(engine));

// 1. Fresh run: progress only moves forward and ends at all clips done.
const events = [];
const logs = [];
let t = Date.now();
const index = await prepareMedia(dir, job, (l) => logs.push(l), { onProgress: (p) => events.push(p) });
const first = (Date.now() - t) / 1000;
const fractions = events.map((e) => e.fraction);
check(fractions.every((f, i) => i === 0 || f >= fractions[i - 1] - 1e-9), 'progress never goes backwards');
check(events.at(-1)?.done === 4 && events.at(-1)?.total === 4 && events.at(-1)?.fraction === 1, 'progress ends at 4 of 4', JSON.stringify(events.at(-1)));
check(index.items.length === 4 && index.items.some((i) => i.wordCount > 0), 'transcripts written', JSON.stringify(index.items.map((i) => i.wordCount)));
check(fs.existsSync(path.join(dir, 'transcript', 'index.json')) && !fs.existsSync(path.join(dir, 'transcript', 'wav')), 'index.json written and temp WAVs removed');
check(logs.some((l) => /Transcription finished/.test(l)), 'finish line logged');

// 2. Second run: everything from the cache, much faster, same words.
t = Date.now();
const logs2 = [];
const index2 = await prepareMedia(dir, job, (l) => logs2.push(l));
const second = (Date.now() - t) / 1000;
check(logs2.some((l) => /4 clips already transcribed \(cache\)/.test(l)), 'second run uses the cache for all clips', logs2.join(' | '));
check(second < Math.max(5, first / 3), `cached run is fast (${second.toFixed(1)}s vs ${first.toFixed(1)}s)`);
check(JSON.stringify(index2.items.map((i) => i.wordCount)) === JSON.stringify(index.items.map((i) => i.wordCount)), 'cached transcripts match');

// 3. Cancel: a new (uncached) copy, aborted after 2 s, rejects with cancelled and leaves no Python running.
fs.appendFileSync(path.join(dir, 'footage', '03_clip.mp4'), 'x');
fs.appendFileSync(path.join(dir, 'reference.mp4'), 'x');
const ctl = new AbortController();
setTimeout(() => ctl.abort(), 2000);
t = Date.now();
const err = await prepareMedia(dir, job, () => {}, { signal: ctl.signal }).then(() => null, (e) => e);
check(err?.cancelled === true, 'cancel stops transcription', err ? err.message : 'finished without cancelling');
check((Date.now() - t) / 1000 < 8, 'cancel takes effect quickly');

console.log(failed ? `\n${failed} check(s) failed` : `\nAll transcription checks passed (fresh ${first.toFixed(1)}s, cached ${second.toFixed(1)}s)`);
process.exit(failed ? 1 : 0);
