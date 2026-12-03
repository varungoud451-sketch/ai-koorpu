#!/usr/bin/env node
// koorpu-build: turns plan.json into captions.ass + render.filtergraph, and (with --render) renders output.mp4.
// Run by the editing agent inside a job folder. Reads only local files; never touches the network.
//
//   koorpu-build            write captions.ass, render.filtergraph, render.cmd.txt and print a summary
//   koorpu-build --render   same, then run ffmpeg and check output.mp4
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildGraphic } from './graphics-engine.js';

const cwd = process.cwd();
const die = (msg) => {
  console.error(`koorpu-build: ${msg}`);
  process.exit(1);
};
const readJson = (f, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(cwd, f), 'utf8'));
  } catch (err) {
    if (fallback !== undefined) return fallback;
    die(`cannot read ${f}: ${err.message}`);
  }
};
const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const r3 = (n) => Math.round(n * 1000) / 1000;
// Fonts come from the server (Windows fonts locally, Liberation/DejaVu on Linux). Already ffmpeg-escaped.
// Takes plain paths (C:/Windows/...) and escapes the drive colon for ffmpeg; already-escaped values stay as they are.
const ffEsc = (p) => String(p).replace(/\\(?!:)/g, '/').replace(/^([A-Za-z]):/, '$1\\:');
const FONT_FILE = ffEsc(process.env.KOORPU_FONT_FILE || 'C:/Windows/Fonts/arialbd.ttf');
const FONTS_DIR = ffEsc(process.env.KOORPU_FONTS_DIR || 'C:/Windows/Fonts');
const safeFilter = (f) => {
  const s = String(f || '').trim();
  if (/:\/\/|\bmovie\b|\bamovie\b|\bsendcmd\b|\bzmq\b/i.test(s)) die(`filter not allowed: ${s}`);
  return s;
};
const insideJob = (p) => {
  const abs = path.resolve(cwd, p);
  if (!abs.startsWith(cwd) || !fs.existsSync(abs)) die(`file not found in job folder: ${p}`);
  return path.relative(cwd, abs).replace(/\\/g, '/');
};

const plan = readJson('plan.json');
const W = num(plan.width ?? plan.style?.width, 1080);
const H = num(plan.height ?? plan.style?.height, 1920);
const FPS = num(plan.fps ?? plan.style?.fps, 30);
const segments = Array.isArray(plan.segments) ? plan.segments : die('plan.json needs a "segments" array');
if (!segments.length) die('plan.json has no segments');

// ---------- inputs ----------
const inputs = []; // { args: [...], key }
function inputFor(file, extra = []) {
  const key = `${file}|${extra.join(' ')}`;
  let i = inputs.findIndex((x) => x.key === key);
  if (i < 0) {
    inputs.push({ key, args: [...extra, '-i', file] });
    i = inputs.length - 1;
  }
  return i;
}

