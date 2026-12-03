// Graphics fallback hook. When an asset request has no usable result, the edit gets a generated graphic instead.
// The graphic is a plan.json "graphic" source that the Graphics Engine (server/tools/graphics-engine.js) animates
// inside koorpu-build. Colours come from the plan's theme (plan.graphics), so fallbacks match the edit's style.

const STOP = new Set(['the', 'and', 'for', 'with', 'about', 'from', 'this', 'that', 'shot', 'video', 'image', 'photo', 'footage', 'stock', 'clip', 'people', 'person']);

/** Returns a plan.json B-roll source for a request that could not be filled. */
export function fallbackGraphic(request, index = 0) {
  const raw = String(request.query || request.purpose || '');
  // A number in the request ("70% of adults") makes a counting stat; otherwise a headline title card.
  const m = raw.match(/(\d[\d,]*)(\s?(%|x|k|lakh|crore|years?|min|kg))?/i);
  const words = raw
    .replace(m ? m[0] : '', ' ')
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w.toLowerCase()))
    .slice(0, 4);
  if (m) {
    const value = Number(m[1].replace(/,/g, ''));
    if (Number.isFinite(value) && value < 1e9) {
      return { type: 'graphic', template: 'stat', value, suffix: (m[3] || '').replace(/^years?$/i, ' yrs'), label: words.join(' ') || 'KEY FACT' };
    }
  }
  return { type: 'graphic', template: 'title', text: (words.slice(0, 3).join(' ') || 'KEY POINT').toUpperCase(), seed: index };
}
