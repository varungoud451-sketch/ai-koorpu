// Frame-by-frame scan of the reference video, done by the server before the editor (Claude) starts, so the editor
// sees EVERY shot instead of a handful of samples:
//   ref/shots.json   every shot with start/end and its measured look (black & white, colour tint, flash, brightness)
//   ref/scan.md      the same as a table, plus what to look at
//   ref/sheet_NN.jpg contact sheets: each shot as 3 frames (start, middle, end), labelled with shot number and time
//   ref/hook.jpg     the first seconds at 5 frames per second (caption animation, opening look)
//   ref/overview.jpg one frame every 2 s, the same layout the editor makes from its own output to compare
// Every frame is measured (one decode, scaled down): scene-change score + colour statistics.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

const FONT = (process.env.KOORPU_FONT_FILE || (process.platform === 'win32' ? 'C:/Windows/Fonts/arialbd.ttf' : '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'))
  .replace(/\\/g, '/').replace(/^([A-Za-z]):/, '$1\\:');
const hasFont = () => fs.existsSync(FONT.replace('\\:', ':'));
const SHOTS_PER_SHEET = 6; // 6 shots x 3 frames = an 6x3 grid
const MAX_SHOTS = 60;

function run(bin, args, { cwd, signal, timeout = 120000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { cwd, signal, timeout, windowsHide: true, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) =>
      err ? reject(Object.assign(err, { stderr: String(stderr).slice(-500) })) : resolve(String(stdout)));
  });
}

async function probe(file, cwd) {
  const out = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate:format=duration', '-of', 'json', file], { cwd });
  const j = JSON.parse(out);
  const s = j.streams?.[0] || {};
  const [a, b] = String(s.r_frame_rate || '30/1').split('/').map(Number);
  return { width: s.width || 0, height: s.height || 0, fps: b ? Math.round((a / b) * 100) / 100 : 30, duration: Number(j.format?.duration) || 0 };
}

/** Parses `metadata=print` output into [{ t, scd, sat, y, u, v }]. */
export function parseFrameStats(text) {
  const frames = [];
  let cur = null;
  for (const line of text.split(/\r?\n/)) {
    const m = /pts_time:([\d.]+)/.exec(line);
    if (m) {
      cur = { t: Number(m[1]), scd: 0, sat: 0, y: 0, u: 128, v: 128 };
      frames.push(cur);
      continue;
    }
    if (!cur) continue;
    const kv = /^lavfi\.(scd\.score|signalstats\.(SATAVG|YAVG|UAVG|VAVG))=([\d.]+)/.exec(line);
    if (!kv) continue;
    const val = Number(kv[3]);
    if (kv[1] === 'scd.score') cur.scd = val;
    else cur[{ SATAVG: 'sat', YAVG: 'y', UAVG: 'u', VAVG: 'v' }[kv[2]]] = val;
  }
  return frames;
}

const avg = (xs) => (xs.length ? xs.reduce((n, x) => n + x, 0) / xs.length : 0);
const r2 = (n) => Math.round(n * 100) / 100;

/** Measured look of a run of frames. */
function lookOf(fr) {
  const sat = avg(fr.map((f) => f.sat));
  const y = avg(fr.map((f) => f.y));
  const u = avg(fr.map((f) => f.u));
  const v = avg(fr.map((f) => f.v));
  const tags = [];
  if (sat < 4) tags.push('black & white');
  else if (v - 128 > 22 && v - u > 30) tags.push('red tint');
  else if (u - 128 > 22 && u - v > 30) tags.push('blue tint');
  else if (sat > 45) tags.push('very saturated');
  if (y > 200) tags.push('white / flash');
  else if (y < 35) tags.push('very dark');
  return { sat: r2(sat), y: r2(y), u: r2(u), v: r2(v), tags };
}

