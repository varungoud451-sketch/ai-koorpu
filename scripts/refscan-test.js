// Checks the frame-by-frame reference scan (server/refscan.js) and the renderer's reference-copying features
// (per-shot looks, flashes, graphic shots, stacked captions, corner badges, edited caption words).
// Uses only local ffmpeg-made media; no Claude, no network.  Run: node scripts/refscan-test.js
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scanReference, parseFrameStats, findShots } from '../server/refscan.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;
const check = (ok, name, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && extra ? `  (${extra})` : ''}`);
  if (!ok) failed++;
};
const ff = (args, cwd) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { cwd, stdio: ['ignore', 'ignore', 'pipe'] });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koorpu-refscan-'));

// A 9:16 "reference": 2 s black & white texture, hard cut to 2 s colour, 0.4 s red wash, 2 s colour, then a 1 s fade
// into 2 s of a white end card.
const W = 360, H = 640;
ff(['-f', 'lavfi', '-i', `testsrc2=s=${W}x${H}:r=30:d=2`, '-vf', 'hue=s=0', 'a.mp4'], dir);
ff(['-f', 'lavfi', '-i', `mandelbrot=s=${W}x${H}:r=30`, '-t', '2', 'b.mp4'], dir);
ff(['-f', 'lavfi', '-i', `testsrc=s=${W}x${H}:r=30:d=0.4`, '-vf', 'colorchannelmixer=rr=1:rg=0.6:rb=0.6:gr=0.1:gg=0.2:gb=0.1:br=0.1:bg=0.1:bb=0.2', 'c.mp4'], dir);
ff(['-f', 'lavfi', '-i', `smptebars=s=${W}x${H}:r=30:d=3`, '-vf', `fade=t=out:st=2:d=1:color=white`, 'd.mp4'], dir);
ff(['-f', 'lavfi', '-i', `color=c=white:s=${W}x${H}:r=30:d=2`, 'e.mp4'], dir);
fs.writeFileSync(path.join(dir, 'list.txt'), ['a', 'b', 'c', 'd', 'e'].map((x) => `file '${x}.mp4'`).join('\n'));
ff(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', 'reference.mp4'], dir);

// ---------- unit: parsing and shot finding ----------
const parsed = parseFrameStats('frame:0 pts:0 pts_time:0\nlavfi.scd.score=0.000\nlavfi.signalstats.SATAVG=0.5\nlavfi.signalstats.YAVG=100\nframe:1 pts:1 pts_time:0.033\nlavfi.scd.score=40\nlavfi.signalstats.SATAVG=30\n');
check(parsed.length === 2 && parsed[0].sat === 0.5 && parsed[1].scd === 40, 'frame statistics are parsed');
const synthetic = Array.from({ length: 60 }, (_, i) => ({ t: i / 30, scd: i === 30 ? 50 : 0, sat: i < 30 ? 1 : 30, y: 120, u: 128, v: 128 }));
const s2 = findShots(synthetic, 2);
check(s2.length === 2 && s2[0].tags.includes('black & white') && !s2[1].tags.includes('black & white'), 'a cut splits shots and black & white is measured', JSON.stringify(s2.map((s) => s.tags)));

// ---------- the real scan ----------
const logs = [];
const res = await scanReference(dir, 'reference.mp4', (l) => logs.push(l));
const shots = res.shots;
const at = (t) => shots.find((s) => s.start <= t && s.end > t);
check(shots.length >= 5 && shots.length <= 8, `shots found (${shots.length})`, shots.map((s) => `${s.start}-${s.end}`).join(' '));
check(at(1)?.tags.includes('black & white'), 'opening shot measured as black & white', JSON.stringify(at(1)));
check(Math.abs((at(2.5)?.start ?? -1) - 2) < 0.1, 'hard cut at 2 s found', JSON.stringify(at(2.5)));
check(at(4.2)?.tags.includes('red tint'), 'red wash measured as red tint', JSON.stringify(at(4.2)));
check(shots.some((s) => s.start > 5.8 && s.start < 8 && s.end > 8), 'the slow fade into the end card is found as a cut', shots.map((s) => `${s.start}-${s.end}`).join(' '));
check(at(8.5)?.tags.includes('white / flash'), 'white end card measured', JSON.stringify(at(8.5)));
const refFiles = fs.readdirSync(path.join(dir, 'ref'));
check(['scan.md', 'shots.json', 'hook.jpg', 'overview.jpg', 'sheet_01.jpg'].every((f) => refFiles.includes(f)) && !refFiles.includes('f'), 'scan files written, temporary frames removed', refFiles.join(','));
const md = fs.readFileSync(path.join(dir, 'ref', 'scan.md'), 'utf8');
check(md.includes('| 1 |') && md.includes('black & white') && md.includes('ref/sheet_01.jpg'), 'scan.md lists every shot and the sheets');
const sheetW = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width', '-of', 'csv=p=0', path.join(dir, 'ref', 'sheet_01.jpg')]).toString().trim());
check(sheetW > 1500, `contact sheet has 6 frames per row (${sheetW}px wide)`);
check(logs.some((l) => l.includes('frame by frame')), 'scan reports to the job log');

// ---------- renderer features ----------
const job = path.join(dir, 'job');
fs.mkdirSync(path.join(job, 'footage'), { recursive: true });
fs.mkdirSync(path.join(job, 'transcript'));
ff(['-f', 'lavfi', '-i', `testsrc2=s=1080x1920:r=30:d=6`, '-f', 'lavfi', '-i', 'sine=f=300:d=6', '-shortest', '-pix_fmt', 'yuv420p', 'footage/clip.mp4'], job);
const words = [['we', 0.2], ['are', 0.5], ['hiring', 0.8], ['video', 1.4], ['editors', 1.8], ['now', 2.4], ['apply', 3.2], ['today', 3.7]].map(([w, s]) => ({ s, e: s + 0.28, w }));
fs.writeFileSync(path.join(job, 'transcript', 'clip.json'), JSON.stringify({ words: words.map((w) => ({ ...w, w: 'wrong' })) }));
fs.writeFileSync(path.join(job, 'transcript', 'clip.edited.json'), JSON.stringify({ words }));
fs.writeFileSync(path.join(job, 'transcript', 'index.json'), JSON.stringify({ items: [{ role: 'footage', file: 'footage/clip.mp4', hasAudio: true, words: 'transcript/clip.json' }] }));
fs.writeFileSync(path.join(job, 'plan.json'), JSON.stringify({
  width: 1080, height: 1920, fps: 30,
  segments: [
    { clip: 'footage/clip.mp4', in: 0, out: 2, look: 'bw' },
    { clip: 'footage/clip.mp4', in: 2, out: 3, flashIn: '#FFFFFF' },
    { clip: 'footage/clip.mp4', in: 3, out: 3.5, look: { tint: '#E01010', strength: 0.7 } },
    { clip: 'footage/clip.mp4', in: 3.5, out: 4.5 },
    { graphic: { template: 'title', text: 'END CARD' }, duration: 1.5 },
  ],
  captions: { enabled: true, style: 'stacked', size: 110, highlight: '#FFE600', highlightWords: ['hiring'] },
  overlays: [{ type: 'badge', text: 'Carvinox', subtitle: 'Hyderabad', position: 'top-left' }],
  audio: { lufs: -14, music: 'none' },
}));
const build = spawnSync(process.execPath, [path.join(ROOT, 'server', 'tools', 'build.js'), '--render'], { cwd: job, encoding: 'utf8' });
check(build.status === 0, 'plan with looks, flash, graphic shot, stacked captions and badge renders', (build.stderr || build.stdout).slice(-300));
const dur = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path.join(job, 'output.mp4')]).toString());
check(Math.abs(dur - 6) < 0.15, `graphic shot adds its length (6 s, got ${dur.toFixed(2)})`);
const graph = fs.readFileSync(path.join(job, 'render.filtergraph'), 'utf8');
check(graph.includes('hue=s=0') && graph.includes('colorchannelmixer=') && /fade=t=in:st=0:d=[\d.]+:color=0xFFFFFF/.test(graph), 'looks and flash are in the filter graph');
check(graph.includes('textfile=overlays/o0a.txt') && graph.includes('drawbox='), 'corner badge is drawn');
const ass = fs.readFileSync(path.join(job, 'captions.ass'), 'utf8');
check(!ass.includes('wrong') && ass.includes('hiring'), 'edited caption words are used instead of the transcript');
check(/\\i1[^}]*}we are\\N\{[^}]*\\c&H0000E6FF[^}]*}hiring/.test(ass), 'stacked caption: small italic words above, key word in the highlight colour', ass.split('\n').find((l) => l.includes('hiring')));
const stat = (t) => {
  const out = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', path.join(job, 'output.mp4'), '-frames:v', '1', '-vf', 'crop=200:200:440:860,signalstats,metadata=print:file=-', '-f', 'null', '-'], { encoding: 'utf8' }).stdout;
  return parseFrameStats(`pts_time:${t}\n${out.split('\n').filter((l) => l.startsWith('lavfi')).join('\n')}`)[0];
};
const bw = stat(1.0);
const red = stat(3.25);
const normal = stat(4.0);
check(bw.sat < 3, `black & white shot has no colour (sat ${bw.sat})`);
check(red.v - red.u > 25, `tinted shot is red (V ${red.v} U ${red.u})`);
check(normal.sat > 10, `normal shot keeps its colour (sat ${normal.sat})`);

fs.rmSync(dir, { recursive: true, force: true });
console.log(failed ? `\n${failed} FAILED` : '\nAll reference scan checks passed');
process.exit(failed ? 1 : 0);
