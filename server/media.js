// Server-side media prep that runs before the editing agent:
// word-level transcripts and silence maps for the reference and every clip.
//
// Fast path: each clip's audio → 16 kHz mono WAV (in parallel) → faster-whisper (int8, VAD, several clips at once).
// Fallback: ffmpeg's whisper filter / whisper-cli on the same WAVs. Results are cached by file hash, so a retry
// never transcribes a clip twice.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { config, DATA_DIR, ROOT } from './config.js';

const CACHE_DIR = path.join(DATA_DIR, 'cache', 'transcripts');
const round = (n) => Math.round(n * 100) / 100;
const cancelled = () => Object.assign(new Error('Cancelled'), { cancelled: true });

function run(bin, args, { cwd, signal, timeout = 0 } = {}) {
  return new Promise((resolve) => {
    execFile(bin, args, { cwd, signal, timeout, maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || ''), error: err });
    });
  });
}
const ffmpeg = (args, opts) => run('ffmpeg', args, opts);

export function probe(file) {
  return new Promise((resolve) => {
    execFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', file], { windowsHide: true }, (err, out) => {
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

/** Runs async fn over items with at most `limit` at a time. */
async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }));
  return out;
}

function hashFile(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

/** Silence ranges [[start, end], ...] in seconds (run on the small WAV, so it is quick). */
async function detectSilences(input, cwd, signal) {
  const { stderr } = await ffmpeg(['-hide_banner', '-nostats', '-i', input, '-af', 'silencedetect=noise=-35dB:d=0.6', '-f', 'null', '-'], { cwd, signal });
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

// ---------- engine selection ----------
// Parallel clips: about half the CPU cores in total, 2 threads per clip.
const CORES = os.cpus().length;
export const PARALLEL = Math.max(1, Math.floor(CORES / 4));
const THREADS = Math.max(1, Math.floor(CORES / 2 / PARALLEL));

let engineCache = null;
/** Which speech engine is usable: { kind: 'faster-whisper' | 'ffmpeg' | 'cli' | null, model, tag }. */
export async function speechEngine() {
  if (engineCache) return engineCache;
  const fw = config.fasterWhisper;
  if (fw.python) {
    // GPU + large model if possible, else CPU + small. The model must already be on disk: nothing downloads during an edit.
    const p = await probeFaster(fw);
    if (p?.model) {
      const gpu = p.device === 'cuda';
      engineCache = {
        kind: 'faster-whisper', model: p.model, device: p.device, computeType: p.compute_type,
        workers: gpu ? fw.gpuWorkers : PARALLEL, threads: gpu ? 2 : THREADS,
        tag: `fw2-${path.basename(p.model)}-${p.device}`,
      };
      return engineCache;
    }
  }
  if (!config.whisperModel) return (engineCache = { kind: null, tag: 'none' });
  const filters = await run('ffmpeg', ['-hide_banner', '-filters']);
  const kind = /\swhisper\s/.test(filters.stdout) ? 'ffmpeg' : config.whisperCli ? 'cli' : null;
  return (engineCache = { kind, model: config.whisperModel, tag: `${kind}-${path.basename(config.whisperModel)}` });
}

/** Runs transcribe.py --probe style (JSON on stdin): which device and model this machine can use. */
function probeFaster(fw) {
  return new Promise((resolve) => {
    const child = spawn(fw.python, [path.join(ROOT, 'server', 'transcribe.py')], { windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8', HF_HUB_OFFLINE: '1' } });
    let out = '';
    const timer = setTimeout(() => child.kill(), 60000);
    child.stdout.on('data', (d) => (out += d));
    child.on('error', () => resolve(null));
    child.on('close', () => {
      clearTimeout(timer);
      try {
        resolve(JSON.parse(out.trim().split('\n').pop()));
      } catch {
        resolve(null);
      }
    });
    child.stdin.end(JSON.stringify({ probe: true, device: fw.device, gpu_model: fw.gpuModel, cpu_model: fw.cpuModel, cpu_compute: fw.cpuCompute }));
  });
}

// ---------- engines ----------
/** faster-whisper over many WAVs in one Python process. onEvent gets progress/done events. */
function transcribeFaster(items, engine, { signal, onEvent }) {
  return new Promise((resolve) => {
    const fw = config.fasterWhisper;
    const child = spawn(fw.python, [path.join(ROOT, 'server', 'transcribe.py')], { windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8', HF_HUB_OFFLINE: '1' } });
    const kill = () => child.kill();
    signal?.addEventListener('abort', kill, { once: true });
    let buf = '';
    let fatal = null;
    child.stdout.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        try {
          const ev = JSON.parse(line);
          if (ev.event === 'fatal') fatal = ev.message;
          onEvent(ev);
        } catch {
          /* ignore non-JSON output */
        }
      }
    });
    let stderr = '';
    child.stderr.on('data', (d) => (stderr = (stderr + d).slice(-2000)));
    child.on('error', (err) => resolve({ ok: false, error: err.message }));
    child.on('close', (code) => {
      signal?.removeEventListener('abort', kill);
      resolve({ ok: code === 0, error: fatal || (code ? stderr.trim().split('\n').pop() : null) });
    });
    child.stdin.end(JSON.stringify({
      model: engine.model, device: engine.device, compute_type: engine.computeType, language: config.whisperLanguage,
      workers: Math.min(engine.workers, items.length), threads: engine.threads, items: items.map((x) => ({ id: x.id, wav: x.wav })),
    }));
  });
}

/** ffmpeg whisper filter on one WAV (older engine, kept as a fallback). */
async function transcribeFfmpeg(wav, cwd, signal) {
  const rel = path.relative(cwd, config.whisperModel).replace(/\\/g, '/'); // relative path: no drive-letter colon to escape
  const dest = `${path.relative(cwd, wav).replace(/\\/g, '/')}.jsonl`;
  const filter = `whisper=model=${rel}:language=${config.whisperLanguage}:queue=20:use_gpu=false:destination=${dest}:format=json:max_len=1`;
  const res = await ffmpeg(['-hide_banner', '-v', 'error', '-i', wav, '-af', filter, '-f', 'null', '-'], { cwd, signal });
  const file = path.join(cwd, dest);
  if (!res.ok || !fs.existsSync(file)) return null;
  const words = [];
  let language = null;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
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

/** whisper.cpp's whisper-cli on one WAV (Linux servers whose ffmpeg lacks the filter). */
async function transcribeCli(wav, cwd, signal) {
  const outNoExt = `${wav}.cli`;
  const res = await run(config.whisperCli, ['-m', config.whisperModel, '-f', wav, '-l', config.whisperLanguage, '-ml', '1', '-sow', '-oj', '-of', outNoExt, '-np', '-t', String(THREADS)],
    { cwd, signal, timeout: 20 * 60 * 1000 });
  const file = `${outNoExt}.json`;
  if (!res.ok || !fs.existsSync(file)) return null;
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

const fmtTime = (s) => (s >= 60 ? `${Math.floor(s / 60)}m ${String(Math.round(s % 60)).padStart(2, '0')}s` : `${Math.round(s)}s`);

/**
 * Writes transcript/<name>.json (+ .txt) for the reference and each clip, and transcript/index.json.
 * Never throws except when cancelled: missing transcripts just mean the agent works from audio levels instead.
 * opts.onProgress({ done, total, fraction, elapsed, eta }) · opts.signal (AbortSignal) cancels.
 */
export async function prepareMedia(dir, job, log, { onProgress = () => {}, signal, onTool = () => {} } = {}) {
  const outDir = path.join(dir, 'transcript');
  const wavDir = path.join(outDir, 'wav');
  fs.mkdirSync(wavDir, { recursive: true });
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const t0 = Date.now();
  const elapsed = () => (Date.now() - t0) / 1000;
  const engine = await speechEngine();
  const index = { model: engine.model ? path.basename(engine.model) : null, engine: engine.kind, items: [] };

  // Edits that use a Style Skill have no reference video.
  const items = [...(job.files.reference ? [{ role: 'reference', path: job.files.reference.path }] : []), ...job.files.footage.map((f) => ({ role: 'footage', path: f.path }))]
    .map((it, i) => ({
      ...it,
      id: String(i),
      name: it.role === 'reference' ? 'reference' : path.basename(it.path).replace(/\.[^.]+$/, ''),
    }));
  const total = items.length;
  // Progress = clips finished + the running clips' partial share, weighted by audio length so it moves smoothly.
  const state = { done: 0, partial: {}, durations: {} };
  const report = () => {
    const totalDur = items.reduce((n, it) => n + (state.durations[it.id] ?? 30), 0) || 1;
    const doneDur = items.reduce((n, it) => n + (it.finished ? state.durations[it.id] ?? 30 : (state.partial[it.id] || 0)), 0);
    const fraction = Math.min(1, doneDur / totalDur);
    const el = elapsed();
    // ETA only once there is something to extrapolate from.
    const eta = fraction > 0.03 && el > 5 ? Math.max(0, (el / fraction) * (1 - fraction)) : null;
    onProgress({ done: state.done, total, fraction, elapsed: Math.round(el), eta: eta === null ? null : Math.round(eta) });
  };
  const finish = (it) => {
    if (it.finished) return;
    it.finished = true;
    state.done++;
    report();
  };
  const heartbeat = setInterval(() => {
    log(`  … transcribing: ${state.done} of ${total} clips done, ${fmtTime(elapsed())} elapsed`);
    report();
  }, 10000);

  try {
    log(`Transcribing ${total} clip${total === 1 ? '' : 's'} (${engine.kind || 'no speech model'}${engine.kind === 'faster-whisper' ? `, ${engine.model} on ${engine.device === 'cuda' ? 'GPU' : 'CPU'}, ${engine.workers} at a time` : ''})…`);
    report();

    // 1. Probe + hash every file and look in the cache (quick, in parallel).
    await pool(items, 4, async (it) => {
      if (signal?.aborted) throw cancelled();
      const abs = path.join(dir, it.path);
      const t0 = Date.now();
      const info = await probe(abs);
      onTool({ tool: 'ffprobe', input: it.path, output: `Observed: ${round(info.duration)} s, ${info.hasAudio ? 'has audio' : 'no audio'}`, ms: Date.now() - t0, status: 'ok' });
      it.entry = { role: it.role, file: it.path, duration: round(info.duration), hasAudio: info.hasAudio, words: null, text: null, silences: [] };
      state.durations[it.id] = info.hasAudio ? Math.max(1, info.duration) : 0.5;
      it.cacheFile = path.join(CACHE_DIR, `${await hashFile(abs)}-${engine.tag}-${config.whisperLanguage}.json`);
      if (!info.hasAudio) return finish(it);
      try {
        it.cached = JSON.parse(fs.readFileSync(it.cacheFile, 'utf8'));
        finish(it);
      } catch {
        /* not cached */
      }
    });
    const cachedCount = items.filter((it) => it.cached).length;
    for (const it of items.filter((x) => x.cached)) onTool({ tool: 'Whisper speech-to-text', input: it.path, output: `Observed: from cache, ${it.cached.words?.length ? `${it.cached.words.length} words` : 'no speech found'}${it.cached.words?.length && it.cached.quality != null ? `, confidence ${Math.round(it.cached.quality * 100)}%` : ''}`, ms: 0, status: 'ok' });
    if (cachedCount) log(`  ${cachedCount} clip${cachedCount === 1 ? '' : 's'} already transcribed (cache)`);

    // 2. Audio → 16 kHz mono WAV for the rest, plus the pause map from the WAV.
    const todo = items.filter((it) => it.entry.hasAudio && !it.cached);
    await pool(todo, Math.max(2, PARALLEL), async (it) => {
      if (signal?.aborted) throw cancelled();
      it.wav = path.join(wavDir, `${it.name}.wav`);
      // Failed tool calls are retried with backoff (1 s, 3 s), at most 2 retries; each attempt is in the trace.
      let res = { ok: false };
      for (let attempt = 1; attempt <= 3; attempt++) {
        const t0 = Date.now();
        res = await ffmpeg(['-hide_banner', '-v', 'error', '-y', '-i', path.join(dir, it.path), '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', it.wav], { signal });
        if (signal?.aborted) throw cancelled();
        const retry = !res.ok && attempt < 3;
        onTool({ tool: 'ffmpeg (audio → 16 kHz WAV)', input: `${it.path}${attempt > 1 ? ` · retry ${attempt - 1}` : ''}`, output: `Observed: ${res.ok ? 'WAV ready' : `failed${retry ? `, retrying in ${attempt === 1 ? 1 : 3}s` : ''}`}`, ms: Date.now() - t0, status: res.ok ? 'ok' : retry ? 'retry' : 'error', attempt });
        if (res.ok) break;
        if (retry) await new Promise((r) => setTimeout(r, attempt === 1 ? 1000 : 3000));
      }
      if (!res.ok) {
        it.wav = null;
        return;
      }
      const t1 = Date.now();
      it.silences = await detectSilences(it.wav, dir, signal).catch(() => []);
      onTool({ tool: 'ffmpeg silencedetect (pauses)', input: it.path, output: `Observed: ${it.silences.length} pauses`, ms: Date.now() - t1, status: 'ok' });
    });
    if (signal?.aborted) throw cancelled();

    // 3. Speech-to-text.
    const ready = todo.filter((it) => it.wav);
    const store = (it, t) => {
      it.result = { language: t?.language || null, words: t?.words || null, silences: it.silences || [], ...(t?.fallback ? { fallback: t.fallback, spokenLanguage: t.spokenLanguage || null } : {}), ...(t?.quality != null ? { quality: t.quality } : {}) };
      if (t) fs.writeFileSync(it.cacheFile, JSON.stringify(it.result));
      const words = t?.words?.length ?? 0;
      onTool({ tool: 'Whisper speech-to-text', input: it.path, output: `Observed: ${t ? words === 0 ? 'no speech found' : `${words} words${t.language ? `, language ${t.language}` : ''}${t.quality != null ? `, confidence ${Math.round(t.quality * 100)}%` : ''}${t.fallback ? ', English-mode retry used' : ''}` : 'no transcript'}`, ms: t?.seconds ? Math.round(t.seconds * 1000) : null, status: t ? 'ok' : 'error' });
      log(`  ✓ ${it.path}: ${it.entry.duration}s, ${words} words${t?.seconds ? ` in ${fmtTime(t.seconds)}` : ''} (${state.done + 1}/${total})`);
      finish(it);
    };
    if (ready.length && engine.kind === 'faster-whisper') {
      const byId = Object.fromEntries(ready.map((it) => [it.id, it]));
      const res = await transcribeFaster(ready, engine, {
        signal,
        onEvent: (ev) => {
          const it = byId[ev.id];
          if (ev.event === 'ready') log(`  speech model ready (${ev.model}, ${ev.device} ${ev.compute_type}, ${ev.workers} in parallel)`);
          else if (ev.event === 'warning') log(`  ! ${ev.message}`);
          else if (ev.event === 'progress' && it) {
            state.partial[it.id] = Math.min(state.durations[it.id], ev.at);
            report();
          } else if (ev.event === 'done' && it) store(it, ev);
          else if (ev.event === 'error' && it) {
            log(`  ! ${it.path}: ${ev.message}`);
            store(it, null);
          }
        },
      });
      if (signal?.aborted) throw cancelled();
      if (!res.ok) log(`  ! speech engine stopped: ${res.error || 'unknown error'}`);
      ready.filter((it) => !it.finished).forEach((it) => store(it, null));
    } else if (ready.length && engine.kind) {
      const fn = engine.kind === 'cli' ? transcribeCli : transcribeFfmpeg;
      await pool(ready, PARALLEL, async (it) => {
        if (signal?.aborted) throw cancelled();
        const s = Date.now();
        const t = await fn(it.wav, dir, signal).catch(() => null);
        if (signal?.aborted) throw cancelled();
        store(it, t && { ...t, seconds: (Date.now() - s) / 1000 });
      });
    } else {
      ready.forEach((it) => store(it, null));
    }
    todo.filter((it) => !it.wav).forEach((it) => store(it, null));

    // 4. Write the job's transcript files.
    for (const it of items) {
      const r = it.cached || it.result;
      const base = `transcript/${it.name}`;
      if (r?.words) {
        fs.writeFileSync(path.join(dir, `${base}.json`), JSON.stringify({ file: it.path, language: r.language, ...(r.fallback ? { spokenLanguage: r.spokenLanguage, note: 'The speech is not English: this text is English-mode output (close to a translation). Captions may be rewritten in the spoken language in Latin script.' } : {}), duration: it.entry.duration, words: r.words }));
        fs.writeFileSync(path.join(dir, `${base}.txt`), toLines(r.words));
        Object.assign(it.entry, { words: `${base}.json`, text: `${base}.txt`, language: r.language, wordCount: r.words.length, ...(r.fallback ? { spokenLanguage: r.spokenLanguage, englishFallback: true } : {}), ...(r.quality != null ? { quality: r.quality } : {}) });
      }
      it.entry.silences = r?.silences || [];
      index.items.push(it.entry);
    }
    fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(index, null, 2));
    log(`Transcription finished in ${fmtTime(elapsed())} (${total} clips, ${cachedCount} from cache)`);
    index.seconds = Math.round(elapsed() * 10) / 10;
    return index;
  } finally {
    clearInterval(heartbeat);
    fs.rmSync(wavDir, { recursive: true, force: true });
  }
}

/**
 * Speech-to-text for one short audio file (a WhatsApp voice note): converts it to 16 kHz mono WAV, then uses the same
 * local whisper engine as the edits (whisper-cli on Linux, else ffmpeg's whisper filter). Returns plain text.
 */
export async function transcribeAudioFile(file) {
  if (!config.whisperModel) throw new Error('Speech-to-text is not set up on this server.');
  const cwd = path.dirname(file);
  const wav = `${file}.wav`;
  const conv = await ffmpeg(['-hide_banner', '-v', 'error', '-y', '-i', file, '-t', '120', '-ar', '16000', '-ac', '1', wav], { cwd, timeout: 60000 });
  if (!conv.ok) throw new Error('Could not read the voice note.');
  try {
    const r = config.whisperCli ? await transcribeCli(wav, cwd) : await transcribeFfmpeg(wav, cwd);
    return (r?.words || []).map((w) => w.w).join(' ').replace(/\s+([,.!?])/g, '$1').trim();
  } finally {
    fs.rmSync(wav, { force: true });
  }
}
