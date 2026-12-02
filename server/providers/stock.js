// Keyed stock sites. Each is enabled ONLY when its key exists in .env; otherwise skipped silently.
import { getJson } from '../safefetch.js';
import { STOCK_LICENCES } from './licence.js';

const key = (k) => process.env[k] || '';

const base = (id, provider, extra) => ({ license: STOCK_LICENCES[id].label, license_code: 'stock-free', license_url: STOCK_LICENCES[id].url, provider, ...extra });

export const pexels = {
  id: 'pexels',
  name: 'Pexels',
  enabled: () => Boolean(key('PEXELS_API_KEY')),
  async search(query, type) {
    const headers = { Authorization: key('PEXELS_API_KEY') };
    const q = encodeURIComponent(query);
    if (type === 'image') {
      const j = await getJson(`https://api.pexels.com/v1/search?query=${q}&per_page=6`, { headers });
      return (j.photos || []).map((p) => base('pexels', 'Pexels', {
        id: `pexels:${p.id}`, type, title: p.alt || query, thumbnail_url: p.src.medium, download_url: p.src.large2x || p.src.large,
        creator: p.photographer, source_url: p.url,
      }));
    }
    const j = await getJson(`https://api.pexels.com/videos/search?query=${q}&per_page=6`, { headers });
    return (j.videos || []).map((v) => {
      const f = (v.video_files || []).filter((x) => x.file_type === 'video/mp4' && (x.height || 0) <= 1920).sort((a, b) => (b.height || 0) - (a.height || 0))[0];
      return f && base('pexels', 'Pexels', { id: `pexels:${v.id}`, type, title: query, thumbnail_url: v.image, download_url: f.link, creator: v.user?.name || 'Pexels creator', source_url: v.url });
    }).filter(Boolean);
  },
};

export const pixabay = {
  id: 'pixabay',
  name: 'Pixabay',
  enabled: () => Boolean(key('PIXABAY_API_KEY')),
  async search(query, type) {
    const k = encodeURIComponent(key('PIXABAY_API_KEY'));
    const q = encodeURIComponent(query);
    if (type === 'image') {
      const j = await getJson(`https://pixabay.com/api/?key=${k}&q=${q}&image_type=photo&safesearch=true&per_page=6`);
      return (j.hits || []).map((h) => base('pixabay', 'Pixabay', { id: `pixabay:${h.id}`, type, title: h.tags || query, thumbnail_url: h.webformatURL, download_url: h.largeImageURL, creator: h.user, source_url: h.pageURL }));
    }
    const j = await getJson(`https://pixabay.com/api/videos/?key=${k}&q=${q}&safesearch=true&per_page=6`);
    return (j.hits || []).map((h) => {
      const v = h.videos?.medium?.url ? h.videos.medium : h.videos?.small;
      return v?.url && base('pixabay', 'Pixabay', { id: `pixabay:${h.id}`, type, title: h.tags || query, thumbnail_url: v.thumbnail || `https://i.vimeocdn.com/video/${h.picture_id}_640x360.jpg`, download_url: v.url, creator: h.user, source_url: h.pageURL });
    }).filter(Boolean);
  },
};

export const unsplash = {
  id: 'unsplash',
  name: 'Unsplash',
  enabled: () => Boolean(key('UNSPLASH_ACCESS_KEY')),
  async search(query, type) {
    if (type !== 'image') return [];
    const j = await getJson(`https://api.unsplash.com/search/photos?query=${encodeURIComponent(query)}&per_page=6&content_filter=high`, {
      headers: { Authorization: `Client-ID ${key('UNSPLASH_ACCESS_KEY')}`, 'Accept-Version': 'v1' },
    });
    return (j.results || []).map((p) => base('unsplash', 'Unsplash', {
      id: `unsplash:${p.id}`, type, title: p.alt_description || query, thumbnail_url: p.urls.small, download_url: p.urls.regular,
      creator: p.user?.name || 'Unsplash photographer', source_url: p.links.html, download_location: p.links.download_location,
    }));
  },
};
