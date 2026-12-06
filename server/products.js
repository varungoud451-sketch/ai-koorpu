// What can be bought, built from the plans config (src/config/plans.js): prices there are the only source of truth.
// The Pricing page reads GET /api/plans; payment orders are created from these amounts on the server (the browser can't
// set a price). A plan whose price is still null ("₹ --") is shown but not for sale (its button joins the waitlist).
// Everything is a one-time payment: no auto-renew, no mandate. Paid edits never carry the watermark.
import { config } from './config.js';
import { PLANS, ADDONS } from '../src/config/plans.js';

const priced = (n) => (typeof n === 'number' && n > 0 ? n : null);

export const PRODUCTS = {
  feel_it: { plan: 'feel_it', label: ADDONS.feel_it.label, amount: priced(ADDONS.feel_it.price), edits: ADDONS.feel_it.edits, days: null, oncePerAccount: true, period: 'once' },
  pro_month: { plan: 'pro', label: `${PLANS.pro.label} · 1 month`, amount: priced(PLANS.pro.price.month), edits: PLANS.pro.edits, days: 30, period: 'month' },
  pro_year: { plan: 'pro', label: `${PLANS.pro.label} · 1 year`, amount: priced(PLANS.pro.price.year), edits: PLANS.pro.edits * 12, days: 365, period: 'year' },
  creator_month: { plan: 'creator', label: `${PLANS.creator.label} · 1 month`, amount: priced(PLANS.creator.price.month), edits: PLANS.creator.edits, days: 30, period: 'month' },
  creator_year: { plan: 'creator', label: `${PLANS.creator.label} · 1 year`, amount: priced(PLANS.creator.price.year), edits: PLANS.creator.edits * 12, days: 365, period: 'year' },
};

/** Can this product be bought right now (it has a price)? */
export const forSale = (productId) => Boolean(PRODUCTS[productId]?.amount);

// "max" was the old name of Creator: purchases made before the rename still count as Creator.
export const PLAN_LABELS = { free: PLANS.free.label, feel_it: ADDONS.feel_it.label, pro: PLANS.pro.label, creator: PLANS.creator.label, max: PLANS.creator.label };

/** The free allowance every account starts with: edits with the "AI Koorpu" watermark. */
export const freeAllowance = () => ({ edits: config.freeEdits, watermark: true });

/** Public list for the Pricing page. */
export const publicProducts = () => Object.entries(PRODUCTS).map(([id, p]) => ({
  id, plan: p.plan, label: p.label, amount: p.amount, edits: p.edits, days: p.days, period: p.period, oncePerAccount: Boolean(p.oncePerAccount), forSale: Boolean(p.amount),
}));
