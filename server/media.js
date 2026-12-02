// Server-side media prep that runs before the editing agent:
// word-level transcripts (ffmpeg's whisper filter) and silence maps for the reference and every clip.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { config } from './config.js';

function run(args, cwd) {
  return new Promise((resolve) => {
    execFile('ffmpeg', args, { cwd, maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      resolve({ ok: !err, stderr: String(stderr || ''), error: err });
    });
  });
}

export function probe(file) {
  return new Promise((resolve) => {
    execFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', file], (err, out) => {
      if (err) return resolve({ duration: 0, hasAudio: false });
      try {
        const j = JSON.parse(out);
        resolve({ duration: Number(j.format?.duration) || 0, hasAudio: (j.streams || []).some((s) => s.codec_type === 'audio') });
      } catch {
        resolve({ duration: 0, hasAudio: false });
      }
    });
  });
}

/** Silence ranges [[start, end], ...] in seconds. */
async function detectSilences(input, cwd) {
  const { stderr } = await run(['-hide_banner', '-nostats', '-i', input, '-vn', '-af', 'silencedetect=noise=-35dB:d=0.6', '-f', 'null', '-'], cwd);
  const out = [];
  let start = null;
  for (const line of stderr.split('\n')) {
    const s = /silence_start:\s*([\d.]+)/.exec(line);
    const e = /silence_end:\s*([\d.]+)/.exec(line);
    if (s) start = Number(s[1]);
    if (e && start !== null) {
      out.push([round(start), round(Number(e[1]))]);
      start = null;
    }
  }
  return out;
}

const round = (n) => Math.round(n * 100) / 100;

/** Word list [{ s, e, w }] in seconds, or null when no speech model is available. */
// Does this ffmpeg have the built-in whisper filter? (Gyan "full" builds do; most Linux builds don't.)
let ffmpegHasWhisper = null;
async function hasWhisperFilter() {
  if (ffmpegHasWhisper === null) {
    const out = await new Promise((resolve) => execFile('ffmpeg', ['-hide_banner', '-filters'], { windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (_e, so) => resolve(String(so || ''))));
    ffmpegHasWhisper = /\swhisper\s/.test(out);
  }
  return ffmpegHasWhisper;
}

async function transcribe(input, cwd, outBase) {
  if (!config.whisperModel) return null;
  if (!(await hasWhisperFilter())) return config.whisperCli ? transcribeWithCli(input, cwd, outBase) : null;
  const rel = path.relative(cwd, config.whisperModel).replace(/\\/g, '/'); // relative path: no drive-letter colon to escape
  const dest = `${outBase}.raw.jsonl`;
  const filter = `aresample=16000,whisper=model=${rel}:language=${config.whisperLanguage}:queue=20:use_gpu=false:destination=${dest}:format=json:max_len=1`;
  const res = await run(['-hide_banner', '-v', 'error', '-i', input, '-vn', '-af', filter, '-f', 'null', '-'], cwd);
  const file = path.join(cwd, dest);
  if (!res.ok || !fs.existsSync(file)) return null;
  const words = [];
  let language = null;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const j = JSON.parse(line);
      const w = String(j.text || '').trim();
      if (!w) continue;
      language = language || j.language;
      words.push({ s: round(j.start / 1000), e: round(j.end / 1000), w });
    } catch {
      /* skip partial lines */
    }
  }
  fs.rmSync(file, { force: true });
  return { words, language };
}

/** Same output using whisper.cpp's whisper-cli (used on Linux servers whose ffmpeg lacks the filter). */
async function transcribeWithCli(input, cwd, outBase) {
  const wav = path.join(cwd, `${outBase}.16k.wav`);
  const res = await run(['-hide_banner', '-v', 'error', '-y', '-i', input, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav], cwd);
  if (!res.ok) return null;
  const outNoExt = path.join(cwd, `${outBase}.cli`);
  const ok = await new Promise((resolve) => {
    execFile(config.whisperCli, ['-m', config.whisperModel, '-f', wav, '-l', config.whisperLanguage, '-ml', '1', '-sow', '-oj', '-of', outNoExt, '-np', '-t', String(Math.max(1, Math.min(8, os.cpus().length)))],
      { cwd, windowsHide: true, maxBuffer: 64 * 1024 * 1024, timeout: 20 * 60 * 1000 }, (err) => resolve(!err));
  });
  fs.rmSync(wav, { force: true });
  const file = `${outNoExt}.json`;
  if (!ok || !fs.existsSync(file)) return null;
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    const words = (j.transcription || [])
      .map((t) => ({ s: round((t.offsets?.from ?? 0) / 1000), e: round((t.offsets?.to ?? 0) / 1000), w: String(t.text || '').trim() }))
      .filter((x) => x.w && !/^\[.*\]$/.test(x.w));
    return { words, language: j.result?.language || null };
  } catch {
    return null;
  } finally {
    fs.rmSync(file, { force: true });
  }
}

/** Readable lines like "[12.30-15.80] text", split where speech pauses. */
function toLines(words) {
  const lines = [];
  let cur = null;
  for (const wd of words) {
    if (!cur || wd.s - cur.e > 0.6 || cur.text.length > 90) {
      if (cur) lines.push(cur);
      cur = { s: wd.s, e: wd.e, text: wd.w };
    } else {
      cur.e = wd.e;
      cur.text += ` ${wd.w}`;
    }
  }
  if (cur) lines.push(cur);
  return lines.map((l) => `[${l.s.toFixed(2)}-${l.e.toFixed(2)}] ${l.text}`).join('\n');
}

/**
 * Writes transcript/<name>.json (+ .txt) for the reference and each clip, and transcript/index.json.
 * Never throws: missing transcripts just mean the agent works from audio levels instead.
 */
export async function prepareMedia(dir, job, log) {
  const outDir = path.join(dir, 'transcript');
  fs.mkdirSync(outDir, { recursive: true });
  const items = [{ role: 'reference', path: job.files.reference.path }, ...job.files.footage.map((f) => ({ role: 'footage', path: f.path }))];
  const index = { model: config.whisperModel ? path.basename(config.whisperModel) : null, items: [] };

  for (const item of items) {
    const name = item.role === 'reference' ? 'reference' : path.basename(item.path).replace(/\.[^.]+$/, '');
    const base = `transcript/${name}`;
    const info = await probe(path.join(dir, item.path));
    const entry = { role: item.role, file: item.path, duration: round(info.duration), hasAudio: info.hasAudio, words: null, text: null, silences: [] };
    if (info.hasAudio) {
      log(`Transcribing ${item.path}…`);
      const t = await transcribe(item.path, dir, base).catch(() => null);
      if (t) {
        fs.writeFileSync(path.join(dir, `${base}.json`), JSON.stringify({ file: item.path, language: t.language, duration: entry.duration, words: t.words }));
        fs.writeFileSync(path.join(dir, `${base}.txt`), toLines(t.words));
        Object.assign(entry, { words: `${base}.json`, text: `${base}.txt`, language: t.language, wordCount: t.words.length });
      }
      entry.silences = await detectSilences(item.path, dir).catch(() => []);
    }
    index.items.push(entry);
    log(`  ${item.path}: ${entry.duration}s, ${entry.wordCount ?? 0} words, ${entry.silences.length} pauses`);
  }
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(index, null, 2));
  return index;
}
