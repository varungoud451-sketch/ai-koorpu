#!/usr/bin/env node
// koorpu-build: turns plan.json into captions.ass + render.filtergraph, and (with --render) renders output.mp4.
// Run by the editing agent inside a job folder. Reads only local files; never touches the network.
//
//   koorpu-build            write captions.ass, render.filtergraph, render.cmd.txt and print a summary
//   koorpu-build --render   same, then run ffmpeg and check output.mp4
//   koorpu-build --export --tag T [--width W --height H --fps F --crf C --preset P --watermark --no-captions --captions-only]
//                           (server only) writes export/T.{ass,filtergraph,args.json,cues.json} for an export render at
//                           other settings; the edit's own files (captions.ass, output.mp4, timeline.json) are untouched.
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

// ---------- export options (server only) ----------
const argv = process.argv.slice(2);
const opt = (name, d) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d;
};
const EXPORT = argv.includes('--export');
const TAG = EXPORT ? String(opt('tag', 'export')).replace(/[^\w-]/g, '') : '';
const CAPTIONS_ONLY = EXPORT && argv.includes('--captions-only');
const BURN_CAPTIONS = !(EXPORT && argv.includes('--no-captions'));
const WATERMARK = EXPORT && argv.includes('--watermark');
if (EXPORT) fs.mkdirSync(path.join(cwd, 'export'), { recursive: true });
const outName = (ext) => (EXPORT ? `export/${TAG}.${ext}` : ext === 'ass' ? 'captions.ass' : `render.${ext}`);

const plan = readJson('plan.json');
const PLAN_W = num(plan.width ?? plan.style?.width, 1080);
const PLAN_H = num(plan.height ?? plan.style?.height, 1920);
// --scale F (server fallback when a full-size render fails): render smaller; pixel sizes scale with it (PX below).
const SCALE = EXPORT ? 1 : Math.min(1, Math.max(0.25, num(opt('scale'), 1)));
const even = (n) => Math.max(2, Math.round(n / 2) * 2);
const W = EXPORT ? num(opt('width'), PLAN_W) : even(PLAN_W * SCALE);
const H = EXPORT ? num(opt('height'), PLAN_H) : even(PLAN_H * SCALE);
// --simple-graphics (server fallback): every graphic becomes the plain title template.
const SIMPLE_GRAPHICS = argv.includes('--simple-graphics');
// Tests only (ignored in production): KOORPU_TEST_FAULTS=render-full,graphic:stat forces failures to prove the fallbacks.
const FAULTS = process.env.NODE_ENV === 'production' ? [] : String(process.env.KOORPU_TEST_FAULTS || '').split(',').map((s) => s.trim()).filter(Boolean);
const FPS = EXPORT ? num(opt('fps'), num(plan.fps ?? plan.style?.fps, 30)) : num(plan.fps ?? plan.style?.fps, 30);
// Pixel sizes in the plan (caption size, margins) were chosen for the plan's width: scale them to the export size.
const PX = W / PLAN_W;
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