/** Shot boundaries from scene scores, plus look changes (e.g. black & white → colour inside one camera shot). */
export function findShots(frames, duration, { threshold = 9, minShot = 0.2 } = {}) {
  const cuts = [0];
  let back = 0;
  for (let i = 1; i < frames.length; i++) {
    const f = frames[i];
    const prev = frames[i - 1];
    const lookJump = (prev.sat < 4) !== (f.sat < 4) && Math.abs(f.sat - prev.sat) > 6;
    // Dissolves and fades change slowly, so no single frame scores high: compare with the frame ~0.5 s earlier.
    while (frames[back + 1] && frames[back + 1].t <= f.t - 0.5) back++;
    const old = frames[back];
    const drift = old && f.t - old.t >= 0.4 && (Math.abs(f.y - old.y) > 45 || Math.abs(f.sat - old.sat) > 18 || Math.abs(f.u - old.u) + Math.abs(f.v - old.v) > 22);
    const sinceCut = f.t - cuts[cuts.length - 1];
    if ((f.scd >= threshold || lookJump) && sinceCut >= minShot) cuts.push(f.t);
    else if (drift && sinceCut >= 0.6) cuts.push(f.t);
  }
  const shots = [];
  for (let i = 0; i < cuts.length; i++) {
    const start = cuts[i];
    const end = i + 1 < cuts.length ? cuts[i + 1] : duration;
    if (end - start < 0.04) continue;
    const fr = frames.filter((f) => f.t >= start && f.t < end);
    shots.push({ n: shots.length + 1, start: r2(start), end: r2(end), dur: r2(end - start), ...lookOf(fr.length ? fr : [frames[0]]) });
  }
  return shots;
}

async function grab(file, t, out, label, width, cwd, signal) {
  const draw = label && hasFont()
    ? `,drawtext=fontfile='${FONT}':text='${label}':x=8:y=h-th-10:fontsize=${Math.round(width / 11)}:fontcolor=white:box=1:boxcolor=black@0.65:boxborderw=6`
    : '';
  await run('ffmpeg', ['-v', 'error', '-y', '-ss', String(Math.max(0, t)), '-i', file, '-frames:v', '1', '-vf', `scale=${width}:-2${draw}`, '-q:v', '4', out], { cwd, signal });
}

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

