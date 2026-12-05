// Plans and which features they unlock. A user's plan is their best active purchase (server/users.js activePlan), or a
// `plan` field set by hand in users.json, else "free". The local user (sign-in off, your own computer) has every feature.
import { config } from './config.js';
import { activePlan } from './users.js';

export const PLANS = {
  free: { rank: 0, label: 'Free' },
  pro: { rank: 1, label: 'Pro' },
  max: { rank: 2, label: 'Max' },
};

// The lowest plan that includes each feature (higher plans include it too).
export const FEATURES = {
  editing_notes: 'pro',
};

// Whether a feature is actually limited to paid plans right now. Off = every plan can use it.
const PAID_ONLY = {
  editing_notes: () => config.notesPaidOnly,
};

export function planOf(user) {
  if (!user) return 'free';
  if (user.id === 'local') return 'max';
  const manual = PLANS[user.plan] ? user.plan : 'free';
  const bought = activePlan(user.id);
  return PLANS[bought].rank > PLANS[manual].rank ? bought : manual;
}

/** { allowed, requiredPlan, paidOnly } for one feature and user. */
export function featureAccess(user, feature) {
  const requiredPlan = FEATURES[feature] || 'free';
  const paidOnly = Boolean(PAID_ONLY[feature]?.());
  const allowed = !paidOnly || PLANS[planOf(user)].rank >= PLANS[requiredPlan].rank;
  return { allowed, requiredPlan, paidOnly };
}

export const featuresFor = (user) => Object.fromEntries(Object.keys(FEATURES).map((f) => [f, featureAccess(user, f)]));
