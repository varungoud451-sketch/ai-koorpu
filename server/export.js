// Exports: re-render a finished edit from its plan.json at the settings the user picks (resolution, frame rate, quality),
// or export its captions (SRT / VTT / text, or animated captions on a transparent background). What each plan may export
// lives in src/config/plans.js; the route checks it with blockedFeature before calling startExport.
// Identical exports are cached (same plan.json + settings → same file). Renders run one at a time; Creator goes first.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { config, ROOT } from './config.js';
import { jobDir } from './jobs.js';
import { entitlementsFor } from './plans.js';
import { RESOLUTIONS, FRAME_RATES, QUALITIES, EXPORT_FORMATS, exportSize, estimateSizeMB } from '../src/config/plans.js';

const BUILD = path.join(ROOT, 'server', 'tools', 'build.js');
const EXPORT_VERSION = 2; // bump when the renderer changes, so old cached exports are not reused
const KEEP_PER_JOB = 8; // finished exports kept per edit (oldest removed first)

export class ExportError extends Error {
  constructor(message, status = 400, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// ---------- settings ----------
/**
 * Checks an export request. Returns { settings, features } where `features` lists what the plan must include.
 * body: { format: video|srt|vtt|txt|captions_only, resolution: 720p|1080p|2k|4k, fps: 30|60, quality: low|medium|high, captions: bool }
 */
export function validateExport(body = {}) {
  const format = String(body.format || 'video');
  if (!EXPORT_FORMATS[format]) throw new ExportError('Choose an export format.');
  const settings = { format };
  const features = [`export.format:${format}`];
  if (format === 'video' || format === 'captions_only') {
    const resolution = String(body.resolution || '720p').toLowerCase();
    const fps = Number(body.fps || 30);
    if (!RESOLUTIONS[resolution]) throw new ExportError('Choose a resolution: 720p, 1080p, 2K or 4K.');
    if (!FRAME_RATES.includes(fps)) throw new ExportError('Choose 30 or 60 frames per second.');
    Object.assign(settings, { resolution, fps });
    features.push(`export.resolution:${resolution}`, `export.fps:${fps}`);
  }
  if (format === 'video') {
    const quality = String(body.quality || 'medium').toLowerCase();
    if (!QUALITIES[quality]) throw new ExportError('Choose a quality: Low, Medium or High.');
    settings.quality = quality;
    settings.captions = body.captions !== false;
    features.push(`export.quality:${quality}`);
  }
  return { settings, features };
}

// ---------- what the edit allows ----------
function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Facts the export dialog needs about one finished edit. */
export function exportInfo(job, user) {
  const dir = jobDir(job.id);
  const plan = readJson(path.join(dir, 'plan.json'));
  const timeline = readJson(path.join(dir, 'timeline.json'));
  const footageThere = (job.files?.footage || []).every((f) => fs.existsSync(path.join(dir, f.path)));
  let reason = null;
  if (job.status !== 'done') reason = 'Exports open when the edit is finished.';
  else if (!plan || !Array.isArray(plan.segments)) reason = 'This edit has no saved plan, so it can only be downloaded as made.';
  else if (!footageThere) reason = 'The original clips of this edit were deleted, so it can only be downloaded as made.';
  const ent = entitlementsFor(user);
  return {
    available: !reason,
    reason,
    version: job.version || 1,
    duration: Number(timeline?.total) || Number(job.outputSeconds) || 0,
    width: Number(plan?.width ?? plan?.style?.width) || 1080,
    height: Number(plan?.height ?? plan?.style?.height) || 1920,
    hasCaptions: plan ? plan.captions?.enabled !== false : false,
    watermark: watermarkFor(job, user),
    entitlements: ent,
  };
}

/** Free-plan exports carry the AI Koorpu mark, unless the edit itself was made with a paid credit (e.g. Feel It). */
export const watermarkFor = (job, user) => Boolean(entitlementsFor(user).export.watermark && job.watermark !== false);

// ---------- state ----------
const state = new Map(); // `${jobId}/${exportId}` → { status, progress, error, files, settings, startedAt }
const queue = []; // { key, priority, run }
let busy = false;

const outDir = (jobId) => path.join(jobDir(jobId), 'export');
const niceName = (s, ext) => {
  if (s.format === 'video') return `ai-koorpu-${s.resolution}-${s.fps}fps-${s.quality}.${ext}`;
  if (s.format === 'captions_only') return ext === 'webm' ? `ai-koorpu-captions-${s.resolution}.webm` : 'ai-koorpu-captions.srt';
  return s.format === 'txt' ? 'ai-koorpu-transcript.txt' : `ai-koorpu-captions.${ext}`;
};
const filesFor = (s, id) => {
  if (s.format === 'video') return [`${id}.mp4`];
  if (s.format === 'captions_only') return [`${id}.webm`, `${id}.srt`];
  return [`${id}.${EXPORT_FORMATS[s.format].ext}`];
};

function publicState(jobId, id, st) {
  return {
    id, status: st.status, progress: Math.round(st.progress || 0), error: st.error || null, settings: st.settings,
    files: st.status === 'done'
      ? filesFor(st.settings, id).map((f, i) => {
        const file = path.join(outDir(jobId), f);
        return { index: i, name: niceName(st.settings, f.split('.').pop()), size: fs.existsSync(file) ? fs.statSync(file).size : 0, url: `/api/jobs/${jobId}/exports/${id}/${i}` };
      })
      : [],
  };
}

/** The cache key: the same plan, music, settings and watermark always give the same export. */
function exportId(jobId, settings, watermark) {
  const plan = fs.readFileSync(path.join(jobDir(jobId), 'plan.json'));
  const selFile = path.join(jobDir(jobId), 'music', 'selection.json');
  const music = fs.existsSync(selFile) ? fs.readFileSync(selFile) : '';
  return crypto.createHash('sha256').update(plan).update(music).update(JSON.stringify({ settings, watermark, v: EXPORT_VERSION })).digest('hex').slice(0, 20);
}

export function getExport(jobId, id) {
  if (!/^[a-f0-9]{20}$/.test(String(id))) return null;
  const st = state.get(`${jobId}/${id}`);
  return st ? publicState(jobId, id, st) : null;
}

/** Absolute path and download name of one finished export file, or null. */
export function exportFile(jobId, id, index) {
  const st = state.get(`${jobId}/${id}`);
  if (!st || st.status !== 'done') return null;
  const f = filesFor(st.settings, id)[Number(index)];
  if (!f) return null;
  const file = path.join(outDir(jobId), f);
  return fs.existsSync(file) ? { file, name: niceName(st.settings, f.split('.').pop()) } : null;
}

// ---------- running ----------
function buildEnv() {
  return {
    ...process.env,
    KOORPU_FFMPEG: config.ffmpegPath || 'ffmpeg',
    KOORPU_FFPROBE: config.ffprobePath || 'ffprobe',
    KOORPU_FONT_FILE: String(config.fontFile).replace(/\\/g, '/'),
    KOORPU_FONTS_DIR: String(config.fontsDir).replace(/\\/g, '/'),
  };
}

function runBuild(jobId, id, settings, watermark) {
  const args = [BUILD, '--export', '--tag', id];
  if (settings.resolution) {
    const plan = readJson(path.join(jobDir(jobId), 'plan.json')) || {};
    const size = exportSize(settings.resolution, plan.width ?? plan.style?.width, plan.height ?? plan.style?.height);
    args.push('--width', String(size.width), '--height', String(size.height), '--fps', String(settings.fps));
  }
  if (settings.quality) args.push('--crf', String(QUALITIES[settings.quality].crf), '--preset', QUALITIES[settings.quality].preset);
  if (settings.format === 'captions_only') args.push('--captions-only');
  if (settings.format === 'video' && !settings.captions) args.push('--no-captions');
  if (watermark) args.push('--watermark');
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: jobDir(jobId), env: buildEnv(), windowsHide: true });
    let err = '';
    child.stderr.on('data', (d) => (err += d));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new ExportError(err.replace(/^koorpu-build:\s*/m, '').trim().split('\n').pop() || 'Preparing the export failed.', 500))));
  });
}

