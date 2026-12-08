// Removes this computer's folders from text that will be public (the recorded replay): the job folder becomes "."
// and any home folder (C:\Users\<name>, /home/<name>, /Users/<name>) becomes "~". Works on raw and JSON-escaped text.
//   node scripts/scrub-paths.js replay/trace.json replay/run.json
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const SEP = String.raw`(?:\\\\|\\|/)`; // "\\" (JSON-escaped), "\" or "/"
const JOB_DIR = new RegExp(String.raw`[A-Za-z]:${SEP}[^"\s]*?${SEP}jobs${SEP}[0-9a-f-]{36}`, 'gi');
const WIN_HOME = new RegExp(String.raw`[A-Za-z]:${SEP}Users${SEP}[^\\/"\s]+`, 'gi');
const NIX_HOME = /\/(?:home|Users)\/[^/"\s]+/g;

export function scrubPaths(text) {
  return String(text).replace(JOB_DIR, '.').replace(WIN_HOME, '~').replace(NIX_HOME, '~');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const file of process.argv.slice(2)) {
    const after = scrubPaths(fs.readFileSync(file, 'utf8'));
    if (file.endsWith('.json')) JSON.parse(after); // never write broken JSON
    fs.writeFileSync(file, after);
    console.log(`scrubbed ${file}`);
  }
}
