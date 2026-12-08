// My Music: each user's private music library, generated background music, and the track chosen for an edit.
//
// Library:  DATA_DIR/music/<hash of user id>/tracks.json + <trackId>.<mp3|wav|m4a>. Files are served only to their owner.
// Upload:   mp3 / wav / m4a, at most 20 MB, the user must confirm they have the rights; the plan sets how many tracks
//           (src/config/plans.js → music.maxTracks; the routes check music.upload and music.tracks:N, 402 otherwise).
// Analysis: duration, a waveform (peaks) for the preview, and tempo + first beat for beat alignment (ffmpeg → PCM → onsets).
// Edits:    the chosen music is copied into the job folder as music/<file> with music/selection.json; koorpu-build mixes it
//           (trim or loop, fades, ducking under speech, beat alignment). Free plans get generated music only.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import Busboy from 'busboy';
import { config, DATA_DIR } from './config.js';
import { jobDir } from './jobs.js';

export const MUSIC_DIR = path.join(DATA_DIR, 'music');
export const MAX_TRACK_BYTES = 20 * 1024 * 1024;
export const MUSIC_EXT = ['.mp3', '.wav', '.m4a'];
const MAX_TRACK_SECONDS = 20 * 60;
const MIN_TRACK_SECONDS = 3;
const ANALYSE_SECONDS = 600; // waveform and tempo come from the first 10 minutes
const PEAKS = 120;
const SR = 11025;
const HOP = 256;

/** Generated background music: simple loops made on this PC with ffmpeg (no internet, no licence questions). */
export const GENERATED = {
  calm: { id: 'calm', label: 'Calm', bpm: 92, hint: 'Soft chords and a gentle pulse' },
  upbeat: { id: 'upbeat', label: 'Upbeat', bpm: 118, hint: 'Brighter chords, kick and hi-hat' },
};

