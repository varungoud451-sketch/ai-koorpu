// Openverse (anonymous). Images only (Openverse has no video). Commercial-use licences, then our own filter.
import { getJson } from '../safefetch.js';
import { normaliseLicence } from './licence.js';
import { userAgent } from './ua.js';

export const name = 'Openverse';
export const id = 'openverse';
export const enabled = () => true;

export async function search(query, type) {
  if (type !== 'image') return [];
  const params = new URLSearchParams({ q: query, license_type: 'commercial', license: 'cc0,pdm,by,by-sa', page_size: '15', mature: 'false' });
  const j = await getJson(`https://api.openverse.org/v1/images/?${params}`, { headers: { 'User-Agent': userAgent() } });
  const out = [];
  for (const r of j.results || []) {
    const lic = normaliseLicence(`${r.license} ${r.license_version || ''}`.replace(/^by/, 'cc-by').replace(/^pdm/, 'public domain'), r.license_url);
    if (!lic || !r.url) continue;
    out.push({
      id: `openverse:${r.id}`,
      type: 'image',
      title: r.title || query,
      thumbnail_url: r.thumbnail || r.url,
      download_url: r.url,
      creator: r.creator || 'Unknown creator',
      license: lic.label,
      license_code: lic.code,
      license_url: r.license_url || lic.url,
      source_url: r.foreign_landing_url || r.detail_url,
      provider: `${name}${r.source ? ` (${r.source})` : ''}`,
    });
  }
  return out;
}
