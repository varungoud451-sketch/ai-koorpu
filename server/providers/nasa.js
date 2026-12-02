// NASA Image and Video Library (no key). NASA media is generally public domain (not copyrighted in the US).
import { getJson } from '../safefetch.js';
import { userAgent } from './ua.js';

export const name = 'NASA';
export const id = 'nasa';
export const enabled = () => true;

export async function search(query, type) {
  const params = new URLSearchParams({ q: query, media_type: type === 'video' ? 'video' : 'image', page_size: '12' });
  const j = await getJson(`https://images-api.nasa.gov/search?${params}`, { headers: { 'User-Agent': userAgent() } });
  const items = (j.collection?.items || []).slice(0, 6);
  const out = [];
  for (const it of items) {
    const d = it.data?.[0];
    const thumb = (it.links || []).find((l) => l.rel === 'preview')?.href;
    if (!d || !thumb) continue;
    // Pick a reasonably sized rendition from the asset list.
    let files = [];
    try {
      const a = await getJson(`https://images-api.nasa.gov/asset/${encodeURIComponent(d.nasa_id)}`, { headers: { 'User-Agent': userAgent() } });
      files = (a.collection?.items || []).map((x) => x.href.replace(/^http:/, 'https:'));
    } catch {
      continue;
    }
    const pick = type === 'video'
      ? files.find((f) => /~mobile\.mp4$/i.test(f)) || files.find((f) => /~small\.mp4$/i.test(f)) || files.find((f) => /~medium\.mp4$/i.test(f)) || files.find((f) => /\.mp4$/i.test(f))
      : files.find((f) => /~large\.jpg$/i.test(f)) || files.find((f) => /~medium\.jpg$/i.test(f)) || files.find((f) => /~orig\.(jpe?g|png)$/i.test(f));
    if (!pick) continue;
    out.push({
      id: `nasa:${d.nasa_id}`,
      type,
      title: d.title || query,
      thumbnail_url: thumb.replace(/^http:/, 'https:'),
      download_url: pick.replace(/ /g, '%20'),
      creator: d.photographer || d.secondary_creator || `NASA${d.center ? ` ${d.center}` : ''}`,
      license: 'Public domain (NASA)',
      license_code: 'pd',
      license_url: 'https://www.nasa.gov/nasa-brand-center/images-and-media/',
      source_url: `https://images.nasa.gov/details/${encodeURIComponent(d.nasa_id)}`,
      provider: name,
    });
    if (out.length >= 5) break;
  }
  return out;
}
