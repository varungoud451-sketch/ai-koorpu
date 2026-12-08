// AI Koorpu plans: prices and what each plan unlocks. The ONE place to change plans.
// Used by the server (enforcement: server/plans.js → requireEntitlement) and by the website (Pricing page, comparison
// table, export dialog). Plain data and small helpers only: no imports, so both Node and the browser can load it.
//
// To start selling a plan, replace a `null` price with a number of rupees (e.g. month: 499). While a price is null the
// Pricing page shows "₹ --" and the button joins the waitlist instead of opening the payment window.

export const PLAN_ORDER = ['free', 'pro', 'creator'];

export const RESOLUTIONS = {
  '720p': { label: '720p', short: 720, note: 'HD' },
  '1080p': { label: '1080p', short: 1080, note: 'Full HD' },
  '2k': { label: '2K', short: 1440, note: 'QHD' },
  '4k': { label: '4K', short: 2160, note: 'Ultra HD' },
};
export const FRAME_RATES = [30, 60];

// Video quality → x264 settings. CRF: lower is sharper and bigger. `factor` scales the file-size estimate.
export const QUALITIES = {
  low: { label: 'Low', crf: 28, preset: 'veryfast', factor: 0.55, note: 'Smallest file' },
  medium: { label: 'Medium', crf: 23, preset: 'veryfast', factor: 1, note: 'Balanced' },
  high: { label: 'High', crf: 19, preset: 'medium', factor: 1.7, note: 'Best detail' },
};

// Export formats: `video` (MP4), caption files, and captions on a transparent background.
export const EXPORT_FORMATS = {
  video: { label: 'Video (MP4)' },
  srt: { label: 'SRT subtitles', ext: 'srt' },
  vtt: { label: 'WebVTT subtitles', ext: 'vtt' },
  txt: { label: 'Plain text transcript', ext: 'txt' },
  captions_only: { label: 'Captions only (transparent WebM + SRT)' },
};

export const PLANS = {
  free: {
    id: 'free',
    label: 'Free',
    tagline: 'Try it, no card needed',
    price: { month: 0, year: 0 },
    edits: 3, // free edits per account (FREE_EDITS in .env overrides)
    export: { resolutions: ['720p'], fps: [30], qualities: ['low', 'medium'], formats: ['video'], watermark: true },
    music: { uploads: false, maxTracks: 0, generated: true },
    skills: { enabled: false, max: 0 },
    priority: false,
  },
  pro: {
    id: 'pro',
    label: 'Pro',
    tagline: 'For creators who post every week',
    price: { month: 499, year: 4990 },
    edits: 30, // per month
    export: { resolutions: ['720p', '1080p', '2k'], fps: [30, 60], qualities: ['low', 'medium', 'high'], formats: ['video', 'srt', 'vtt', 'txt', 'captions_only'], watermark: false },
    music: { uploads: true, maxTracks: 5, generated: true },
    skills: { enabled: false, max: 0 },
    priority: false,
    popular: true,
  },
  creator: {
    id: 'creator',
    label: 'Creator',
    tagline: 'For studios, agencies and daily posting',
    price: { month: 1499, year: 14990 },
    edits: 100, // per month
    export: { resolutions: ['720p', '1080p', '2k', '4k'], fps: [30, 60], qualities: ['low', 'medium', 'high'], formats: ['video', 'srt', 'vtt', 'txt', 'captions_only'], watermark: false },
    music: { uploads: true, maxTracks: 20, generated: true },
    skills: { enabled: true, max: 2 },
    priority: true,
  },
};

// One-time add-on (not a plan): edits without the watermark for free accounts.
export const ADDONS = {
  feel_it: { id: 'feel_it', label: 'Feel It', price: 25, edits: 3, oncePerAccount: true },
};