// ---------- graphics with fallbacks ----------
// A graphic that cannot be built falls back to a simpler one: its own template → plain title card → solid colour card.
// Each fallback prints a "fallback:" line that the server shows in the agent trace.
function graphicText(src) {
  const items = Array.isArray(src.items) ? src.items.join(' · ') : '';
  return String(src.text || src.title || src.label || items || (src.value != null ? `${src.prefix || ''}${src.value}${src.suffix || ''}` : '') || ' ').slice(0, 60);
}
function safeGraphic(src, opts) {
  const wanted = src.type === 'card' ? { ...src, template: 'title' } : src;
  if (!SIMPLE_GRAPHICS) {
    try {
      if (FAULTS.includes(`graphic:${wanted.template}`)) throw new Error('test fault');
      return buildGraphic(wanted, opts);
    } catch (err) {
      console.log(`fallback: graphic "${wanted.template || 'title'}" failed (${err.message}); used a simpler title card`);
    }
  }
  try {
    return buildGraphic({ template: 'title', text: graphicText(src) }, opts);
  } catch (err) {
    console.log(`fallback: title card failed (${err.message}); used a plain colour card`);
    const bg = /^#?[0-9a-f]{6}$/i.test(String(opts.theme?.background || '')) ? String(opts.theme.background).replace('#', '') : '0B1220';
    return { graph: `color=c=0x${bg}:s=${opts.W}x${opts.H}:r=${opts.FPS}:d=${r3(opts.dur)},format=yuva420p[out0]`, template: 'plain' };
  }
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

// Per-shot look: "bw" (black & white), { "tint": "#E01010", "strength": 0.6 } (colour wash), plus "flashIn": "#FFFFFF"
// (the shot starts on a flash of that colour that fades out over ~0.2 s), as reference videos often do.
function lookChain(s) {
  const parts = [];
  const look = s.look;
  if (look === 'bw' || look === 'blackwhite' || look?.type === 'bw') parts.push('hue=s=0');
  const tint = typeof look === 'object' && look ? look.tint || look.color : null;
  const hex = /^#?([0-9a-f]{6})$/i.exec(String(tint || ''));
  if (hex) {
    const k = Math.min(1, Math.max(0.1, num(look.strength, 0.6)));
    const [tr, tg, tb] = [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16) / 255);
    const row = (c, own) => ['r', 'g', 'b'].map((ch, j) => { const lum = [0.3, 0.59, 0.11][j] * k * c * 1.6; return r3((j === own ? 1 - k : 0) + lum); });
    const [rr, rg, rb] = row(tr, 0);
    const [gr, gg, gb] = row(tg, 1);
    const [br, bg, bb] = row(tb, 2);
    parts.push(`colorchannelmixer=rr=${rr}:rg=${rg}:rb=${rb}:gr=${gr}:gg=${gg}:gb=${gb}:br=${br}:bg=${bg}:bb=${bb}`);
  }
  const flash = /^#?([0-9a-f]{6})$/i.exec(String(s.flashIn || ''));
  if (flash) parts.push(`fade=t=in:st=0:d=${r3(Math.min(0.25, num(s.out, 1) - num(s.in, 0)))}:color=0x${flash[1]}`);
  return parts.length ? ',' + parts.join(',') : '';
}