/** Runs the whole scan. Returns { shots, sheets } or throws. Paths are relative to the job folder `dir`. */
export async function scanReference(dir, refRel, log = () => {}, { signal } = {}) {
  const t0 = Date.now();
  const outDir = path.join(dir, 'ref');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outDir, 'f'), { recursive: true });
  const info = await probe(refRel, dir);

  // 1. Every frame: scene score + colour statistics (one decode at 160 px wide).
  const stats = await run('ffmpeg', ['-v', 'error', '-i', refRel, '-an', '-vf', 'scale=160:-2,scdet=threshold=9:sc_pass=0,signalstats,metadata=print:file=-', '-f', 'null', '-'],
    { cwd: dir, signal, timeout: 300000 });
  const frames = parseFrameStats(stats);
  if (!frames.length) throw new Error('no frames could be read');
  let shots = findShots(frames, info.duration || frames[frames.length - 1].t);
  // Very long references: merge the shortest neighbours so the sheets stay readable.
  while (shots.length > MAX_SHOTS) {
    let k = 0;
    shots.forEach((s, i) => { if (i && s.dur < shots[k].dur) k = i; });
    const into = shots[k - 1] || shots[k + 1];
    into.start = Math.min(into.start, shots[k].start);
    into.end = Math.max(into.end, shots[k].end);
    into.dur = r2(into.end - into.start);
    shots.splice(k, 1);
    shots.forEach((s, i) => (s.n = i + 1));
  }

  // 2. Three frames per shot (start, middle, end), labelled, tiled into sheets.
  const jobs = [];
  for (const s of shots) {
    const pad = Math.min(0.08, s.dur * 0.15);
    [[s.start + pad, 'a'], [s.start + s.dur / 2, 'b'], [s.end - pad, 'c']].forEach(([t, k], j) =>
      jobs.push({ t, out: path.join('ref', 'f', `s${String(s.n).padStart(3, '0')}${k}.jpg`), label: j === 0 ? `S${s.n}  ${s.start.toFixed(1)}s` : j === 2 ? `${s.end.toFixed(1)}s` : '' }));
  }
  await pool(jobs, 4, (j) => grab(refRel, j.t, j.out, j.label, 270, dir, signal));
  const sheets = [];
  for (let i = 0; i < shots.length; i += SHOTS_PER_SHEET) {
    const group = shots.slice(i, i + SHOTS_PER_SHEET);
    const name = `sheet_${String(sheets.length + 1).padStart(2, '0')}.jpg`;
    const list = path.join(outDir, `${name}.txt`);
    fs.writeFileSync(list, group.flatMap((s) => ['a', 'b', 'c'].map((k) => `file 'f/s${String(s.n).padStart(3, '0')}${k}.jpg'`)).join('\n'));
    await run('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', path.basename(list), '-vf', 'tile=6x3:padding=4:color=white', '-frames:v', '1', '-q:v', '4', name], { cwd: outDir, signal });
    fs.rmSync(list, { force: true });
    group.forEach((s) => (s.sheet = name));
    sheets.push({ name, shots: group.map((s) => s.n) });
  }

  // 3. Opening seconds at 5 fps (caption animation, opening look) and a 1-frame-per-2-s overview.
  const hookLen = Math.min(4.8, info.duration || 4.8);
  await run('ffmpeg', ['-v', 'error', '-y', '-t', String(hookLen), '-i', refRel, '-vf', 'fps=5,scale=200:-2,tile=6x4:padding=3:color=white', '-frames:v', '1', '-q:v', '4', 'ref/hook.jpg'], { cwd: dir, signal });
  await run('ffmpeg', ['-v', 'error', '-y', '-i', refRel, '-vf', 'fps=1/2,scale=180:-2,tile=8x4:padding=3:color=white', '-frames:v', '1', '-q:v', '4', 'ref/overview.jpg'], { cwd: dir, signal });
  fs.rmSync(path.join(outDir, 'f'), { recursive: true, force: true });

  // 4. Shot list as JSON and as a readable table.
  const avgShot = r2(avg(shots.map((s) => s.dur)));
  fs.writeFileSync(path.join(outDir, 'shots.json'), JSON.stringify({ ...info, shotCount: shots.length, avgShot, shots }, null, 1));
  const rows = shots.map((s) => `| ${s.n} | ${s.start.toFixed(2)} | ${s.end.toFixed(2)} | ${s.dur.toFixed(2)} | ${s.tags.join(', ') || 'normal colour'} | ${s.sheet} |`);
  const md = [
    `# Reference scan (every frame measured)`,
    `${info.duration.toFixed(1)} s, ${info.width}x${info.height}, ${info.fps} fps, ${shots.length} shots, average shot ${avgShot} s.`,
    `Look tags are measured from the pixels: "black & white" = no colour, "red tint" = a red colour wash, "white / flash" = a flash frame.`,
    '',
    '| shot | start s | end s | length s | measured look | sheet |',
    '|---|---|---|---|---|---|',
    ...rows,
    '',
    `Sheets (each row = 2 shots, each shot = 3 frames: start, middle, end): ${sheets.map((s) => `ref/${s.name}`).join(', ')}.`,
    'Also: `ref/hook.jpg` (first seconds at 5 fps) and `ref/overview.jpg` (one frame every 2 s).',
  ].join('\n');
  fs.writeFileSync(path.join(outDir, 'scan.md'), md);
  log(`  ✓ reference scanned frame by frame: ${frames.length} frames, ${shots.length} shots, ${sheets.length} contact sheets (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  return { shots, sheets, info };
}
