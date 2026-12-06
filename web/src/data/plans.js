// What the Pricing page shows, built from the plans config (src/config/plans.js). Live amounts also come from the
// server (GET /api/plans); the fallback here is only used until it answers. Every payment is one-time.
import { PLANS, ADDONS, PLAN_ORDER, RESOLUTIONS, QUALITIES, comparisonRows, rupeesOrDash, planLabel } from '../../../src/config/plans.js';

const priced = (n) => (typeof n === 'number' && n > 0 ? n : null);
export const FALLBACK_PRODUCTS = [
  { id: 'feel_it', plan: 'feel_it', amount: priced(ADDONS.feel_it.price), edits: ADDONS.feel_it.edits, days: null, period: 'once', oncePerAccount: true, forSale: Boolean(priced(ADDONS.feel_it.price)) },
  ...['pro', 'creator'].flatMap((id) => [
    { id: `${id}_month`, plan: id, amount: priced(PLANS[id].price.month), edits: PLANS[id].edits, days: 30, period: 'month', forSale: Boolean(priced(PLANS[id].price.month)) },
    { id: `${id}_year`, plan: id, amount: priced(PLANS[id].price.year), edits: PLANS[id].edits * 12, days: 365, period: 'year', forSale: Boolean(priced(PLANS[id].price.year)) },
  ]),
];

const resText = (p) => p.export.resolutions.map((r) => RESOLUTIONS[r].label).join(', ');

export const ONE_TIME = [
  {
    id: 'free',
    name: PLANS.free.label,
    tagline: 'try it, no card',
    text: 'Sign in and make your first edits. Free exports carry a small “AI Koorpu” watermark.',
    chips: (n) => [`${n} edits`, `${resText(PLANS.free)} at ${PLANS.free.export.fps.join('/')} fps`, '“AI Koorpu” watermark', 'Generated background music', 'Up to 5 chat revisions each'],
    unit: 'forever',
  },
  {
    id: 'feel_it',
    name: ADDONS.feel_it.label,
    tagline: 'taste everything, once',
    text: 'Edits without the watermark, for less than a cup of chai. Once per account.',
    chips: (n) => [`${n} edits`, 'No watermark', 'Up to 5 chat revisions each', 'Never expire', 'Once per account'],
    unit: 'once',
  },
];

function featuresOf(id) {
  const p = PLANS[id];
  const list = [
    (n, period) => `${n} edits ${period === 'year' ? 'for the year' : 'for 30 days'}`,
    () => `Export in ${resText(p)} at ${p.export.fps.join(' or ')} fps`,
    () => `${p.export.qualities.map((q) => QUALITIES[q].label).join(', ')} quality, no watermark`,
    () => 'Caption files (SRT, VTT, text) and captions only',
    () => `Your own music (up to ${p.music.maxTracks} tracks)`,
  ];
  if (p.skills.enabled) list.push(() => `Style Skills (up to ${p.skills.max})`);
  if (p.priority) list.push(() => 'Priority queue');
  return (n, period) => list.map((f) => f(n, period));
}

export const RECURRING = ['pro', 'creator'].map((id) => ({
  id,
  name: PLANS[id].label,
  tagline: `${PLANS[id].tagline}.`,
  popular: Boolean(PLANS[id].popular),
  features: featuresOf(id),
}));

export const COMPARE_COLUMNS = PLAN_ORDER.map(planLabel);
export const compareRows = () => comparisonRows();

export const rupees = rupeesOrDash;
