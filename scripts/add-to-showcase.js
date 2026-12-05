// Adds a finished edit to the Showcase page ("Our edited videos").
//   node scripts/add-to-showcase.js <jobId> --title "Back pain explainer" --category clinics [--language Telugu] [--version 2] [--no-before]
//   node scripts/add-to-showcase.js --list            (shows what is in the Showcase)
//   node scripts/add-to-showcase.js --remove <id>     (takes one off and deletes its files)
// Only add videos the owner has permission to show publicly.
// Copies the edit (made streamable), a short "before" clip from the first raw file (unless --no-before) and a poster
// frame into DATA_DIR/showcase/, and lists them in showcase.json.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { JOBS_DIR } from '../server/config.js';
import { SHOWCASE_DIR, SHOWCASE_FILE, CATEGORIES, readShowcase } from '../server/showcase.js';

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};
const save = (list) => fs.writeFileSync(SHOWCASE_FILE, JSON.stringify(list, null, 2));
fs.mkdirSync(SHOWCASE_DIR, { recursive: true });

if (args.includes('--list')) {
  const list = readShowcase();
  if (!list.length) console.log('The Showcase is empty.');
  for (const e of list) console.log(`${e.id}  ${e.category}  ${e.title}`);
  process.exit(0);
}
if (args.includes('--remove')) {
  const id = flag('remove');
  const list = readShowcase();
  const entry = list.find((e) => e.id === id);
  if (!entry) fail(`No showcase entry "${id}".`);
  for (const f of [entry.after, entry.before, entry.poster]) if (f) fs.rmSync(path.join(SHOWCASE_DIR, f), { force: true });
  save(list.filter((e) => e.id !== id));
  console.log(`Removed "${entry.title}".`);
  process.exit(0);
}

const jobId = args[0];
if (!jobId || jobId.startsWith('--')) fail('Usage: node scripts/add-to-showcase.js <jobId> --title "..." --category clinics|podcasts|education|business|creators');
const dir = path.join(JOBS_DIR, jobId);
let job;
try {
  job = JSON.parse(fs.readFileSync(path.join(dir, 'job.json'), 'utf8'));
} catch {
  fail(`Job ${jobId} not found.`);
}
const version = Number(flag('version')) || job.version;
const output = path.join(dir, `output_v${version}.mp4`);
if (!fs.existsSync(output)) fail(`This job has no finished video v${version}.`);
const title = (flag('title') || '').trim().slice(0, 80);
if (!title) fail('Please give a --title.');
const category = flag('category') || 'creators';
if (!(category in CATEGORIES)) fail(`Category must be one of: ${Object.keys(CATEGORIES).join(', ')}`);

const slug = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'edit'}-${Date.now().toString(36)}`;
const ff = (a) => {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a], { encoding: 'utf8' });
  if (r.status !== 0) fail(`ffmpeg failed: ${(r.stderr || '').slice(0, 400)}`);
};
const probe = (file) => {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  return Math.round(Number(r.stdout.trim()) || 0);
};

const after = `${slug}-after.mp4`;
ff(['-i', output, '-c', 'copy', '-movflags', '+faststart', path.join(SHOWCASE_DIR, after)]);
const durationSec = probe(path.join(SHOWCASE_DIR, after));

const poster = `${slug}-poster.jpg`;
ff(['-ss', String(Math.min(2, Math.max(0, durationSec - 1))), '-i', output, '-frames:v', '1', '-vf', 'scale=-2:960', '-q:v', '3', path.join(SHOWCASE_DIR, poster)]);

let before = null;
const raw = job.files?.footage?.[0];
if (!args.includes('--no-before') && raw && fs.existsSync(path.join(dir, raw.path))) {
  before = `${slug}-before.mp4`;
  ff(['-i', path.join(dir, raw.path), '-t', String(Math.min(60, Math.max(15, durationSec))), '-vf', 'scale=-2:min(960\\,ih)', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26',
    '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', path.join(SHOWCASE_DIR, before)]);
}

const list = readShowcase();
list.unshift({ id: slug, title, category, language: (flag('language') || '').slice(0, 30), durationSec, after, before, poster, addedAt: new Date().toISOString() });
save(list);
console.log(`Added "${title}" (${durationSec}s) to the Showcase${before ? ' with a before clip' : ''}.`);
