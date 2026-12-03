// Graphics Engine: turns a plan.json "graphic" source into an animated ffmpeg lavfi graph.
// Pure function, no files, no network: koorpu-build feeds the result to ffmpeg as a `-f lavfi -i <graph>` input.
//
// Templates (source.template):
//   title        big headline lines that rise in, optional `kicker` above and `subtitle` below
//   stat         a number that counts up (`value`, optional `prefix`/`suffix`) with a `label`
//   list         a `title` plus up to 5 `items` that appear one by one, numbered
//   lower-third  transparent overlay: `text` (name) on a panel + `subtitle` (role), slides in from the left
// Colours come from source.background / accent / color, else the plan-wide theme (plan.graphics), else defaults.

export const TEMPLATES = ['title', 'stat', 'list', 'lower-third'];
const DEFAULT_THEME = { background: '#0B1220', accent: '#FFD400', color: '#FFFFFF' };

const hex = (v, d) => {
  const h = String(v || '').trim().replace(/^#|^0x/i, '');
  return /^[0-9a-f]{6}$/i.test(h) ? h.toUpperCase() : d.replace('#', '');
};
const r3 = (n) => Math.round(n * 1000) / 1000;
// Darken/lighten a hex colour by factor f (0.6 = 40% darker).
const shade = (h, f) => h.match(/../g).map((c) => Math.max(0, Math.min(255, Math.round(parseInt(c, 16) * f))).toString(16).padStart(2, '0')).join('').toUpperCase();
const luminance = (h) => {
  const [r, g, b] = h.match(/../g).map((c) => parseInt(c, 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** Text that is safe inside drawtext text='…' (no quotes/backslashes; ':' and '%' escaped). */
export function cleanText(s, max = 60) {
  return String(s ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/['\\`{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}
// ':' needs one backslash (option level); '%' needs two (option level, then drawtext's own %{} expansion).
const esc = (s) => s.replace(/:/g, '\\:').replace(/%/g, '\\\\%');

/** Splits text into at most `maxLines` lines of roughly `perLine` characters. */
export function wrap(text, perLine, maxLines) {
  const words = text.split(' ').filter(Boolean);
  const lines = [];
  for (const w of words) {
    const last = lines[lines.length - 1];
    if (last !== undefined && (last + ' ' + w).length <= perLine) lines[lines.length - 1] = `${last} ${w}`;
    else lines.push(w);
  }
  if (lines.length > maxLines) {
    const head = lines.slice(0, maxLines - 1);
    head.push(lines.slice(maxLines - 1).join(' '));
    return head;
  }
  return lines;
}

// Arial Bold caps average ~0.65 em per character; keep a margin.
const fitSize = (longest, width, max) => Math.round(Math.min(max, width / Math.max(1, longest * 0.7)));
// Ease-out progress (0→1) for an animation that starts at `start` seconds and lasts `len`.
const ease = (start, len) => `(1-pow(1-clip((t-${r3(start)})/${r3(len)},0,1),3))`;

/**
 * @param {object} src   the plan source ({ type: "graphic", template, ... })
 * @param {object} opt   { W, H, FPS, dur, font, theme }
 * @returns {{ graph: string, template: string }}  a lavfi graph whose output is [out0]
 */
export function buildGraphic(src = {}, { W = 1080, H = 1920, FPS = 30, dur = 2, font, theme = {} } = {}) {
  const template = TEMPLATES.includes(src.template) ? src.template : 'title';
  const bg = hex(src.background, hex(theme.background, DEFAULT_THEME.background));
  const accent = hex(src.accent, hex(theme.accent, DEFAULT_THEME.accent));
  let color = hex(src.color, hex(theme.color, DEFAULT_THEME.color));
  // Never white text on a very light background (or dark on dark).
  if (Math.abs(luminance(color) - luminance(bg)) < 0.35) color = luminance(bg) > 0.5 ? '111111' : 'FFFFFF';
  const onAccent = luminance(accent) > 0.5 ? '111111' : 'FFFFFF';
  const D = r3(dur + 0.5);
  const M = Math.min(W, H); // short side: sizes scale with it so 9:16, 1:1 and 16:9 all work
  const margin = Math.round(W * 0.08);
  const ff = `fontfile='${font}'`;
  const text = (t, size, col, x, y, alpha = '1') => `drawtext=${ff}:text='${esc(t)}':fontsize=${size}:fontcolor=0x${col}:x='${x}':y='${y}':alpha='${alpha}'`;

  // Background: slow diagonal gradient between the colour and a darker shade, plus a soft vignette.
  const background = (label) => `gradients=s=${W}x${H}:r=${FPS}:d=${D}:c0=0x${bg}:c1=0x${shade(bg, luminance(bg) > 0.5 ? 0.82 : 0.55)}:x0=0:y0=0:x1=${W}:y1=${H}:speed=0.008,vignette=PI/5,format=rgba[${label}]`;
  const bar = (label, w, h, col = accent) => `color=c=0x${col}:s=${w}x${h}:r=${FPS}:d=${D},format=rgba[${label}]`;
  const graph = [];

  if (template === 'title') {
    const kicker = cleanText(src.kicker, 30).toUpperCase();
    const main = cleanText(src.text || src.title || 'KEY POINT', 60);
    const sub = cleanText(src.subtitle, 50);
    const lines = wrap(src.case === 'normal' ? main : main.toUpperCase(), W > H ? 22 : 12, 3);
    const size = fitSize(Math.max(...lines.map((l) => l.length)), W - margin * 2, M * 0.14);
    const lh = Math.round(size * 1.12);
    const blockH = lines.length * lh;
    const top = Math.round(H / 2 - blockH / 2 - (sub ? size * 0.3 : 0));
    const barW = Math.round(M * 0.16);
    const barH = Math.max(6, Math.round(M * 0.014));
    const barY = top - Math.round(size * 0.55) - barH;
    graph.push(background('bg'), bar('bar', barW, barH));
    const draws = [];
    if (kicker) {
      const ks = Math.round(size * 0.32);
      draws.push(text(kicker, ks, accent, '(w-tw)/2', barY - ks - Math.round(ks * 0.7), ease(0.05, 0.3)));
    }
    lines.forEach((l, i) => {
      const st = 0.12 + i * 0.09;
      draws.push(text(l, size, color, '(w-tw)/2', `${top + i * lh}+${Math.round(size * 0.45)}*(1-${ease(st, 0.45)})`, ease(st, 0.3)));
    });
    if (sub) {
      const ss = Math.round(size * 0.36);
      draws.push(text(sub, ss, color, '(w-tw)/2', top + blockH + Math.round(ss * 0.9), `0.85*${ease(0.45, 0.35)}`));
    }
    // The accent bar slides in from the left edge to the centre.
    graph.push(`[bg][bar]overlay=x='-w+(${Math.round((W + barW) / 2)})*${ease(0, 0.5)}':y=${barY}:format=auto,${draws.join(',')}[out0]`);
  } else if (template === 'stat') {
    const raw = String(src.value ?? '').replace(/[, ]/g, '');
    const value = Number(raw);
    const prefix = cleanText(src.prefix, 4);
    const suffix = cleanText(src.suffix, 6);
    const label = cleanText(src.label || src.text, 50);
    const countable = Number.isFinite(value) && Number.isInteger(value) && Math.abs(value) < 1e9;
    const shown = countable ? String(value) : cleanText(src.value || '0', 10);
    const size = fitSize((prefix + shown + suffix).length, W - margin * 2, M * 0.3);
    const numY = Math.round(H * 0.44 - size / 2);
    // Count up over 0.9 s with an ease-out, then hold the exact value.
    const numberText = countable ? `${esc(prefix)}%{eif\\:${value}*${ease(0.1, 0.9)}\\:d}${esc(suffix)}` : esc(prefix + shown + suffix);
    const barW = Math.round(M * 0.22);
    const barH = Math.max(6, Math.round(M * 0.016));
    const barY = numY + Math.round(size * 1.08);
    graph.push(background('bg'), bar('bar', barW, barH));
    const draws = [`drawtext=${ff}:text='${numberText}':fontsize=${size}:fontcolor=0x${color}:x=(w-tw)/2:y='${numY}+${Math.round(size * 0.15)}*(1-${ease(0.05, 0.4)})':alpha='${ease(0.05, 0.25)}'`];
    if (label) {
      const lines = wrap(label.toUpperCase(), W > H ? 30 : 18, 2);
      const ls = fitSize(Math.max(...lines.map((l) => l.length)), W - margin * 2, M * 0.065);
      lines.forEach((l, i) => draws.push(text(l, ls, color, '(w-tw)/2', barY + barH + Math.round(ls * 0.8) + i * Math.round(ls * 1.2), `0.9*${ease(0.5 + i * 0.08, 0.35)}`)));
    }
    graph.push(`[bg][bar]overlay=x='(W-w)/2':y='${barY}':enable='gte(t,0.35)':format=auto,${draws.join(',')}[out0]`);
  } else if (template === 'list') {
    const title = cleanText(src.title || src.text, 40).toUpperCase();
    const items = (Array.isArray(src.items) ? src.items : []).map((x) => cleanText(x, 40)).filter(Boolean).slice(0, 5);
    if (!items.length) items.push('Point one', 'Point two', 'Point three');
    const longest = Math.max(...items.map((x) => x.length), 8);
    const is = fitSize(longest + 3, W - margin * 2, M * 0.075);
    const ts = fitSize(Math.max(title.length, 6), W - margin * 2, M * 0.1);
    const gap = Math.round(is * 2.1);
    const blockH = (title ? ts * 1.8 : 0) + items.length * gap;
    let y = Math.round(H / 2 - blockH / 2);
    graph.push(background('bg'));
    const draws = [];
    if (title) {
      draws.push(text(title, ts, accent, margin, `${y}+${Math.round(ts * 0.3)}*(1-${ease(0.05, 0.4)})`, ease(0.05, 0.3)));
      y += Math.round(ts * 1.8);
    }
    // Items appear one by one across the first ~60% of the graphic.
    const step = Math.min(0.45, Math.max(0.18, (dur * 0.6 - 0.3) / items.length));
    const box = Math.round(is * 1.45);
    items.forEach((it, i) => {
      const st = 0.3 + i * step;
      const by = y + i * gap;
      draws.push(`drawbox=x=${margin}:y=${by - Math.round((box - is) / 2)}:w=${box}:h=${box}:color=0x${accent}:t=fill:enable='gte(t,${r3(st)})'`);
      draws.push(text(String(i + 1), Math.round(is * 0.9), onAccent, `${margin}+(${box}-tw)/2`, by - Math.round((box - is) / 2) + Math.round((box - is * 0.9 * 0.72) / 2), `gte(t,${r3(st)})`));
      draws.push(text(it, is, color, `${margin + box + Math.round(is * 0.6)}+${Math.round(W * 0.06)}*(1-${ease(st, 0.35)})`, by, ease(st, 0.25)));
    });
    graph.push(`[bg]${draws.join(',')}[out0]`);
  } else {
    // lower-third: transparent frame, panel + accent strip slide in from the left.
    const name = cleanText(src.text || src.title || 'Name', 32);
    const role = cleanText(src.subtitle, 40);
    const ns = Math.round(M * 0.062);
    const rs = Math.round(ns * 0.62);
    const panelW = Math.min(W - margin, Math.round(Math.max(name.length * ns * 0.62, role.length * rs * 0.6) + ns * 1.4));
    const panelH = Math.round(ns * 1.5 + (role ? rs * 1.5 : 0));
    const py = Math.round(H * (W > H ? 0.72 : 0.68));
    const stripW = Math.max(8, Math.round(ns * 0.22));
    const slide = (st) => `-w+(${margin}+w)*${ease(st, 0.45)}`;
    graph.push(
      `color=c=black@0:s=${W}x${H}:r=${FPS}:d=${D},format=rgba[bg]`,
      `color=c=0x${bg}@0.88:s=${panelW}x${panelH}:r=${FPS}:d=${D},format=rgba[panel]`,
      bar('strip', stripW, panelH),
      `[bg][panel]overlay=x='${slide(0.08)}':y=${py}:format=auto[p1]`,
      `[p1][strip]overlay=x='${slide(0)}-${stripW}':y=${py}:format=auto,`
        + `${text(name, ns, color, `${margin + Math.round(ns * 0.6)}-${Math.round(W * 0.05)}*(1-${ease(0.25, 0.35)})`, py + Math.round(ns * 0.35), ease(0.25, 0.25))}`
        + (role ? `,${text(role, rs, accent, `${margin + Math.round(ns * 0.6)}`, py + Math.round(ns * 1.45), `0.95*${ease(0.4, 0.3)}`)}` : '')
        + '[out0]',
    );
  }
  return { graph: graph.join(';'), template, transparent: template === 'lower-third' };
}
