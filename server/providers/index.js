// Pluggable asset providers. Each exports { id, name, enabled(), search(query, type) } and returns normalised
// results: { id, type, title, thumbnail_url, download_url, creator, license, license_url, source_url, provider }.
import * as wikimedia from './wikimedia.js';
import * as openverse from './openverse.js';
import * as nasa from './nasa.js';
import * as archive from './archive.js';
import { pexels, pixabay, unsplash } from './stock.js';
import { normaliseLicence, STOCK_LICENCES } from './licence.js';

// Priority order: keyless open-licence sources first, keyed stock sites last.
export const PROVIDERS = [wikimedia, openverse, nasa, archive, pexels, pixabay, unsplash];

export const enabledProviders = () => PROVIDERS.filter((p) => p.enabled());
export const providerNames = () => enabledProviders().map((p) => p.name);

const ALLOWED = new Set(['pd', 'cc0', 'cc-by', 'cc-by-sa', 'stock-free']);

/** Final licence gate applied to every result, whatever the provider claims. */
export function licenceOk(r) {
  if (!r || !r.download_url || !r.thumbnail_url) return false;
  if (r.license_code === 'stock-free') return Object.values(STOCK_LICENCES).some((l) => l.label === r.license);
  if (!ALLOWED.has(r.license_code)) return false;
  return Boolean(normaliseLicence(r.license, r.license_url));
}

/**
 * Search all enabled providers for one request, in priority order, and return the top `limit` candidates.
 * `state.failed` (a Set) carries providers that failed or rate-limited, so the rest of the job skips them.
 */
export async function findCandidates(request, { limit = 3, state = { failed: new Set() }, log = () => {}, providers } = {}) {
  const out = [];
  const seen = new Set();
  for (const p of providers || enabledProviders()) {
    if (out.length >= limit) break;
    if (state.failed.has(p.id)) continue;
    try {
      const results = await p.search(request.query, request.type);
      for (const r of results) {
        if (out.length >= limit) break;
        if (seen.has(r.download_url) || !licenceOk(r)) continue;
        seen.add(r.download_url);
        out.push(r);
      }
    } catch (err) {
      state.failed.add(p.id);
      log(`  · ${p.name} skipped (${err.status === 429 ? 'rate-limited' : err.message})`);
    }
  }
  return out;
}