export class MusicError extends Error {
  constructor(message, status = 400, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const ffmpeg = () => config.ffmpegPath || 'ffmpeg';
const ffprobe = () => config.ffprobePath || 'ffprobe';
const userKey = (userId) => crypto.createHash('sha256').update(String(userId)).digest('hex').slice(0, 24);
const userDir = (userId) => path.join(MUSIC_DIR, userKey(userId));
const indexFile = (userId) => path.join(userDir(userId), 'tracks.json');
/** Deletes the user's whole music library (account deletion). */
export const removeUserMusic = (userId) => fs.rmSync(userDir(userId), { recursive: true, force: true });
const validId = (id) => /^[a-f0-9]{16}$/.test(String(id));

function readIndex(userId) {
  try {
    const list = JSON.parse(fs.readFileSync(indexFile(userId), 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
function writeIndex(userId, list) {
  fs.mkdirSync(userDir(userId), { recursive: true });
  const tmp = `${indexFile(userId)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list, null, 1));
  fs.renameSync(tmp, indexFile(userId));
}

/** What the browser sees about a track (no file paths). */
export const publicTrack = (t) => ({
  id: t.id, name: t.name, ext: t.ext, size: t.size, duration: t.duration, bpm: t.bpm, peaks: t.peaks, createdAt: t.createdAt,
});

export const listTracks = (userId) => readIndex(userId);
export const countTracks = (userId) => readIndex(userId).length;
export function getTrack(userId, id) {
  if (!validId(id)) return null;
  return readIndex(userId).find((t) => t.id === id) || null;
}
export function trackFile(userId, id) {
  const t = getTrack(userId, id);
  if (!t) return null;
  const file = path.join(userDir(userId), `${t.id}${t.ext}`);
  return fs.existsSync(file) ? { file, track: t } : null;
}

export function cleanName(raw, fallback = 'My track') {
  const s = String(raw ?? '').replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return s || fallback;
}

export function renameTrack(userId, id, name) {
  const list = readIndex(userId);
  const t = validId(id) && list.find((x) => x.id === id);
  if (!t) throw new MusicError('Track not found.', 404);
  t.name = cleanName(name, t.name);
  writeIndex(userId, list);
  return t;
}

export function deleteTrack(userId, id) {
  const list = readIndex(userId);
  const t = validId(id) && list.find((x) => x.id === id);
  if (!t) throw new MusicError('Track not found.', 404);
  fs.rmSync(path.join(userDir(userId), `${t.id}${t.ext}`), { force: true });
  writeIndex(userId, list.filter((x) => x.id !== id));
}

// ---------- analysis ----------
function probeAudio(file) {
  const r = spawnSync(ffprobe(), ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_name:format=duration', '-of', 'json', file], { encoding: 'utf8', windowsHide: true });
  try {
    const j = JSON.parse(r.stdout);
    return { hasAudio: Boolean(j.streams?.length), duration: Number(j.format?.duration) || 0 };
  } catch {
    return { hasAudio: false, duration: 0 };
  }
}

/** Mono 16-bit PCM at 11 025 Hz (first 10 minutes) as an Int16Array. */
function decodePcm(file) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg(), ['-v', 'error', '-i', file, '-t', String(ANALYSE_SECONDS), '-vn', '-ac', '1', '-ar', String(SR), '-f', 's16le', 'pipe:1'], { windowsHide: true });
    const chunks = [];
    child.stdout.on('data', (d) => chunks.push(d));
    child.stderr.resume();
    child.on('error', reject);
    child.on('close', (code) => {
      const buf = Buffer.concat(chunks);
      if (code !== 0 && !buf.length) return reject(new Error('could not decode the audio'));
      resolve(new Int16Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 2)));
    });
  });
}

/** Waveform for the preview: PEAKS values from 0 to 1. */
export function computePeaks(pcm, n = PEAKS) {
  if (!pcm.length) return new Array(n).fill(0);
  const size = Math.max(1, Math.floor(pcm.length / n));
  const raw = [];
  for (let i = 0; i < n; i++) {
    let max = 0;
    for (let j = i * size, end = Math.min(pcm.length, (i + 1) * size); j < end; j += 4) max = Math.max(max, Math.abs(pcm[j]));
    raw.push(max);
  }
  const top = Math.max(1, ...raw);
  return raw.map((v) => Math.round((v / top) * 100) / 100);
}

/**
 * Tempo and first beat from onset strength (energy rises) by autocorrelation, 70–180 BPM, gently preferring ~115 BPM
 * so half/double tempo mistakes are less likely. Returns { bpm, firstBeat, confidence } or { bpm: null } when unclear.
 */
export function detectBeats(pcm, sr = SR) {
  const fps = sr / HOP;
  const frames = Math.floor((pcm.length - 512) / HOP);
  if (frames < fps * 6) return { bpm: null, firstBeat: 0, confidence: 0 };
  const energy = new Float64Array(frames);
  for (let f = 0; f < frames; f++) {
    let s = 0;
    for (let j = f * HOP, end = j + 512; j < end; j++) s += pcm[j] * pcm[j];
    energy[f] = Math.log1p(s / 512);
  }
  const onset = new Float64Array(frames);
  for (let f = 1; f < frames; f++) onset[f] = Math.max(0, energy[f] - energy[f - 1]);
  const mean = onset.reduce((a, b) => a + b, 0) / frames;
  for (let f = 0; f < frames; f++) onset[f] = Math.max(0, onset[f] - mean);
  const use = Math.min(frames, Math.round(fps * 120));
  const minLag = Math.floor((fps * 60) / 180);
  const maxLag = Math.ceil((fps * 60) / 70);
  let zero = 0;
  for (let f = 0; f < use; f++) zero += onset[f] * onset[f];
  if (!(zero > 0)) return { bpm: null, firstBeat: 0, confidence: 0 };
  const ac = new Float64Array(maxLag + 2);
  for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
    let s = 0;
    for (let f = lag; f < use; f++) s += onset[f] * onset[f - lag];
    ac[lag] = s / (use - lag);
  }
  let best = -1;
  let bestScore = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = (60 * fps) / lag;
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 115) / 0.9) ** 2);
    const score = ac[lag] * prior;
    if (score > bestScore) {
      bestScore = score;
      best = lag;
    }
  }
  // Parabolic refinement for a tempo between whole frames.
  const a = ac[best - 1];
  const b = ac[best];
  const c = ac[best + 1];
  const shift = a - 2 * b + c ? (0.5 * (a - c)) / (a - 2 * b + c) : 0;
  const lag = best + Math.max(-0.5, Math.min(0.5, shift));
  const confidence = b / (zero / use);
  // Phase: the offset whose beat grid collects the most onset strength.
  let bestPhase = 0;
  let phaseScore = -1;
  for (let p = 0; p < Math.ceil(lag); p++) {
    let s = 0;
    for (let x = p; x < use; x += lag) s += onset[Math.round(x)] || 0;
    if (s > phaseScore) {
      phaseScore = s;
      bestPhase = p;
    }
  }
  if (confidence < 0.08) return { bpm: null, firstBeat: 0, confidence: Math.round(confidence * 100) / 100 };
  return { bpm: Math.round(((60 * fps) / lag) * 10) / 10, firstBeat: Math.round(((bestPhase * HOP + 256) / sr) * 1000) / 1000, confidence: Math.round(confidence * 100) / 100 };
}

export async function analyseFile(file) {
  const info = probeAudio(file);
  if (!info.hasAudio) throw new MusicError('This file has no audio we can read. Try an mp3, wav or m4a song.', 415);
  if (info.duration < MIN_TRACK_SECONDS) throw new MusicError('This track is too short (at least 3 seconds).');
  if (info.duration > MAX_TRACK_SECONDS) throw new MusicError('This track is longer than 20 minutes.');
  const pcm = await decodePcm(file).catch(() => {
    throw new MusicError('We could not read this audio file. Try exporting it again as mp3.', 415);
  });
  const beats = detectBeats(pcm);
  return { duration: Math.round(info.duration * 100) / 100, peaks: computePeaks(pcm), bpm: beats.bpm, firstBeat: beats.firstBeat, beatConfidence: beats.confidence };
}

// ---------- upload ----------
/**
 * Receives one track (field "track") plus the rights checkbox (field "rights" = "true") into the user's library.
 * The plan check (music.upload / music.tracks:N) happens in the route before this runs.
 */
export function receiveTrack(req, userId) {
  return new Promise((resolve, reject) => {
    let bb;
    try {
      bb = Busboy({ headers: req.headers, limits: { files: 1, fileSize: MAX_TRACK_BYTES, fields: 5, fieldSize: 200 } });
    } catch {
      return reject(new MusicError('Expected a file upload.'));
    }
    const dir = userDir(userId);
    fs.mkdirSync(dir, { recursive: true });
    const id = crypto.randomBytes(8).toString('hex');
    const fields = {};
    let got = null;
    let failed = null;
    let writing = null;
    const fail = (err) => {
      if (failed) return;
      failed = err;
      req.unpipe(bb);
      req.resume();
      Promise.resolve(writing).catch(() => {}).finally(() => got && fs.rm(got.tmp, { force: true }, () => {}));
      reject(err);
    };
    bb.on('field', (name, value) => {
      if (name === 'rights' || name === 'name') fields[name] = String(value).slice(0, 200);
    });
    bb.on('file', (field, stream, info) => {
      if (failed) return stream.resume();
      const ext = path.extname(info.filename || '').toLowerCase();
      if (field !== 'track') {
        stream.resume();
        return fail(new MusicError('Unknown upload field.'));
      }
      if (!MUSIC_EXT.includes(ext)) {
        stream.resume();
        return fail(new MusicError('Please choose an mp3, wav or m4a file.', 415));
      }
      got = { ext, original: info.filename, tmp: path.join(dir, `${id}.uploading${ext}`), size: 0 };
      const out = fs.createWriteStream(got.tmp);
      stream.on('data', (d) => (got.size += d.length));
      stream.on('limit', () => fail(new MusicError('This file is larger than 20 MB.', 413, 'too_large')));
      stream.pipe(out);
      writing = new Promise((res, rej) => {
        out.on('close', res);
        out.on('error', rej);
      });
    });
    bb.on('filesLimit', () => fail(new MusicError('Upload one track at a time.')));
    bb.on('error', (err) => fail(new MusicError(`Upload failed: ${err.message}`)));
    req.on('aborted', () => fail(new MusicError('Upload was cancelled.')));
    bb.on('close', async () => {
      if (failed) return;
      try {
        await writing;
        if (!got) throw new MusicError('No file was received.');
        if (!got.size) throw new MusicError('This file is empty.');
        if (fields.rights !== 'true') throw new MusicError('Please confirm you own this music or have the rights to use it.', 400, 'rights_required');
        const a = await analyseFile(got.tmp);
        const file = path.join(dir, `${id}${got.ext}`);
        fs.renameSync(got.tmp, file);
        const track = {
          id, name: cleanName(fields.name || got.original), ext: got.ext, size: got.size, ...a,
          createdAt: Date.now(), rightsConfirmedAt: Date.now(),
        };
        writeIndex(userId, [...readIndex(userId), track]);
        resolve(track);
      } catch (err) {
        fs.rm(got?.tmp || '', { force: true }, () => {});
        reject(err instanceof MusicError ? err : new MusicError(`Could not save the track: ${err.message}`, 500));
      }
    });
    req.pipe(bb);
  });
}

// ---------- generated music ----------
/**
 * Writes an 8-bar loop (WAV) for a mood: chords I–V–vi–IV with a soft bass and kick (upbeat adds hi-hats).
 * The loop is exactly 32 beats, so it repeats seamlessly and its beats are known for alignment.
 */
export function generateMusic(outFile, moodId) {
  const mood = GENERATED[moodId] || GENERATED.calm;
  const B = 60 / mood.bpm;
  const bar = 4 * B;
  const seconds = Math.round(32 * B * 1000) / 1000;
  const up = mood.id === 'upbeat';
  const root = `if(eq(mod(floor(t/${bar}),4),0),130.81,if(eq(mod(floor(t/${bar}),4),1),98,if(eq(mod(floor(t/${bar}),4),2),110,87.31)))`;
  const p = `mod(t,${B})`;
  const q = `mod(t,${bar})`;
  // Short fades at chord changes avoid clicks; the pad breathes once per bar.
  const env = `min(1,${q}*25)*min(1,(${bar}-${q})*25)`;
  const pad = `${up ? 0.07 : 0.09}*(sin(2*PI*ld(0)*t)+0.5*sin(2*PI*1.5*ld(0)*t)+0.3*sin(2*PI*2*ld(0)*t)+0.25*sin(2*PI*1.26*ld(0)*t))*(0.75+0.25*sin(2*PI*t/${bar}))*${env}`;
  const bass = `0.16*sin(2*PI*ld(0)/2*t)*exp(-2.5*${p})*${env}`;
  const kickWhen = up ? '1' : `lt(mod(floor(t/${B}),2),1)`;
  const kick = `${up ? 0.5 : 0.32}*${kickWhen}*sin(2*PI*(45+90*exp(-25*${p}))*${p})*exp(-7*${p})`;
  const hat = up ? `+0.05*(random(5)*2-1)*exp(-45*mod(t+${B / 2},${B}))` : '';
  const expr = `st(0,${root});${pad}+${bass}+${kick}${hat}`;
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const r = spawnSync(ffmpeg(), ['-y', '-v', 'error', '-f', 'lavfi', '-i', `aevalsrc='${expr}':s=44100:d=${seconds}`,
    '-af', `lowpass=f=${up ? 9000 : 5000},aformat=channel_layouts=stereo,volume=0.9`, '-c:a', 'pcm_s16le', outFile], { encoding: 'utf8', windowsHide: true });
  if (r.status !== 0 || !fs.existsSync(outFile)) throw new MusicError(`Could not make the background music: ${String(r.stderr).trim().slice(0, 200)}`, 500);
  return { mood: mood.id, name: `Generated · ${mood.label}`, bpm: mood.bpm, firstBeat: 0, duration: seconds, loop: true };
}

/** Generated moods with a waveform for the previews (worked out once, then kept in memory). */
let generatedCache = null;
export async function generatedList() {
  if (!generatedCache) {
    generatedCache = Promise.all(Object.values(GENERATED).map(async (g) => {
      const a = await analyseFile(generatedPreview(g.id)).catch(() => ({ peaks: [], duration: 0 }));
      return { ...g, peaks: a.peaks, duration: a.duration };
    })).catch((err) => {
      generatedCache = null;
      throw err;
    });
  }
  return generatedCache;
}

/** A cached preview of a generated mood (shared by everyone; it contains nothing personal). */
export function generatedPreview(moodId) {
  if (!GENERATED[moodId]) return null;
  const file = path.join(MUSIC_DIR, '_generated', `${moodId}-v1.wav`);
  if (!fs.existsSync(file)) generateMusic(file, moodId);
  return file;
}

// ---------- the music chosen for an edit ----------
/**
 * Validates the Studio's music choice: { source: 'none' | 'generated' | 'track', mood, trackId }.
 * Returns { source, mood?, trackId?, features[] } (features to check against the plan), or throws MusicError.
 */
export function parseMusicChoice(raw) {
  if (raw == null || raw === '' || raw === 'none') return { source: 'none', features: [] };
  const source = String(raw.source || 'none');
  if (source === 'none') return { source, features: [] };
  if (source === 'generated') {
    const mood = String(raw.mood || 'calm');
    if (!GENERATED[mood]) throw new MusicError('Choose Calm or Upbeat for generated music.');
    return { source, mood, features: [] };
  }
  if (source === 'track') {
    if (!validId(raw.trackId)) throw new MusicError('Choose one of your tracks.');
    return { source, trackId: String(raw.trackId), features: ['music.upload'] };
  }
  throw new MusicError('Unknown music choice.');
}

/**
 * Puts the chosen music into the job folder (music/<file> + music/selection.json) for koorpu-build.
 * Returns the summary kept on the job ({ source, name, bpm, duration }) or null for no music.
 */
export function attachMusic(jobId, userId, choice) {
  const dir = path.join(jobDir(jobId), 'music');
  fs.rmSync(dir, { recursive: true, force: true });
  if (!choice || choice.source === 'none') return null;
  let sel;
  if (choice.source === 'generated') {
    sel = { kind: 'generated', file: 'music/generated.wav', ...generateMusic(path.join(dir, 'generated.wav'), choice.mood) };
  } else {
    const found = trackFile(userId, choice.trackId);
    if (!found) throw new MusicError('That track is no longer in My Music.', 404);
    const { track } = found;
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(found.file, path.join(dir, `track${track.ext}`));
    sel = { kind: 'track', file: `music/track${track.ext}`, name: track.name, bpm: track.bpm, firstBeat: track.firstBeat || 0, duration: track.duration, loop: false };
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'selection.json'), JSON.stringify(sel, null, 2));
  return { source: choice.source, name: sel.name, bpm: sel.bpm || null, duration: sel.duration, ...(sel.mood ? { mood: sel.mood } : {}) };
}

/** The Sound Designer's brief for the prompts ({{MUSIC}}): what was chosen and how to tune it. */
export function musicPromptText(jobId) {
  let sel = null;
  try {
    sel = JSON.parse(fs.readFileSync(path.join(jobDir(jobId), 'music', 'selection.json'), 'utf8'));
  } catch {
    /* none */
  }
  if (!sel) {
    return 'No background music was chosen for this edit. Keep `"audio": { "music": "none" }` and keep speech clean. Never reuse the reference\'s audio.';
  }
  const len = `${Math.floor(sel.duration / 60)}:${String(Math.round(sel.duration % 60)).padStart(2, '0')}`;
  const what = sel.kind === 'generated'
    ? `generated background music ("${sel.name}", a ${len} seamless loop at ${sel.bpm} BPM)`
    : `their own track "${sel.name}" (${len}${sel.bpm ? `, about ${sel.bpm} BPM` : ', tempo unknown'})`;
  return [
    `The user chose ${what}: \`${sel.file}\`. You are also the Sound Designer: \`koorpu-build\` mixes it automatically`,
    '(trimmed or looped to the edit length, faded, ducked under speech, and shifted so beats land on your cuts).',
    'Tune it in `plan.json` → `"audio": { "lufs": -14, "music": { "volume": 0.18, "start": 0, "fadeIn": 1, "fadeOut": 2, "duck": true, "alignBeats": true } }`:',
    '- `volume` 0.05–0.4 (music must never fight the voice; ~0.12–0.2 under talking), `start` = seconds into the track to begin',
    '  (skip a slow intro or pick the section whose energy matches the reference), `fadeIn`/`fadeOut` in seconds,',
    '  `duck: false` only if the reference keeps music loud under speech, `alignBeats: false` to keep `start` exactly.',
    '- `koorpu-build` prints how many cuts landed on a beat. Do not remove the music unless the user asks (then `"music": { "off": true }`).',
  ].join('\n');
}
