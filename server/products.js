// What can be bought, and the free allowance. Prices are in rupees and are the only source of truth: the Pricing page
// reads them from GET /api/plans, and Razorpay orders are created from them on the server (the browser can't set a price).
// Everything is a one-time payment: no auto-renew, no mandate. Paid edits never carry the watermark.
import { config } from './config.js';

export const PRODUCTS = {
  feel_it: { plan: 'feel_it', label: 'Feel It', amount: 25, edits: 3, days: null, oncePerAccount: true, period: 'once' },
  pro_month: { plan: 'pro', label: 'Pro · 1 month', amount: 499, edits: 30, days: 30, period: 'month' },
  pro_year: { plan: 'pro', label: 'Pro · 1 year', amount: 4990, edits: 360, days: 365, period: 'year' },
  max_month: { plan: 'max', label: 'Max · 1 month', amount: 1499, edits: 100, days: 30, period: 'month' },
  max_year: { plan: 'max', label: 'Max · 1 year', amount: 14990, edits: 1200, days: 365, period: 'year' },
};

export const PLAN_LABELS = { free: 'Free', feel_it: 'Feel It', pro: 'Pro', max: 'Max' };

/** The free allowance every account starts with: edits with the "AI Koorpu" watermark. */
export const freeAllowance = () => ({ edits: config.freeEdits, watermark: true });

/** Public list for the Pricing page. */
export const publicProducts = () => Object.entries(PRODUCTS).map(([id, p]) => ({
  id, plan: p.plan, label: p.label, amount: p.amount, edits: p.edits, days: p.days, period: p.period, oncePerAccount: Boolean(p.oncePerAccount),
}));
