// Internet Archive (no key): advancedsearch + metadata APIs, only items whose licence URL is PD/CC0/CC BY/CC BY-SA.
import { getJson } from '../safefetch.js';
import { normaliseLicence, stripHtml } from './licence.js';
import { userAgent } from './ua.js';

export const name = 'Internet Archive';
export const id = 'archive';
export const enabled = () => true;

const MAX_FILE = 50 * 1024 * 1024;

export async function search(query, type) {
  const media = type === 'video' ? 'movies' : 'image';
  // (Slashes inside wildcards break the search backend, so match broadly here and filter NC/ND below.)
  const lic = '(licenseurl:*publicdomain* OR licenseurl:*creativecommons*)';
  const words = query.replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).join(' AND ');
  const q = `(${words}) AND mediatype:${media} AND ${lic}`;
  const params = new URLSearchParams({ q, rows: '25', output: 'json' });
  for (const f of ['identifier', 'title', 'creator', 'licenseurl']) params.append('fl[]', f);
  const j = await getJson(`https://archive.org/advancedsearch.php?${params}`, { headers: { 'User-Agent': userAgent() } });
  if (j.error) throw new Error(String(j.error).slice(0, 80));
  const out = [];
  const docs = (j.response?.docs || []).filter((d) => normaliseLicence('', d.licenseurl)).slice(0, 6);
  for (const d of docs) {
    const licence = normaliseLicence('', d.licenseurl);
    let meta;
    try {
      meta = await getJson(`https://archive.org/metadata/${encodeURIComponent(d.identifier)}`, { headers: { 'User-Agent': userAgent() } });
    } catch {
      continue;
    }
    const files = (meta.files || []).filter((f) => Number(f.size) > 0 && Number(f.size) <= MAX_FILE);
    const file = type === 'video'
      ? files.filter((f) => /\.mp4$/i.test(f.name)).sort((a, b) => Number(a.size) - Number(b.size))[0]
      : files.filter((f) => /\.(jpe?g|png)$/i.test(f.name) && !/thumb/i.test(f.name)).sort((a, b) => Number(b.size) - Number(a.size))[0];
    if (!file) continue;
    const creator = Array.isArray(d.creator) ? d.creator[0] : d.creator;
    out.push({
      id: `archive:${d.identifier}`,
      type,
      title: stripHtml(Array.isArray(d.title) ? d.title[0] : d.title) || d.identifier,
      thumbnail_url: `https://archive.org/services/img/${encodeURIComponent(d.identifier)}`,
      download_url: `https://archive.org/download/${encodeURIComponent(d.identifier)}/${file.name.split('/').map(encodeURIComponent).join('/')}`,
      creator: stripHtml(creator) || 'Internet Archive uploader',
      license: licence.label,
      license_code: licence.code,
      license_url: d.licenseurl,
      source_url: `https://archive.org/details/${encodeURIComponent(d.identifier)}`,
      provider: name,
      size: Number(file.size),
    });
    if (out.length >= 4) break;
  }
  return out;
}
