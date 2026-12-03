// Times the transcription step on a job folder: node scripts/transcribe-bench.js <jobDir> [module]
// module defaults to server/media.js; pass test-output/media-before.mjs to time the old code.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const dir = path.resolve(process.argv[2] || 'test-output/bench');
const mod = await import(pathToFileURL(path.resolve(process.argv[3] || 'server/media.js')).href);
const job = JSON.parse(fs.readFileSync(path.join(dir, 'job.json'), 'utf8'));
fs.rmSync(path.join(dir, 'transcript'), { recursive: true, force: true });
const t0 = Date.now();
const index = await mod.prepareMedia(dir, job, (m) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${m}`), {});
const words = index.items.reduce((n, i) => n + (i.wordCount || 0), 0);
console.log(`RESULT ${index.items.length} files, ${words} words, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
