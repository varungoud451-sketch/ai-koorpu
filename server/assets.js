// Optional internet assets. Only the SERVER fetches (never the editing agent), only from the official
// Pexels / Pixabay / Unsplash APIs, only from their domains, and every file is checked before it is kept.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

export const MAX_ASSETS = 20;
export const MAX_ASSET_BYTES = 50 * 1024 * 1024;

const ALLOWED_HOSTS = [
  'api.pexels.com', 'images.pexels.com', 'videos.pexels.com',
  'pixabay.com', 'cdn.pixabay.com',
  'api.unsplash.com', 'images.unsplash.com',
];
const LICENCES = {
  pexels: { name: 'Pexels License', url: 'https://www.pexels.com/license/' },
  pixabay: { name: 'Pixabay Content License', url: 'https://pixabay.com/service/license-summary/' },
  unsplash: { name: 'Unsplash License', url: 'https://unsplash.com/license' },
};
const SOURCE_NAMES = { pexels: 'Pexels', pixabay: 'Pixabay', unsplash: 'Unsplash' };

/** Sources with an API key configured, in search order for each type. */
export function availableSources(type) {
  const order = type === 'video' ? ['pexels', 'pixabay'] : ['pexels', 'unsplash', 'pixabay'];
  return order.filter((s) => config.assetKeys[s]);
}
export const configuredSources = () => ['pexels', 'pixabay', 'unsplash'].filter((s) => config.assetKeys[s]).map((s) => SOURCE_NAMES[s]);

export function isAllowedUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && ALLOWED_HOSTS.includes(u.hostname);
  } catch {
    return false;
  }
}

/** Identify a file by its first bytes. Returns { kind, ext } or null. */
export function sniff(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { kind: 'image', ext: '.jpg' };
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { kind: 'image', ext: '.png' };
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return { kind: 'image', ext: '.webp' };
  if (buf.length >= 12 && buf.toString('latin1', 4, 8) === 'ftyp') return { kind: 'video', ext: '.mp4' };
  if (buf.length >= 4 && buf.readUInt32BE(0) === 0x1a45dfa3) return { kind: 'video', ext: '.webm' };
  return null;
}

/** fetch() that refuses to leave the allowlist, including on redirects. */
async function safeFetch(url, init = {}, hops = 0) {
  if (!isAllowedUrl(url)) throw new Error(`blocked host: ${new URL(url).hostname}`);
  const res = await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(30000) });
  if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
    if (hops >= 3) throw new Error('too many redirects');
    return safeFetch(new URL(res.headers.get('location'), url).href, init, hops + 1);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

const getJson = async (url, headers = {}) => (await safeFetch(url, { headers })).json();

/** Download to disk with a size cap and content check. Returns the saved path or throws. */
export async function download(url, destNoExt, expectKind, headers = {}) {
  const res = await safeFetch(url, { headers });
  const declared = Number(res.headers.get('content-length') || 0);
  if (declared > MAX_ASSET_BYTES) throw new Error('file is larger than 50 MB');
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_ASSET_BYTES) {
      reader.cancel();
      throw new Error('file is larger than 50 MB');
    }
    chunks.push(value);
  }
  const buf = Buffer.concat(chunks);
  const type = sniff(buf);
  if (!type || type.kind !== expectKind) throw new Error('downloaded file is not the expected image/video type');
  const file = destNoExt + type.ext;
  fs.writeFileSync(file, buf); // saved as data only; nothing downloaded is ever executed
  return file;
}

// ---------- per-source search: returns { downloadUrl, pageUrl, creator, headers? } or null ----------

