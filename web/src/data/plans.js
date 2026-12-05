// What the Pricing page shows. Prices and edit counts come from the server (GET /api/plans → server/products.js);
// the numbers here are only used until that answers. Everything is a one-time payment: no auto-renew, no mandate.
export const FALLBACK_PRODUCTS = [
  { id: 'feel_it', plan: 'feel_it', amount: 25, edits: 3, days: null, period: 'once', oncePerAccount: true },
  { id: 'pro_month', plan: 'pro', amount: 499, edits: 30, days: 30, period: 'month' },
  { id: 'pro_year', plan: 'pro', amount: 4990, edits: 360, days: 365, period: 'year' },
  { id: 'max_month', plan: 'max', amount: 1499, edits: 100, days: 30, period: 'month' },
  { id: 'max_year', plan: 'max', amount: 14990, edits: 1200, days: 365, period: 'year' },
];

export const ONE_TIME = [
  {
    id: 'free',
    name: 'Free',
    tagline: 'try it, no card',
    text: 'Sign in and make your first edits. Free edits carry a small “AI Koorpu” watermark.',
    chips: (n) => [`${n} edits`, '“AI Koorpu” watermark', 'Up to 5 chat revisions each', 'Captions in Indian languages', 'Email when it’s ready'],
    unit: 'forever',
  },
  {
    id: 'feel_it',
    name: 'Feel It',
    tagline: 'taste everything, once',
    text: 'The full experience, without the watermark, for less than a cup of chai. Once per account.',
    chips: (n) => [`${n} edits`, 'No watermark', 'Up to 5 chat revisions each', 'Never expire', 'Once per account'],
    unit: 'once',
  },
];

export const RECURRING = [
  {
    id: 'pro',
    name: 'Pro',
    tagline: 'For creators who post every week.',
    popular: true,
    features: (n, period) => [`${n} edits ${period === 'year' ? 'for the year' : 'for 30 days'}`, 'No watermark', 'Notes for the editor, typed or by voice', 'Up to 5 chat revisions per edit', 'Email and browser alerts'],
  },
  {
    id: 'max',
    name: 'Max',
    tagline: 'For clinics, agencies and busy studios.',
    features: (n, period) => [`${n} edits ${period === 'year' ? 'for the year' : 'for 30 days'}`, 'No watermark', 'Notes for the editor, typed or by voice', 'Up to 5 chat revisions per edit', 'Email and browser alerts'],
  },
];

export const COMPARE_COLUMNS = ['Free', 'Feel It', 'Pro', 'Max'];
export const compareRows = (free, byId) => [
  { label: 'Edits', values: [String(free), String(byId.feel_it?.edits ?? 3), `${byId.pro_month?.edits ?? 30} / month`, `${byId.max_month?.edits ?? 100} / month`] },
  { label: 'No watermark', values: [false, true, true, true] },
  { label: 'Edits valid for', values: ['Forever', 'Forever', '30 days', '30 days'] },
  { label: 'Chat revisions per edit', values: ['5', '5', '5', '5'] },
  { label: 'Indian-language captions', values: [true, true, true, true] },
  { label: 'Notes for the editor', values: ['Free in beta', 'Free in beta', true, true] },
  { label: 'Email when ready', values: [true, true, true, true] },
];

export const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
