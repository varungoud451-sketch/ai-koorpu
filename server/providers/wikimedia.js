// Wikimedia Commons via the MediaWiki API (no key). Wikimedia requires a descriptive User-Agent with contact info.
import { getJson } from '../safefetch.js';
import { normaliseLicence, stripHtml } from './licence.js';
import { userAgent } from './ua.js';

export const name = 'Wikimedia Commons';
export const id = 'wikimedia';
export const enabled = () => true;

export async function search(query, type) {
  const filetype = type === 'video' ? 'filetype:video' : 'filetype:bitmap';
  const params = new URLSearchParams({
    action: 'query', format: 'json', generator: 'search', gsrnamespace: '6', gsrlimit: '15',
    gsrsearch: `${query} ${filetype}`, prop: 'imageinfo', iiprop: 'url|mime|size|extmetadata', iiurlwidth: '480',
    iiextmetadatafilter: 'LicenseShortName|License|LicenseUrl|Artist|ObjectName|Restrictions',
  });
  const j = await getJson(`https://commons.wikimedia.org/w/api.php?${params}`, { headers: { 'User-Agent': userAgent() } });
  const pages = Object.values(j.query?.pages || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
  const out = [];
  for (const p of pages) {
    const ii = p.imageinfo?.[0];
    if (!ii) continue;
    const mime = ii.mime || '';
    if (type === 'video' ? !/^video\//.test(mime) : !/^image\/(jpeg|png|webp)$/.test(mime)) continue;
    // Don't offer videos we would refuse to download (50 MB cap). Images use a resized rendition, so size is fine.
    if (type === 'video' && Number(ii.size) > 50 * 1024 * 1024) continue;
    const md = ii.extmetadata || {};
    const lic = normaliseLicence(md.LicenseShortName?.value || md.License?.value, md.LicenseUrl?.value);
    if (!lic) continue;
    out.push({
      id: `wikimedia:${p.pageid}`,
      type,
      title: stripHtml(md.ObjectName?.value) || p.title.replace(/^File:/, '').replace(/\.[^.]+$/, ''),
      thumbnail_url: ii.thumburl || ii.url,
      // Images: a ~1920px rendition keeps downloads small; videos: the original file.
      download_url: type === 'image' && ii.width > 1920 ? ii.thumburl?.replace(/\/\d+px-/, '/1920px-') || ii.url : ii.url,
      creator: stripHtml(md.Artist?.value) || 'Wikimedia Commons contributor',
      license: lic.label,
      license_code: lic.code,
      license_url: lic.url,
      source_url: ii.descriptionurl,
      provider: name,
      size: ii.size,
    });
  }
  return out;
}
