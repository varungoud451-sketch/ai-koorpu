// Licence filter: only public domain, CC0, CC BY and CC BY-SA are allowed. NC, ND and unknown are rejected.
// The keyed stock sites (Pexels/Pixabay/Unsplash) use their own free-to-use licences; they are accepted as
// "stock-free" only because those providers are enabled solely when the server owner adds their API keys.

const URLS = {
  pd: 'https://creativecommons.org/publicdomain/mark/1.0/',
  cc0: 'https://creativecommons.org/publicdomain/zero/1.0/',
};

/**
 * Normalise a licence name and/or URL. Returns { code, label, url } or null if not allowed.
 * code: 'pd' | 'cc0' | 'cc-by' | 'cc-by-sa'
 */
export function normaliseLicence(name = '', url = '') {
  const s = `${name} ${url}`.toLowerCase().replace(/_/g, '-');
  if (!s.trim()) return null;
  // Anything non-commercial or no-derivatives is out, whatever else it says.
  if (/\bnc\b|non-?commercial|-nc-|-nc\b|\/nc|\bnd\b|no-?deriv|-nd-|-nd\b|\/nd/.test(s)) return null;
  if (/gfdl|gpl|fair use|all rights reserved|copyright(ed)? *(protected)?$/.test(s) && !/cc|public domain|pdm|cc0/.test(s)) return null;

  const version = (/(\d\.\d)/.exec(s) || [])[1];
  if (/cc0|publicdomain\/zero|\bzero\b/.test(s)) return { code: 'cc0', label: 'CC0', url: url || URLS.cc0 };
  if (/public ?domain|\bpdm\b|publicdomain\/mark|^pd\b|\bpd-|\bpd\b|no known copyright|us government|nasa/.test(s)) {
    return { code: 'pd', label: 'Public domain', url: url || URLS.pd };
  }
  if (/by-sa|by sa|licenses\/by-sa/.test(s)) {
    return { code: 'cc-by-sa', label: `CC BY-SA${version ? ` ${version}` : ''}`, url: url || `https://creativecommons.org/licenses/by-sa/${version || '4.0'}/` };
  }
  if (/cc[- ]?by\b|cc[- ]by-\d|licenses\/by\/|\bby\b/.test(s)) {
    return { code: 'cc-by', label: `CC BY${version ? ` ${version}` : ''}`, url: url || `https://creativecommons.org/licenses/by/${version || '4.0'}/` };
  }
  return null;
}

export const STOCK_LICENCES = {
  pexels: { code: 'stock-free', label: 'Pexels License', url: 'https://www.pexels.com/license/' },
  pixabay: { code: 'stock-free', label: 'Pixabay Content License', url: 'https://pixabay.com/service/license-summary/' },
  unsplash: { code: 'stock-free', label: 'Unsplash License', url: 'https://unsplash.com/license' },
};

export const stripHtml = (s = '') => String(s).replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