async function searchPexels(type, query, orientation) {
  const key = config.assetKeys.pexels;
  const headers = { Authorization: key };
  const q = encodeURIComponent(query);
  if (type === 'image') {
    const j = await getJson(`https://api.pexels.com/v1/search?query=${q}&per_page=5&orientation=${orientation}`, headers);
    const p = j.photos?.[0];
    return p && { downloadUrl: p.src.large2x || p.src.large, pageUrl: p.url, creator: p.photographer };
  }
  const j = await getJson(`https://api.pexels.com/videos/search?query=${q}&per_page=5&orientation=${orientation}`, headers);
  for (const v of j.videos || []) {
    const files = (v.video_files || []).filter((f) => f.file_type === 'video/mp4' && isAllowedUrl(f.link));
    const pick = files.filter((f) => (f.height || 0) <= 1920).sort((a, b) => (b.height || 0) - (a.height || 0))[0] || files[0];
    if (pick) return { downloadUrl: pick.link, pageUrl: v.url, creator: v.user?.name || 'Pexels creator' };
  }
  return null;
}

async function searchPixabay(type, query, orientation) {
  const key = encodeURIComponent(config.assetKeys.pixabay);
  const q = encodeURIComponent(query);
  if (type === 'image') {
    const j = await getJson(`https://pixabay.com/api/?key=${key}&q=${q}&image_type=photo&safesearch=true&per_page=5&orientation=${orientation === 'portrait' ? 'vertical' : 'horizontal'}`);
    const h = j.hits?.[0];
    return h && { downloadUrl: h.largeImageURL, pageUrl: h.pageURL, creator: h.user };
  }
  const j = await getJson(`https://pixabay.com/api/videos/?key=${key}&q=${q}&safesearch=true&per_page=5`);
  const h = j.hits?.[0];
  const v = h && (h.videos?.medium?.url ? h.videos.medium : h.videos?.small);
  return v?.url && { downloadUrl: v.url, pageUrl: h.pageURL, creator: h.user };
}

async function searchUnsplash(type, query, orientation) {
  if (type !== 'image') return null;
  const headers = { Authorization: `Client-ID ${config.assetKeys.unsplash}`, 'Accept-Version': 'v1' };
  const j = await getJson(`https://api.unsplash.com/search/photos?query=${encodeURIComponent(query)}&per_page=5&orientation=${orientation}&content_filter=high`, headers);
  const p = j.results?.[0];
  if (!p) return null;
  // Unsplash API guidelines: register the download.
  safeFetch(p.links.download_location, { headers }).catch(() => {});
  return { downloadUrl: p.urls.regular, pageUrl: p.links.html, creator: p.user?.name || 'Unsplash photographer' };
}

const SEARCH = { pexels: searchPexels, pixabay: searchPixabay, unsplash: searchUnsplash };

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
 * Search and download approved requests into <dir>/assets and write assets/manifest.json.
 * Never throws; requests that can't be filled are simply left out.
 */
export async function fetchAssets(dir, requests, { orientation = 'portrait', log = () => {} } = {}) {
  const assetsDir = path.join(dir, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });
  const manifest = [];
  for (const req of requests.slice(0, MAX_ASSETS)) {
    const sources = availableSources(req.type);
    if (!sources.length) {
      log(`  · ${req.id}: no ${req.type} source configured`);
      continue;
    }
    for (const source of sources) {
      try {
        const hit = await SEARCH[source](req.type, req.query, orientation);
        if (!hit) continue;
        const file = await download(hit.downloadUrl, path.join(assetsDir, req.id), req.type, hit.headers);
        manifest.push({
          ...req,
          file: `assets/${path.basename(file)}`,
          source: SOURCE_NAMES[source],
          sourceUrl: hit.pageUrl,
          downloadUrl: hit.downloadUrl,
          creator: hit.creator,
          license: LICENCES[source].name,
          licenseUrl: LICENCES[source].url,
        });
        log(`  ✓ ${req.id}: "${req.query}" from ${SOURCE_NAMES[source]} by ${hit.creator}`);
        break;
      } catch (err) {
        log(`  · ${req.id}: ${SOURCE_NAMES[source]} failed (${err.message})`);
      }
    }
  }
  writeManifest(dir, manifest);
  return manifest;
}

export function writeManifest(dir, manifest) {
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'assets', 'manifest.json'), JSON.stringify(manifest, null, 2));
}
