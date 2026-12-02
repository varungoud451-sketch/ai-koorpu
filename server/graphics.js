// Graphics fallback hook. When an asset request has no usable result, the edit gets a generated graphic instead.
// Today this returns a text card that koorpu-build renders; when the Graphics Engine exists, replace
// fallbackGraphic() with a call into it. Nothing else needs to change.

const PALETTE = ['#2347FF', '#0A1B5C', '#FF6A2B', '#0F766E', '#7C2D12'];

/** Returns a plan.json B-roll source for a request that could not be filled. */
export function fallbackGraphic(request, index = 0) {
  const words = String(request.query || request.purpose || '')
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .slice(0, 3);
  return {
    type: 'card',
    text: (words.join(' ') || 'KEY POINT').toUpperCase(),
    background: PALETTE[index % PALETTE.length],
  };
}