function runFfmpeg(jobId, id, onProgress) {
  const spec = readJson(path.join(outDir(jobId), `${id}.args.json`));
  if (!spec) throw new ExportError('Preparing the export failed.', 500);
  const total = Number(spec.total) || 1;
  return new Promise((resolve, reject) => {
    const child = spawn(config.ffmpegPath || 'ffmpeg', ['-nostats', '-progress', 'pipe:1', ...spec.args], { cwd: jobDir(jobId), windowsHide: true });
    let err = '';
    let buf = '';
    child.stdout.on('data', (d) => {
      buf += d;
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const l of lines) {
        const m = l.match(/^out_time_(?:us|ms)=(\d+)/);
        if (m) onProgress(Math.min(99, (Number(m[1]) / 1e6 / total) * 100));
      }
    });
    child.stderr.on('data', (d) => (err = (err + d).slice(-2000)));
    child.on('error', reject);
    const timer = setTimeout(() => child.kill('SIGKILL'), 30 * 60 * 1000);
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new ExportError(`Rendering the export failed${err ? `: ${err.trim().split('\n').pop().slice(0, 160)}` : '.'}`, 500));
    });
  });
}

const srtTime = (t, sep = ',') => {
  const ms = Math.max(0, Math.round(t * 1000));
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor((ms % 3600000) / 60000))}:${p(Math.floor((ms % 60000) / 1000))}${sep}${p(ms % 1000, 3)}`;
};
export function captionFile(cues, kind) {
  if (kind === 'vtt') return `WEBVTT\n\n${cues.map((c, i) => `${i + 1}\n${srtTime(c.start, '.')} --> ${srtTime(c.end, '.')}\n${c.text}\n`).join('\n')}`;
  if (kind === 'txt') {
    // Plain transcript: captions joined into sentences, a new paragraph after a pause of 1.5 s.
    let out = '';
    cues.forEach((c, i) => {
      out += (i && c.start - cues[i - 1].end > 1.5 ? '\n\n' : i ? ' ' : '') + c.text;
    });
    return `${out.trim()}\n`;
  }
  return cues.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join('\n');
}

function writeCaptionFiles(jobId, id, settings) {
  const data = readJson(path.join(outDir(jobId), `${id}.cues.json`));
  const cues = data?.cues || [];
  if (!cues.length) throw new ExportError('This edit has no spoken words to turn into captions.', 422, 'no_captions');
  if (settings.format === 'captions_only') fs.writeFileSync(path.join(outDir(jobId), `${id}.srt`), captionFile(cues, 'srt'));
  else fs.writeFileSync(path.join(outDir(jobId), `${id}.${EXPORT_FORMATS[settings.format].ext}`), captionFile(cues, settings.format));
}

function tidy(jobId, keepId) {
  // Remove the helper files of finished exports, and the oldest exports beyond KEEP_PER_JOB.
  const dir = outDir(jobId);
  if (!fs.existsSync(dir)) return;
  const all = fs.readdirSync(dir);
  for (const f of all) if (/\.(args\.json|cues\.json|filtergraph|ass)$/.test(f) && !f.startsWith(keepId)) fs.rmSync(path.join(dir, f), { force: true });
  const outputs = all.filter((f) => /\.(mp4|webm|srt|vtt|txt)$/.test(f)).map((f) => ({ f, id: f.split('.')[0], t: fs.statSync(path.join(dir, f)).mtimeMs }));
  const ids = [...new Set(outputs.sort((a, b) => b.t - a.t).map((o) => o.id))];
  for (const old of ids.slice(KEEP_PER_JOB)) {
    if (old === keepId) continue;
    for (const o of outputs.filter((x) => x.id === old)) fs.rmSync(path.join(dir, o.f), { force: true });
    state.delete(`${jobId}/${old}`);
  }
}

function pump() {
  if (busy || !queue.length) return;
  queue.sort((a, b) => b.priority - a.priority || a.at - b.at);
  const next = queue.shift();
  busy = true;
  next.run().finally(() => {
    busy = false;
    pump();
  });
}

/** Starts (or reuses) an export. The plan check must already have passed. Returns the export's public state. */
export function startExport(job, user, settings) {
  const info = exportInfo(job, user);
  if (!info.available) throw new ExportError(info.reason, 409, 'not_available');
  if (settings.format === 'captions_only' && !info.hasCaptions) {
    throw new ExportError('This edit has no captions to export.', 422, 'no_captions');
  }
  const watermark = settings.format === 'video' && info.watermark;
  const id = exportId(job.id, settings, watermark);
  const key = `${job.id}/${id}`;
  const existing = state.get(key);
  if (existing && existing.status !== 'error') return publicState(job.id, id, existing);
  // Already on disk (e.g. after a server restart): reuse it.
  if (filesFor(settings, id).every((f) => fs.existsSync(path.join(outDir(job.id), f)))) {
    const st = { status: 'done', progress: 100, settings: { ...settings, watermark }, startedAt: Date.now() };
    state.set(key, st);
    return publicState(job.id, id, st);
  }
  const active = [...state.entries()].filter(([k, s]) => k.startsWith(`${job.id}/`) && ['queued', 'running'].includes(s.status)).length;
  if (active >= 2) throw new ExportError('Two exports of this edit are already running. Please wait for one to finish.', 429);

  const st = { status: 'queued', progress: 0, settings: { ...settings, watermark }, startedAt: Date.now() };
  state.set(key, st);
  const run = async () => {
    st.status = 'running';
    try {
      fs.mkdirSync(outDir(job.id), { recursive: true });
      await runBuild(job.id, id, settings, watermark);
      st.progress = 3;
      if (settings.format === 'video' || settings.format === 'captions_only') {
        await runFfmpeg(job.id, id, (p) => {
          st.progress = Math.max(st.progress, p * (settings.format === 'captions_only' ? 0.97 : 1));
        });
      }
      if (settings.format !== 'video') writeCaptionFiles(job.id, id, settings);
      st.status = 'done';
      st.progress = 100;
      tidy(job.id, id);
    } catch (err) {
      st.status = 'error';
      st.error = err instanceof ExportError ? err.message : 'The export failed. Please try again.';
      for (const f of filesFor(settings, id)) fs.rmSync(path.join(outDir(job.id), f), { force: true });
      console.warn(`[export] ${job.id.slice(0, 8)} ${settings.format} failed: ${err.message}`);
    }
  };
  queue.push({ key, priority: entitlementsFor(user).priority ? 1 : 0, at: Date.now(), run });
  pump();
  return publicState(job.id, id, st);
}

/** Estimated MP4 size for the dialog's summary line (MB). */
export const estimate = (info, s) => estimateSizeMB({ ...s, seconds: info.duration });
