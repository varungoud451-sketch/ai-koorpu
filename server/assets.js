// Internet assets, done entirely by the SERVER and only after the user approves:
//   1. searchRequests(): top 3 candidates per request from the providers, with locally cached thumbnails
//   2. downloadSelections(): download only what the user picked (or pasted), verify, re-encode, write manifest.json
// Downloaded bytes are only ever read by ffprobe/ffmpeg as data. Nothing downloaded is executed.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { config } from './config.js';
import { safeFetch } from './safefetch.js';
import { findCandidates, providerNames } from './providers/index.js';
import { userAgent } from './providers/ua.js';
import { fallbackGraphic } from './graphics.js';

export const MAX_ASSETS = 20;
export const MAX_ASSET_BYTES = 50 * 1024 * 1024;
const MAX_THUMB_BYTES = 4 * 1024 * 1024;
const MAX_VIDEO_SECONDS = 60;

export const configuredSources = providerNames;

// ---------- file checks ----------

/** Identify a file by its first bytes. Returns { kind, ext } or null. */
export function sniff(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { kind: 'image', ext: '.jpg' };
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { kind: 'image', ext: '.png' };
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return { kind: 'image', ext: '.webp' };
  if (buf.length >= 12 && buf.toString('latin1', 4, 8) === 'ftyp') return { kind: 'video', ext: '.mp4' };
  if (buf.length >= 4 && buf.readUInt32BE(0) === 0x1a45dfa3) return { kind: 'video', ext: '.webm' };
  if (buf.length >= 4 && buf.toString('latin1', 0, 4) === 'OggS') return { kind: 'video', ext: '.ogv' };
  return null;
}

function headBytes(file, n = 32) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(n);
    const read = fs.readSync(fd, buf, 0, n, 0);
    return buf.subarray(0, read);
  } finally {
    fs.closeSync(fd);
  }
}

function run(bin, args, timeout = 120000) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(String(stderr || err.message).trim().split('\n').pop().slice(0, 160)));
      else resolve(String(stdout));
    });
  });
}

/** ffprobe the file as local data only. Confirms the real media type. */
async function probeMedia(file, expectKind) {
  const out = await run(config.ffprobePath, ['-v', 'error', '-protocol_whitelist', 'file', '-show_entries',
    'format=format_name,duration:stream=codec_type,codec_name,width,height', '-of', 'json', file], 30000);
  const j = JSON.parse(out);
  const v = (j.streams || []).find((s) => s.codec_type === 'video');
  if (!v || !v.width || !v.height) throw new Error('no picture found in the file');
  const fmt = String(j.format?.format_name || '');
  const isImageCodec = /^(mjpeg|png|webp)$/.test(v.codec_name) && /(image2|jpeg_pipe|png_pipe|webp_pipe)/.test(fmt);
  if (expectKind === 'image' && !isImageCodec) throw new Error(`not an image (${v.codec_name}/${fmt})`);
  if (expectKind === 'video') {
    if (isImageCodec) throw new Error('this is a still image, not a video');
    if (!(Number(j.format?.duration) > 0)) throw new Error('video has no duration');
  }
  return { width: v.width, height: v.height, duration: Number(j.format?.duration) || 0 };
}