// ---------- helpers ----------
export const planRank = (id) => Math.max(0, PLAN_ORDER.indexOf(id));
export const planLabel = (id) => PLANS[id]?.label || 'Free';
export const rupeesOrDash = (n) => (n == null ? '₹ --' : `₹${Number(n).toLocaleString('en-IN')}`);

/**
 * Does a plan include a feature? Features are strings:
 *   export.resolution:1080p · export.fps:60 · export.quality:high · export.format:srt · export.no_watermark
 *   music.upload · music.tracks:6 · skills · skills.count:2 · priority
 */
export function planAllows(planId, feature) {
  const p = PLANS[planId] || PLANS.free;
  const [key, value] = String(feature).split(':');
  switch (key) {
    case 'export.resolution': return p.export.resolutions.includes(value);
    case 'export.fps': return p.export.fps.includes(Number(value));
    case 'export.quality': return p.export.qualities.includes(value);
    case 'export.format': return p.export.formats.includes(value);
    case 'export.no_watermark': return !p.export.watermark;
    case 'music.upload': return p.music.uploads;
    case 'music.tracks': return p.music.uploads && Number(value) <= p.music.maxTracks;
    case 'skills': return p.skills.enabled;
    case 'skills.count': return p.skills.enabled && Number(value) <= p.skills.max;
    case 'priority': return p.priority;
    default: return false;
  }
}

/** The cheapest plan that includes a feature, or null if none does. */
export const requiredPlanFor = (feature) => PLAN_ORDER.find((id) => planAllows(id, feature)) || null;

/** Output size for a resolution keeping the edit's shape (9:16, 1:1, 16:9): the short side becomes 720/1080/1440/2160. */
export function exportSize(resolution, width, height) {
  const short = RESOLUTIONS[resolution]?.short || 720;
  const w0 = Number(width) || 1080;
  const h0 = Number(height) || 1920;
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  return w0 <= h0 ? { width: short, height: even((short * h0) / w0) } : { width: even((short * w0) / h0), height: short };
}

/** Rough MP4 size in MB (x264 at our CRF presets + 192 kb/s audio). A guide, not a promise. */
export function estimateSizeMB({ resolution, fps, quality, seconds }) {
  const short = RESOLUTIONS[resolution]?.short || 720;
  const pixelsVs1080 = (short / 1080) ** 2;
  const videoKbps = 4200 * pixelsVs1080 ** 0.8 * (Number(fps) === 60 ? 1.45 : 1) * (QUALITIES[quality]?.factor || 1);
  return Math.max(0.1, ((videoKbps + 192) * (Number(seconds) || 0)) / 8 / 1000);
}

/** Rows for the plan comparison table, built from the plans above. */
export function comparisonRows() {
  const each = (fn) => PLAN_ORDER.map((id) => fn(PLANS[id]));
  const resList = (p) => p.export.resolutions.map((r) => RESOLUTIONS[r].label).join(', ');
  return [
    { label: 'Edits', values: each((p) => (p.id === 'free' ? `${p.edits} free` : `${p.edits} a month`)) },
    { label: 'Export resolution', values: each(resList) },
    { label: 'Frame rate', values: each((p) => p.export.fps.map((f) => `${f} fps`).join(', ')) },
    { label: 'Quality', values: each((p) => p.export.qualities.map((q) => QUALITIES[q].label).join(', ')) },
    { label: 'No watermark', values: each((p) => !p.export.watermark) },
    { label: 'Caption files (SRT, VTT, text)', values: each((p) => p.export.formats.includes('srt')) },
    { label: 'Captions only (transparent)', values: each((p) => p.export.formats.includes('captions_only')) },
    { label: 'Background music', values: each((p) => (p.music.uploads ? `Generated + your own (${p.music.maxTracks} tracks)` : 'Generated')) },
    { label: 'Style Skills', values: each((p) => (p.skills.enabled ? `Up to ${p.skills.max}` : false)) },
    { label: 'Priority queue', values: each((p) => p.priority) },
  ];
}
