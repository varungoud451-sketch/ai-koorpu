// Plans shown on the Pricing page and the Home pricing section. Change prices and features here only.
// Payments are not live yet: Pro and Max open a free waitlist.
export const PLANS = [
  {
    id: 'free',
    name: 'Free',
    tagline: 'Try it on your own footage.',
    monthly: 0,
    yearly: 0,
    status: 'Available now',
    features: ['3 edits per account', 'Up to 5 chat revisions per edit', 'Captions in Telugu, Hindi, Tamil, English and more', 'Free licensed photos and clips, with credits', 'Email when your edit is ready', 'MP4 download'],
  },
  {
    id: 'pro',
    name: 'Pro',
    tagline: 'For creators who post every week.',
    monthly: 499,
    yearly: 4990,
    status: 'Coming soon',
    popular: true,
    features: ['30 edits a month', 'Notes for the editor, typed or by voice', 'Your requests checked in the Quality report', 'Longer footage', 'Priority rendering', 'Everything in Free'],
  },
  {
    id: 'max',
    name: 'Max',
    tagline: 'For clinics, agencies and teams.',
    monthly: 1499,
    yearly: 14990,
    status: 'Coming soon',
    features: ['100 edits a month', 'Longest footage and 4K export', 'Saved brand styles', 'Team seats', 'Priority support on WhatsApp', 'Everything in Pro'],
  },
];

export const COMPARE = [
  { label: 'Edits', values: ['3 total', '30 / month', '100 / month'] },
  { label: 'Chat revisions per edit', values: ['5', '5', '5'] },
  { label: 'Indian-language captions', values: [true, true, true] },
  { label: 'Free licensed B-roll', values: [true, true, true] },
  { label: 'Email when ready', values: [true, true, true] },
  { label: 'Notes for the editor (text and voice)', values: [false, true, true] },
  { label: 'Priority rendering', values: [false, true, true] },
  { label: '4K export', values: [false, false, true] },
  { label: 'Team seats', values: [false, false, true] },
];

export const rupees = (n) => `₹${n.toLocaleString('en-IN')}`;