/** Re-encode to a safe, normalised file (strips metadata and any odd container features). */
async function reencode(src, destNoExt, kind, maxWidth = 1920) {
  const scale = `scale='min(${maxWidth},iw)':-2`;
  if (kind === 'image') {
    const out = `${destNoExt}.jpg`;
    await run(config.ffmpegPath, ['-y', '-v', 'error', '-protocol_whitelist', 'file', '-i', src, '-frames:v', '1', '-vf', `${scale},format=yuvj420p`, '-map_metadata', '-1', '-q:v', '3', out]);
    return out;
  }
  const out = `${destNoExt}.mp4`;
  await run(config.ffmpegPath, ['-y', '-v', 'error', '-protocol_whitelist', 'file', '-i', src, '-t', String(MAX_VIDEO_SECONDS), '-an', '-map', '0:v:0',
    '-vf', `${scale},fps=30,format=yuv420p`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-map_metadata', '-1', '-movflags', '+faststart', out], 300000);
  return out;
}

/**
 * Download a URL, verify it is really an image/video of the expected kind, and re-encode it.
 * Returns the final file path. Throws with a readable reason. Temporary files are always removed.
 */
export async function downloadVerified(url, destNoExt, expectKind, { maxBytes = MAX_ASSET_BYTES, maxWidth = 1920 } = {}) {
  const tmp = `${destNoExt}.download`;
  try {
    await safeFetch(url, { toFile: tmp, maxBytes, headers: { 'User-Agent': userAgent() } });
    const type = sniff(headBytes(tmp));
    if (!type) throw new Error('unrecognised file type (only JPEG, PNG, WebP, MP4, WebM, Ogg video)');
    if (type.kind !== expectKind && !(expectKind === 'video' && type.kind === 'video')) {
      throw new Error(`expected ${expectKind === 'image' ? 'an image' : 'a video'} but got ${type.kind === 'image' ? 'an image' : 'a video'}`);
    }
    await probeMedia(tmp, expectKind);
    return await reencode(tmp, destNoExt, expectKind, maxWidth);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

// ---------- requests ----------

/** Clean up the agent's asset_requests.json. Returns at most MAX_ASSETS valid requests. */
export function sanitizeRequests(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  return raw
    .filter((r) => r && (r.type === 'image' || r.type === 'video') && typeof r.query === 'string' && r.query.trim())
    .map((r, i) => ({
      id: String(r.id || `asset${i + 1}`).replace(/[^\w-]/g, '').slice(0, 40) || `asset${i + 1}`,
      type: r.type,
      query: r.query.trim().slice(0, 100),
      purpose: String(r.purpose || '').slice(0, 200),
      start_time: Math.max(0, Number(r.start_time) || 0),
      duration: Math.min(15, Math.max(0.5, Number(r.duration) || 2)),
    }))
    .filter((r) => !seen.has(r.id) && seen.add(r.id))
    .slice(0, MAX_ASSETS);
}

/**
 * Step 1: find up to 3 candidates per request and cache their thumbnails under assets/thumbs/.
 * Returns [{ request, candidates: [{ ...result, thumb }] }]. Never throws.
 */
export async function searchRequests(dir, requests, { log = () => {}, providers } = {}) {
  const thumbsDir = path.join(dir, 'assets', 'thumbs');
  fs.mkdirSync(thumbsDir, { recursive: true });
  const state = { failed: new Set() };
  const out = [];
  for (const request of requests) {
    let found = [];
    try {
      found = await findCandidates(request, { limit: 3, state, log, providers });
    } catch (err) {
      log(`  · search failed for "${request.query}": ${err.message}`);
    }
    const candidates = [];
    for (const [i, c] of found.entries()) {
      try {
        const thumb = await downloadVerified(c.thumbnail_url, path.join(thumbsDir, `${request.id}-${i}`), 'image', { maxBytes: MAX_THUMB_BYTES, maxWidth: 360 });
        candidates.push({ ...c, thumb: path.basename(thumb) });
      } catch (err) {
        log(`  · thumbnail skipped for ${c.provider}: ${err.message}`);
      }
    }
    log(`  ${request.id} "${request.query}" (${request.type}): ${candidates.length} option${candidates.length === 1 ? '' : 's'}${candidates.length ? ` from ${[...new Set(candidates.map((c) => c.provider))].join(', ')}` : ''}`);
    out.push({ request, candidates });
  }
  return out;
}

/**
 * Step 2: download what the user chose. selections: { [requestId]: { candidate: n } | { url } | 'skip' }.
 * Returns { manifest, fallbacks }. Requests without a usable file get a generated graphic. Never throws.
 */
export async function downloadSelections(dir, options, selections = {}, { log = () => {} } = {}) {
  const assetsDir = path.join(dir, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });
  const manifest = [];
  const fallbacks = [];
  for (const [i, { request, candidates }] of options.entries()) {
    const sel = selections[request.id];
    let pick = null;
    if (sel && typeof sel === 'object' && typeof sel.url === 'string' && sel.url.trim()) {
      pick = {
        download_url: sel.url.trim(),
        title: request.query,
        creator: 'Provided by you',
        license: 'Provided by you (you confirmed you may use it)',
        license_code: 'user',
        license_url: '',
        source_url: sel.url.trim(),
        provider: 'Your link',
      };
    } else if (sel && typeof sel === 'object' && Number.isInteger(sel.candidate)) {
      pick = candidates[sel.candidate] || null;
    }
    if (pick && manifest.length < MAX_ASSETS) {
      try {
        const file = await downloadVerified(pick.download_url, path.join(assetsDir, request.id), request.type);
        manifest.push({
          id: request.id, type: request.type, query: request.query, purpose: request.purpose,
          start_time: request.start_time, duration: request.duration,
          file: `assets/${path.basename(file)}`,
          title: pick.title, provider: pick.provider, creator: pick.creator,
          license: pick.license, license_code: pick.license_code, license_url: pick.license_url,
          source_url: pick.source_url, download_url: pick.download_url,
        });
        log(`  ✓ ${request.id}: ${pick.provider}, ${pick.license}`);
        // Unsplash API guidelines: register downloads (fire and forget).
        if (pick.download_location && process.env.UNSPLASH_ACCESS_KEY) {
          safeFetch(pick.download_location, { headers: { Authorization: `Client-ID ${process.env.UNSPLASH_ACCESS_KEY}` } }).catch(() => {});
        }
        continue;
      } catch (err) {
        log(`  · ${request.id}: download refused (${err.message}); using a generated graphic instead`);
      }
    }
    fallbacks.push({ id: request.id, start_time: request.start_time, duration: request.duration, source: fallbackGraphic(request, i) });
  }
  writeManifest(dir, manifest);
  writeCredits(dir, manifest);
  return { manifest, fallbacks };
}

export function writeManifest(dir, manifest) {
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'assets', 'manifest.json'), JSON.stringify(manifest, null, 2));
}

export function writeCredits(dir, manifest) {
  const lines = ['AI Koorpu: assets used in this edit', ''];
  if (!manifest.length) lines.push('No internet assets were used.');
  for (const m of manifest) {
    lines.push(`${m.type === 'video' ? 'Video' : 'Image'}: "${m.title || m.query}"`);
    lines.push(`  Creator: ${m.creator}`);
    lines.push(`  Source: ${m.provider}${m.source_url ? `, ${m.source_url}` : ''}`);
    lines.push(`  Licence: ${m.license}${m.license_url ? ` (${m.license_url})` : ''}`);
    lines.push('');
  }
  fs.writeFileSync(path.join(dir, 'credits.txt'), lines.join('\n'));
}