segments.forEach((s, n) => {
  if (s.graphic && !s.clip) {
    // A graphic shot with no camera footage (end card, title card): silent, rendered by the Graphics Engine.
    const d = Math.min(8, Math.max(0.5, num(s.duration, 2)));
    const g = safeGraphic(s.graphic, { W, H, FPS, dur: d, font: FONT_FILE, theme: plan.graphics || {} });
    lines.push(g.graph.replace(/\[(\w+)\]/g, (_, l) => `[gs${n}_${l}]`));
    lines.push(`[gs${n}_out0]trim=duration=${r3(d)},setpts=PTS-STARTPTS,fps=${FPS},format=yuv420p${lookChain({ ...s, in: 0, out: d })}[v${n}]`);
    lines.push(`[${inputFor(`anullsrc=r=48000:cl=stereo:d=${r3(d)}`, ['-f', 'lavfi'])}:a]anull,atrim=duration=${r3(d)}[a${n}]`);
    timeline.push({ seg: s, clip: null, in: 0, out: d, outStart: r3(t), outEnd: r3(t + d) });
    t += d;
    return;
  }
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
  lines.push(`[${idx}:v]setpts=PTS-STARTPTS,fps=${FPS},${cover}${zoom}${lookChain(s)},format=yuv420p,trim=duration=${r3(d)}[v${n}]`);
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
    const g = safeGraphic(src, { W, H, FPS, dur, font: FONT_FILE, theme: plan.graphics || {} });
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

// ---------- overlays: brand badge / handle that stays on screen (like the reference's corner badges) ----------
// plan.overlays = [{ "type": "badge", "text": "Brand", "subtitle": "City", "position": "top-left" | "top-right",
//                    "color": "#FFFFFF", "accent": "#1B2A6B", "from": 0, "to": 30 }]   (from/to: output seconds, optional)
const overlays = (Array.isArray(plan.overlays) ? plan.overlays : []).slice(0, 4);
if (overlays.length) fs.mkdirSync(path.join(cwd, 'overlays'), { recursive: true });
overlays.forEach((o, n) => {
  const text = String(o.text || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 40);
  const sub = String(o.subtitle || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 40);
  if (!text) return;
  const hex = (v, d) => (/^#?[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).replace('#', '') : d);
  const fg = hex(o.color, 'FFFFFF');
  const accent = hex(o.accent, '1B2A6B');
  const right = o.position === 'top-right';
  const big = Math.round(H * 0.03);
  const small = Math.round(big * 0.75);
  const m = Math.round(W * 0.04);
  const top = Math.round(H * 0.035);
  const f1 = `overlays/o${n}a.txt`;
  const f2 = `overlays/o${n}b.txt`;
  fs.writeFileSync(path.join(cwd, f1), sub ? text : text);
  if (sub) fs.writeFileSync(path.join(cwd, f2), sub);
  const from = Math.max(0, num(o.from, 0));
  const to = Math.min(total, num(o.to, total));
  const en = `:enable='between(t,${r3(from)},${r3(to)})'`;
  const barH = sub ? small + big + 10 : big + 6;
  const x = right ? `w-tw-${m}` : String(m + Math.round(W * 0.022));
  const draws = [
    `drawbox=x=${right ? W - m - Math.round(W * 0.012) : m}:y=${top}:w=${Math.round(W * 0.012)}:h=${barH}:color=0x${accent}:t=fill${en}`,
    `drawtext=fontfile='${FONT_FILE}':textfile=${f1}:fontsize=${sub ? small : big}:fontcolor=0x${fg}:borderw=2:bordercolor=black@0.5:shadowcolor=black@0.5:shadowx=2:shadowy=2:x=${right ? `w-tw-${m + Math.round(W * 0.022)}` : x}:y=${top}${en}`,
  ];
  if (sub) draws.push(`drawtext=fontfile='${FONT_FILE}':textfile=${f2}:fontsize=${big}:fontcolor=0x${accent}:borderw=3:bordercolor=white@0.9:x=${right ? `w-tw-${m + Math.round(W * 0.022)}` : x}:y=${top + small + 8}${en}`);
  lines.push(`[${vlast}]${draws.join(',')}[vo${n}]`);
  vlast = `vo${n}`;
});

// ---------- captions ----------
const cap = plan.captions || {};
let captionCount = 0;
let cues = [];
if (cap.enabled !== false || EXPORT) {
  captionCount = writeCaptions();
  if (captionCount && cap.enabled !== false && BURN_CAPTIONS) {
    lines.push(`[${vlast}]subtitles=filename=${outName('ass')}:fontsdir='${FONTS_DIR}'[vcap]`);
    vlast = 'vcap';
  }
}

// ---------- watermark (free-plan exports) ----------
if (WATERMARK) {
  lines.push(`[${vlast}]drawtext=fontfile='${FONT_FILE}':text='AI Koorpu':fontsize=max(18\\,h/24):fontcolor=white@0.85:borderw=2:bordercolor=black@0.35:shadowcolor=black@0.45:shadowx=2:shadowy=2:x=w-tw-w*0.045:y=h-th-h*0.04[vwm]`);
  vlast = 'vwm';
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
// ---------- background music (the Sound Designer) ----------
// The music the user chose in the Studio is in music/selection.json (written by the server: generated loop or their own
// track). plan.audio.music = { volume, start, fadeIn, fadeOut, duck, alignBeats, off } tunes it. It is trimmed or looped
// to the edit length, faded, ducked under speech, and (when the tempo is known) shifted so beats land on cuts.
// Older plans may name a file as a string; that is honoured in exports only, as before.
const clampN = (v, lo, hi, d) => Math.min(hi, Math.max(lo, num(v, d)));
const musicSel = readJson('music/selection.json', null);
const pm = plan.audio?.music;
const tune = pm && typeof pm === 'object' ? pm : {};
let musicFile = null;
if (musicSel?.file && !tune.off && fs.existsSync(path.resolve(cwd, musicSel.file))) musicFile = insideJob(musicSel.file);
else if (EXPORT && typeof pm === 'string' && /\.(mp3|m4a|aac|wav|ogg|opus|flac)$/i.test(pm)
  && fs.existsSync(path.resolve(cwd, pm)) && path.resolve(cwd, pm).startsWith(cwd)) musicFile = insideJob(pm);
let musicReport = null;
if (musicFile) {
  const fromSel = Boolean(musicSel?.file) && musicFile === insideJob(musicSel.file);
  const trackLen = fromSel ? num(musicSel.duration, 0) : 0;
  const vol = clampN(tune.volume ?? plan.audio?.musicVolume, 0.02, 1, fromSel ? 0.18 : 0.2);
  const fadeIn = Math.min(clampN(tune.fadeIn, 0, 5, 1), total / 4);
  const fadeOut = Math.min(clampN(tune.fadeOut, 0, 8, fromSel ? 2 : 1.5), total / 4);
  let start = clampN(tune.start, 0, Math.max(0, trackLen - 1), 0);
  // Beat alignment: pick the beat phase that the most cut points (shots, B-roll, SFX) fall on, then start the music so
  // its beat grid has that phase on the output timeline.
  const bpm = fromSel ? num(musicSel.bpm, 0) : 0;
  let aligned = null;
  const cuts = [...timeline.slice(1).map((x) => x.outStart), ...broll.map((b) => num(b.at, -1)), ...sfx.map((s) => num(s.at, -1))]
    .filter((c) => c > 0.2 && c < total - 0.2);
  if (bpm >= 40 && bpm <= 240 && tune.alignBeats !== false && cuts.length) {
    const P = 60 / bpm;
    const near = (c, phase) => {
      const d = Math.abs((((c - phase) % P) + P) % P);
      return Math.min(d, P - d) <= 0.05;
    };
    let best = { phase: 0, hits: -1 };
    for (let phase = 0; phase < P; phase += 0.01) {
      const hits = cuts.filter((c) => near(c, phase)).length;
      if (hits > best.hits) best = { phase, hits };
    }
    const first = num(musicSel.firstBeat, 0);
    start = r3(start + ((((first - best.phase - start) % P) + P) % P));
    if (trackLen && start > trackLen - 1) start = r3(Math.max(0, start - P * Math.ceil((start - (trackLen - 1)) / P)));
    aligned = { hits: best.hits, cuts: cuts.length };
  }
  const loops = !trackLen || musicSel?.loop || start + total > trackLen;
  const mi = inputFor(musicFile, loops ? ['-stream_loop', '-1'] : []);
  lines.push(`[${mi}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=start=${r3(start)}:duration=${total},asetpts=PTS-STARTPTS,volume=${r3(vol)}${fadeIn > 0 ? `,afade=t=in:d=${r3(fadeIn)}` : ''}${fadeOut > 0 ? `,afade=t=out:st=${r3(Math.max(0, total - fadeOut))}:d=${r3(fadeOut)}` : ''}[mus]`);
  musicReport = { name: fromSel ? musicSel.name : path.basename(musicFile), start: r3(start), volume: r3(vol), loops, duck: (tune.duck ?? plan.audio?.duck) !== false, bpm: bpm || null, aligned };
  if ((tune.duck ?? plan.audio?.duck) !== false) {
    lines.push(`[${alast}]asplit=2[sp1][sp2];[mus][sp2]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=400[mduck];[sp1][mduck]amix=inputs=2:duration=first:normalize=0[amus]`);
  } else {
    lines.push(`[${alast}][mus]amix=inputs=2:duration=first:normalize=0[amus]`);
  }
  alast = 'amus';
}
const lufs = Math.min(-9, Math.max(-24, num(plan.audio?.lufs, -14)));
lines.push(`[${alast}]loudnorm=I=${lufs}:TP=-1.5:LRA=11,aresample=48000[aout]`);
lines.push(`[${vlast}]null[vout]`);

if (EXPORT) {
  // Export: write the graph and the ffmpeg arguments for the server to run (with progress), then stop.
  fs.writeFileSync(path.join(cwd, outName('cues.json')), JSON.stringify({ total, cues }, null, 2));
  let graph = lines.join(';\n');
  let exportArgs;
  const crf = String(Math.min(40, Math.max(14, num(opt('crf'), 23))));
  const preset = /^(ultrafast|superfast|veryfast|faster|fast|medium|slow)$/.test(opt('preset', '')) ? opt('preset') : 'veryfast';
  if (CAPTIONS_ONLY) {
    if (!captionCount) die('this edit has no captions to export');
    // Animated captions on a transparent background (VP9 with alpha), for use in other editors.
    graph = `color=c=black@0.0:s=${W}x${H}:r=${FPS}:d=${total},format=yuva420p,subtitles=filename=${outName('ass')}:fontsdir='${FONTS_DIR}':alpha=1,format=yuva420p[vout]`;
    exportArgs = ['-y', '-hide_banner', '-v', 'error', '-/filter_complex', outName('filtergraph'), '-map', '[vout]',
      '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '34', '-deadline', 'good', '-cpu-used', '5', '-row-mt', '1', '-auto-alt-ref', '0', '-an', '-t', String(total), outName('webm')];
  } else {
    exportArgs = ['-y', '-hide_banner', '-v', 'error', ...inputs.flatMap((i) => i.args), '-/filter_complex', outName('filtergraph'),
      '-map', '[vout]', '-map', '[aout]', '-c:v', 'libx264', '-preset', preset, '-crf', crf, '-pix_fmt', 'yuv420p', '-r', String(FPS),
      '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-t', String(total), outName('mp4')];
  }
  fs.writeFileSync(path.join(cwd, outName('filtergraph')), graph);
  fs.writeFileSync(path.join(cwd, outName('args.json')), JSON.stringify({ total, width: W, height: H, fps: FPS, captions: captionCount, args: exportArgs }, null, 2));
  console.log(`Export ${TAG}: ${W}x${H} @ ${FPS}fps, ${total}s, captions ${captionCount}${WATERMARK ? ', watermark' : ''}${CAPTIONS_ONLY ? ', captions only' : ''}${musicReport && !CAPTIONS_ONLY ? `, music ${musicReport.name}` : ''}`);
  process.exit(0);
}

fs.writeFileSync(path.join(cwd, 'render.filtergraph'), lines.join(';\n'));
const args = ['-y', '-hide_banner', '-v', 'error', '-stats', ...inputs.flatMap((i) => i.args), '-/filter_complex', 'render.filtergraph',
  '-map', '[vout]', '-map', '[aout]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', String(FPS),
  '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-t', String(total), 'output.mp4'];
fs.writeFileSync(path.join(cwd, 'render.cmd.txt'), `ffmpeg ${args.map((a) => (/[\s'|;]/.test(a) ? `"${a}"` : a)).join(' ')}\n`);

console.log(`Output: ${W}x${H} @ ${FPS}fps, ${segments.length} segments, total ${total}s (${(total / 60).toFixed(1)} min)`);
console.log(`Captions: ${captionCount} events · B-roll: ${brollUsed.length + broll.filter((b) => b.source?.type !== 'asset').length}${graphicsUsed.length ? ` (graphics: ${graphicsUsed.join(', ')})` : ''} · SFX: ${sfx.length}`);
if (musicReport) {
  console.log(`Music: ${musicReport.name} · from ${musicReport.start}s · volume ${musicReport.volume}${musicReport.loops ? ' · looped' : ''}${musicReport.duck ? ' · ducked under speech' : ''}${musicReport.aligned ? ` · ${musicReport.aligned.hits} of ${musicReport.aligned.cuts} cuts on the beat (${musicReport.bpm} BPM)` : ''}`);
  fs.writeFileSync(path.join(cwd, 'music', 'mix.json'), JSON.stringify(musicReport, null, 2));
} else if (musicSel?.file) console.log('Music: off (plan.audio.music.off)');
console.log('Timeline (output seconds):');
for (const x of timeline.slice(0, 200)) console.log(`  ${x.outStart.toFixed(2)}-${x.outEnd.toFixed(2)}  ${x.clip} ${x.in}-${x.out}${x.seg.note ? `  (${x.seg.note})` : ''}`);
fs.writeFileSync(path.join(cwd, 'timeline.json'), JSON.stringify({ total, segments: timeline.map(({ seg, ...x }) => x) }, null, 2));

if (process.argv.includes('--render') && process.env.KOORPU_NO_RENDER === '1') {
  console.log('Not rendering: in the agent team the Director renders the video. plan.json, captions.ass and timeline.json are ready.');
} else if (process.argv.includes('--render')) {
  if (FAULTS.includes('render-full') && SCALE === 1) die('test fault: full-size render failed');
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
    if (it.role !== 'footage' || !it.words) continue;
    // The editor may write corrected caption words (spelling, romanised Telugu, …) with the same timings to
    // transcript/<clip>.edited.json; the build prefers it.
    const edited = it.words.replace(/\.json$/, '.edited.json');
    const fixed = fs.existsSync(path.join(cwd, edited)) ? readJson(edited, null)?.words : null;
    wordsByClip[it.file] = Array.isArray(fixed) && fixed.length ? fixed : readJson(it.words, { words: [] }).words || [];
  }
  const FILLER = /^(um+|uh+|erm+|hmm+|ah+|uhm+)[.,!?]*$/i;
  const keywords = new Set((cap.highlightWords || []).map((w) => norm(w)));
  const stacked = cap.style === 'stacked';
  const perCaption = stacked ? Math.min(3, Math.max(1, num(cap.wordsPerCaption, 3))) : Math.min(8, Math.max(1, num(cap.wordsPerCaption, 3)));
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
  const marginV = cap.marginV != null ? Math.round(num(cap.marginV, 0) * PX) : align === 2 ? Math.round(H * 0.22) : align === 8 ? Math.round(H * 0.12) : 0;
  const size = cap.size != null ? Math.max(8, Math.round(num(cap.size, W / 15) * PX)) : Math.round(W / 15);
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
    cues.push({ start: r3(start), end: r3(end), text: g.map((x) => String(upper ? x.w.toUpperCase() : x.w)).join(' ') });
    if (stacked) {
      // Three tiers like many talking-head reels: small italic word(s) above, the key word big in the highlight
      // colour, small letter-spaced capitals below. The key word is a highlight word if there is one, else the longest.
      let k = g.findIndex((x) => keywords.has(norm(x.w)));
      if (k < 0) k = g.reduce((bi, x, i) => (norm(x.w).length > norm(g[bi].w).length ? i : bi), 0);
      const above = g.slice(0, k).map((x) => clean(x.w)).join(' ');
      const below = g.slice(k + 1).map((x) => clean(x.w).toUpperCase()).join(' ');
      const main = clean(g[k].w);
      const smallSz = Math.round(size * 0.42);
      const tinySz = Math.round(size * 0.3);
      const parts = [];
      if (above) parts.push(`{\\fs${smallSz}\\i1\\b0\\c${primary}\\bord${Math.max(1, Math.round(smallSz / 14))}}${above}`);
      parts.push(`{\\fs${size}\\i0\\b1\\c${highlight}\\bord${Math.round(size / 12)}}${main}`);
      if (below) parts.push(`{\\fs${tinySz}\\i0\\b0\\fsp${Math.round(tinySz * 0.5)}\\c${primary}\\bord${Math.max(1, Math.round(tinySz / 12))}}${below}`);
      events.push(`Dialogue: 0,${ts(start)},${ts(end)},Cap,,0,0,0,,${pop}${parts.join('\\N')}`);
    } else if (mode === 'active-word') {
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
    `Style: Cap,${font},${size},${primary},${highlight},${outline},&H80000000,-1,0,0,0,100,100,0,0,1,${cap.outlineWidth != null ? r3(num(cap.outlineWidth, 0) * PX) : Math.round(size / 12)},${r3(num(cap.shadow, 1) * (EXPORT ? PX : 1))},${align},${Math.round(W * 0.08)},${Math.round(W * 0.08)},${marginV},1`,
    '',
    '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...events,
  ].join('\n');
  fs.writeFileSync(path.join(cwd, outName('ass')), ass);
  return events.length;
}

function norm(w) {
  return String(w).toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
}
