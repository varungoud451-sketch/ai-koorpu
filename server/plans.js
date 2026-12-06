// Plans and what they unlock, enforced on the server. The plans themselves live in src/config/plans.js.
// A user's plan is their best active purchase (server/users.js activePlan), or a `plan` field set by hand in users.json,
// else "free". In DEMO_MODE a user may pick "View as plan" in Settings (users.json `viewAs`) so judges can try gated
// features without paying. The local user (sign-in off, your own computer) has every feature.
import { config, demoMode } from './config.js';
import { activePlan } from './users.js';
import { PLANS as PLAN_CONFIG, PLAN_ORDER, planRank, planAllows, requiredPlanFor, planLabel } from '../src/config/plans.js';

// Rank and label per plan ("max" = the old name of Creator).
export const PLANS = Object.fromEntries([...PLAN_ORDER.map((id) => [id, { rank: planRank(id), label: planLabel(id) }]), ['max', { rank: planRank('creator'), label: planLabel('creator') }]]);
const normalise = (id) => (id === 'max' ? 'creator' : PLAN_CONFIG[id] ? id : 'free');

// Feature switches that are not plan entitlements (kept from before): the lowest plan, and whether it is enforced now.
export const FEATURES = { editing_notes: 'pro' };
const PAID_ONLY = { editing_notes: () => config.notesPaidOnly };

/** The user's real plan (purchases or a hand-set users.json `plan`). */
export function realPlanOf(user) {
  if (!user) return 'free';
  if (user.id === 'local') return 'creator';
  const manual = normalise(user.plan);
  const bought = normalise(activePlan(user.id));
  return planRank(bought) > planRank(manual) ? bought : manual;
}

/** The plan used for every check: the real plan, or in demo mode the plan chosen with "View as plan". */
export function planOf(user) {
  if (demoMode && user?.viewAs && PLAN_CONFIG[user.viewAs]) return user.viewAs;
  return realPlanOf(user);
}

export const entitlementsFor = (user) => PLAN_CONFIG[planOf(user)];

/** Checks features for a user. Returns null when all are allowed, else the first blocked one with the plan it needs. */
export function blockedFeature(user, features) {
  const plan = planOf(user);
  for (const feature of features) {
    if (!planAllows(plan, feature)) {
      const requiredPlan = requiredPlanFor(feature);
      return { feature, requiredPlan, requiredPlanLabel: requiredPlan ? planLabel(requiredPlan) : null, currentPlan: plan, currentPlanLabel: planLabel(plan) };
    }
  }
  return null;
}

/** The HTTP 402 answer for a blocked feature. */
export function upgradeRequired(res, block, message) {
  return res.status(402).json({
    error: message || (block.requiredPlan
      ? `This needs the ${block.requiredPlanLabel} plan. You're on ${block.currentPlanLabel}.`
      : 'This is not available on any plan.'),
    code: 'upgrade_required',
    ...block,
  });
}

/**
 * Express middleware: refuses with 402 unless the user's plan includes the feature(s).
 * `feature` is a feature string (see planAllows in src/config/plans.js) or a function (req) → string | string[].
 */
export function requireEntitlement(feature) {
  return (req, res, next) => {
    const wanted = typeof feature === 'function' ? feature(req) : feature;
    const list = (Array.isArray(wanted) ? wanted : [wanted]).filter(Boolean);
    const block = blockedFeature(req.user, list);
    return block ? upgradeRequired(res, block) : next();
  };
}

/** { allowed, requiredPlan, paidOnly } for one of the FEATURES switches. */
export function featureAccess(user, feature) {
  const requiredPlan = FEATURES[feature] || 'free';
  const paidOnly = Boolean(PAID_ONLY[feature]?.());
  const allowed = !paidOnly || planRank(planOf(user)) >= planRank(requiredPlan);
  return { allowed, requiredPlan, paidOnly };
}

export const featuresFor = (user) => Object.fromEntries(Object.keys(FEATURES).map((f) => [f, featureAccess(user, f)]));