// ---------- main timeline ----------
const cover = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1`;
const lines = [];
const timeline = []; // { seg, outStart, outEnd }
let t = 0;
// Which clips have an audio track (from the server's media prep, else ffprobe).
const prep = readJson('transcript/index.json', { items: [] });
const audioCache = {};
function hasAudio(clip) {
  if (clip in audioCache) return audioCache[clip];
  const known = (prep.items || []).find((i) => i.file === clip);
  if (known) return (audioCache[clip] = Boolean(known.hasAudio));
  const p = spawnSync(process.env.KOORPU_FFPROBE || 'ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', clip], { cwd, encoding: 'utf8' });
  return (audioCache[clip] = Boolean(String(p.stdout).trim()));
}

segments.forEach((s, n) => {
  const clip = insideJob(s.clip);
  const a = num(s.in, 0);
  const b = num(s.out, NaN);
  if (!(b > a)) die(`segment ${n + 1}: "out" must be greater than "in"`);
  const d = b - a;
  // One seeked input per segment: each decodes only its own range, so any segment order is cheap.
  const idx = inputFor(clip, ['-ss', String(r3(a)), '-t', String(r3(d))]);
  const z0 = Math.max(1, num(s.zoom, 1));
  const z1 = Math.max(1, num(s.zoomTo, z0));
  // Punch-in: scale up (optionally animated over the shot) then crop back to the frame.
  const zoom = z0 === 1 && z1 === 1
    ? ''
    : `,scale=w='trunc(${W}*(${z0}+(${r3(z1 - z0)})*min(t/${r3(d)},1))/2)*2':h=-2:eval=frame,crop=${W}:${H},setsar=1`;
  lines.push(`[${idx}:v]setpts=PTS-STARTPTS,fps=${FPS},${cover}${zoom},format=yuv420p,trim=duration=${r3(d)}[v${n}]`);
  const fade = Math.min(0.03, d / 4);
  const asrc = hasAudio(clip)
    ? `[${idx}:a]asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo`
    : `[${inputFor(`anullsrc=r=48000:cl=stereo:d=${r3(d)}`, ['-f', 'lavfi'])}:a]anull`;
  lines.push(`${asrc},apad,atrim=duration=${r3(d)},afade=t=in:d=${r3(fade)},afade=t=out:st=${r3(d - fade)}:d=${r3(fade)}[a${n}]`);
  timeline.push({ seg: s, clip, in: a, out: b, outStart: r3(t), outEnd: r3(t + d) });
  t += d;
});
const total = r3(t);
lines.push(`${segments.map((_, n) => `[v${n}][a${n}]`).join('')}concat=n=${segments.length}:v=1:a=1[vcat][acat]`);

// ---------- grade ----------
let vlast = 'vcat';
const grade = safeFilter(plan.style?.grade || plan.grade);
if (grade) {
  lines.push(`[${vlast}]${grade}[vg]`);
  vlast = 'vg';
}

// ---------- b-roll overlays ----------
const manifest = readJson('assets/manifest.json', []);
const broll = Array.isArray(plan.broll) ? plan.broll : [];
const brollUsed = [];
const graphicsUsed = [];
broll.forEach((br, n) => {
  const at = num(br.at, NaN);
  const dur = Math.min(15, Math.max(0.3, num(br.duration, 2)));
  if (!(at >= 0) || at >= total) return;
  const src = br.source || {};
  let idx;
  let chain;
  if (src.type === 'asset') {
    const asset = manifest.find((m) => m.id === src.id);
    if (!asset) return console.warn(`  skip b-roll ${n + 1}: asset "${src.id}" not in assets/manifest.json`);
    const file = insideJob(asset.file);
    if (asset.type === 'image') {
      idx = inputFor(file, ['-loop', '1', '-t', String(r3(dur + 0.5))]);
      // Slow push-in on stills.
      chain = `${cover.replace(`scale=${W}:${H}`, `scale=${W * 1.15}:${H * 1.15}`)},scale=w='trunc(${W}*(1+0.08*t/${r3(dur)})/2)*2':h=-2:eval=frame,crop=${W}:${H}`;
    } else {
      idx = inputFor(file, ['-stream_loop', '-1']);
      chain = cover;
    }
    brollUsed.push(asset.id);
  } else if (src.type === 'footage') {
    const file = insideJob(src.clip);
    idx = inputFor(file, ['-ss', String(r3(num(src.in, 0)))]);
    chain = `${cover}${num(src.zoom, 1) > 1 ? `,scale=${Math.round(W * src.zoom)}:-2,crop=${W}:${H}` : ''}`;
  } else if (src.type === 'graphic' || src.type === 'card') {
    // Animated graphic from the Graphics Engine (a plain "card" is the engine's title template).
    const g = buildGraphic(src.type === 'card' ? { ...src, template: 'title' } : src, { W, H, FPS, dur, font: FONT_FILE, theme: plan.graphics || {} });
    // The graph goes inside render.filtergraph (not on the command line, where Git Bash would rewrite its paths).
    lines.push(g.graph.replace(/\[(\w+)\]/g, (_, l) => `[g${n}_${l}]`));
    idx = `g${n}_out0`;
    chain = 'null';
    graphicsUsed.push(g.template);
  } else {
    return;
  }
  const pip = br.mode === 'pip';
  const scaleP = pip ? `,scale=${Math.round(W * 0.42)}:-2` : '';
  lines.push(`[${typeof idx === 'string' ? idx : `${idx}:v`}]trim=duration=${r3(dur)},setpts=PTS-STARTPTS,fps=${FPS},${chain}${scaleP},format=yuva420p,fade=t=in:d=0.15:alpha=1,fade=t=out:st=${r3(dur - 0.15)}:d=0.15:alpha=1,setpts=PTS+${r3(at)}/TB[b${n}]`);
  const pos = pip ? `x=W-w-${Math.round(W * 0.05)}:y=${Math.round(H * 0.12)}` : 'x=0:y=0';
  lines.push(`[${vlast}][b${n}]overlay=${pos}:enable='between(t,${r3(at)},${r3(at + dur)})':eof_action=pass[vb${n}]`);
  vlast = `vb${n}`;
});

// ---------- captions ----------
const cap = plan.captions || {};
let captionCount = 0;
if (cap.enabled !== false) {
  captionCount = writeCaptions();
  if (captionCount) {
    lines.push(`[${vlast}]subtitles=filename=captions.ass:fontsdir='${FONTS_DIR}'[vcap]`);
    vlast = 'vcap';
  }
}

// ---------- audio: speech + optional synthetic sfx ----------
let alast = 'acat';
const sfx = (Array.isArray(plan.sfx) ? plan.sfx : []).filter((s) => num(s.at, -1) >= 0 && num(s.at, 0) < total).slice(0, 60);
if (sfx.length) {
  const labels = [];
  sfx.forEach((s, n) => {
    const at = r3(num(s.at, 0));
    const vol = Math.min(1, Math.max(0.05, num(s.volume, 0.35)));
    let src;
    if (s.type === 'pop') src = `aevalsrc='${vol}*sin(2*PI*(900-600*t)*t)*exp(-30*t)':s=48000:d=0.15`;
    else if (s.type === 'hit') src = `aevalsrc='${vol}*sin(2*PI*60*t)*exp(-8*t)':s=48000:d=0.5`;
    else src = `anoisesrc=d=0.45:c=pink:a=${vol},bandpass=f=1800:w=1200,afade=t=in:d=0.2,afade=t=out:st=0.2:d=0.25`; // whoosh
    const idx = inputFor(src, ['-f', 'lavfi']);
    lines.push(`[${idx}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${Math.round(at * 1000)}:all=1[s${n}]`);
    labels.push(`[s${n}]`);
  });
  lines.push(`[${alast}]aformat=channel_layouts=stereo[aspeech];[aspeech]${labels.join('')}amix=inputs=${labels.length + 1}:duration=first:normalize=0[amix]`);
  alast = 'amix';
}
const lufs = Math.min(-9, Math.max(-24, num(plan.audio?.lufs, -14)));
lines.push(`[${alast}]loudnorm=I=${lufs}:TP=-1.5:LRA=11,aresample=48000[aout]`);
lines.push(`[${vlast}]null[vout]`);

fs.writeFileSync(path.join(cwd, 'render.filtergraph'), lines.join(';\n'));
const args = ['-y', '-hide_banner', '-v', 'error', '-stats', ...inputs.flatMap((i) => i.args), '-/filter_complex', 'render.filtergraph',
  '-map', '[vout]', '-map', '[aout]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', String(FPS),
  '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-t', String(total), 'output.mp4'];
fs.writeFileSync(path.join(cwd, 'render.cmd.txt'), `ffmpeg ${args.map((a) => (/[\s'|;]/.test(a) ? `"${a}"` : a)).join(' ')}\n`);

console.log(`Output: ${W}x${H} @ ${FPS}fps, ${segments.length} segments, total ${total}s (${(total / 60).toFixed(1)} min)`);
console.log(`Captions: ${captionCount} events · B-roll: ${brollUsed.length + broll.filter((b) => b.source?.type !== 'asset').length}${graphicsUsed.length ? ` (graphics: ${graphicsUsed.join(', ')})` : ''} · SFX: ${sfx.length}`);
console.log('Timeline (output seconds):');
for (const x of timeline.slice(0, 200)) console.log(`  ${x.outStart.toFixed(2)}-${x.outEnd.toFixed(2)}  ${x.clip} ${x.in}-${x.out}${x.seg.note ? `  (${x.seg.note})` : ''}`);
fs.writeFileSync(path.join(cwd, 'timeline.json'), JSON.stringify({ total, segments: timeline.map(({ seg, ...x }) => x) }, null, 2));

if (process.argv.includes('--render')) {
  const ffmpeg = process.env.KOORPU_FFMPEG || 'ffmpeg';
  console.log('Rendering output.mp4…');
  const res = spawnSync(ffmpeg, args, { cwd, stdio: ['ignore', 'inherit', 'inherit'] });
  if (res.status !== 0) die(`ffmpeg failed (exit ${res.status}). See render.filtergraph.`);
  const probe = spawnSync(process.env.KOORPU_FFPROBE || 'ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', 'output.mp4'], { cwd, encoding: 'utf8' });
  console.log(`Done: output.mp4 is ${Number(probe.stdout).toFixed(1)}s`);
}

// ---------- captions.ass ----------
function writeCaptions() {
  const index = readJson('transcript/index.json', { items: [] });
  const wordsByClip = {};
  for (const it of index.items || []) {
    if (it.role === 'footage' && it.words) wordsByClip[it.file] = readJson(it.words, { words: [] }).words || [];
  }
  const FILLER = /^(um+|uh+|erm+|hmm+|ah+|uhm+)[.,!?]*$/i;
  const keywords = new Set((cap.highlightWords || []).map((w) => norm(w)));
  const perCaption = Math.min(8, Math.max(1, num(cap.wordsPerCaption, 3)));
  const upper = cap.case === 'upper';

  // Words on the output timeline.
  const out = [];
  for (const seg of timeline) {
    for (const w of wordsByClip[seg.clip] || []) {
      if (w.s < seg.in - 0.05 || w.e > seg.out + 0.15 || FILLER.test(w.w)) continue;
      out.push({ s: Math.max(seg.outStart, seg.outStart + w.s - seg.in), e: Math.min(seg.outEnd, seg.outStart + w.e - seg.in), w: w.w, segEnd: seg.outEnd });
    }
  }
  if (!out.length) return 0;

  // Group into captions.
  const groups = [];
  let cur = [];
  out.forEach((w, i) => {
    cur.push(w);
    const next = out[i + 1];
    const brk = !next || cur.length >= perCaption || next.s - w.e > 0.45 || /[.!?,]$/.test(w.w) || next.s >= w.segEnd;
    if (brk) {
      groups.push(cur);
      cur = [];
    }
  });

  const color = (hex, alpha = '00') => {
    const h = String(hex || '').replace('#', '');
    if (!/^[0-9a-f]{6}$/i.test(h)) return null;
    return `&H${alpha}${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`.toUpperCase();
  };
  const primary = color(cap.primary, '00') || '&H00FFFFFF';
  const highlight = color(cap.highlight, '00') || '&H004DE1FF';
  const outline = color(cap.outline, '00') || '&H00000000';
  const align = { top: 8, center: 5, middle: 5 }[cap.position] || 2;
  const marginV = num(cap.marginV, align === 2 ? Math.round(H * 0.22) : align === 8 ? Math.round(H * 0.12) : 0);
  const size = num(cap.size, Math.round(W / 15));
  const font = String(cap.font || 'Arial Black').replace(/[,\n]/g, '');
  const mode = cap.highlightMode || (keywords.size ? 'keywords' : 'active-word');
  const pop = cap.animation === 'pop' ? '{\\fscx85\\fscy85\\t(0,90,\\fscx100\\fscy100)}' : cap.animation === 'fade' ? '{\\fad(80,60)}' : '';

  const ts = (x) => {
    const cs = Math.max(0, Math.round(x * 100));
    const h = Math.floor(cs / 360000);
    const m = Math.floor((cs % 360000) / 6000);
    const s = Math.floor((cs % 6000) / 100);
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
  };
  const clean = (w) => (upper ? w.toUpperCase() : w).replace(/[{}\\]/g, '');
  const events = [];
  groups.forEach((g, gi) => {
    const start = g[0].s;
    const nextStart = groups[gi + 1]?.[0].s ?? total;
    const end = Math.min(nextStart, g[g.length - 1].e + 0.25);
    if (mode === 'active-word') {
      // Karaoke-style: the spoken word lights up.
      g.forEach((w, wi) => {
        const ws = wi === 0 ? start : w.s;
        const we = wi === g.length - 1 ? end : g[wi + 1].s;
        if (we - ws < 0.04) return;
        const text = g.map((x, xi) => (xi === wi ? `{\\c${highlight}}${clean(x.w)}{\\c${primary}}` : clean(x.w))).join(' ');
        events.push(`Dialogue: 0,${ts(ws)},${ts(we)},Cap,,0,0,0,,${wi === 0 ? pop : ''}${text}`);
      });
    } else {
      const text = g.map((x) => (keywords.has(norm(x.w)) ? `{\\c${highlight}}${clean(x.w)}{\\c${primary}}` : clean(x.w))).join(' ');
      events.push(`Dialogue: 0,${ts(start)},${ts(end)},Cap,,0,0,0,,${pop}${text}`);
    }
  });

  const ass = [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, 'WrapStyle: 0', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Cap,${font},${size},${primary},${highlight},${outline},&H80000000,-1,0,0,0,100,100,0,0,1,${num(cap.outlineWidth, Math.round(size / 12))},${num(cap.shadow, 1)},${align},${Math.round(W * 0.08)},${Math.round(W * 0.08)},${marginV},1`,
    '',
    '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...events,
  ].join('\n');
  fs.writeFileSync(path.join(cwd, 'captions.ass'), ass);
  return events.length;
}

function norm(w) {
  return String(w).toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
}
