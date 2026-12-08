// Signed-in users and their free-edit usage, stored in DATA_DIR/users.json (on the persistent volume).
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, config, authEnabled } from './config.js';
import { getJob } from './jobs.js';
import { PRODUCTS, PLAN_LABELS, freeAllowance } from './products.js';

const FILE = path.join(DATA_DIR, 'users.json');
let users = {};
try {
  users = JSON.parse(fs.readFileSync(FILE, 'utf8'));
} catch {
  users = {};
}

function save() {
  const tmp = `${FILE}.tmp`;
  const data = JSON.stringify(users, null, 2);
  fs.writeFileSync(tmp, data);
  // Atomic replace, so a crash never leaves a half-written file. On Windows (OneDrive, antivirus) the rename can
  // briefly fail with EPERM/EBUSY: retry, then fall back to a direct write.
  for (let i = 0; i < 5; i++) {
    try {
      fs.renameSync(tmp, FILE);
      return;
    } catch (err) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
      const until = Date.now() + 20 * (i + 1);
      while (Date.now() < until) { /* short wait */ }
    }
  }
  fs.writeFileSync(FILE, data);
  fs.rmSync(tmp, { force: true });
}

// Used when Google login is not configured (running on your own computer): one local user, no limit.
export const LOCAL_USER = { id: 'local', name: 'You', email: '', picture: '' };

export function upsertGoogleUser({ sub, email, name, picture }) {
  const id = `google:${sub}`;
  const now = Date.now();
  users[id] = { completed: [], jobs: [], createdAt: now, ...users[id], id, kind: 'google', email, name, picture, lastLoginAt: now };
  save();
  return users[id];
}

/** Demo-mode guest: a fresh account per browser session, with the same free-edit limit as a new user. */
export function createGuestUser(randomId) {
  const id = `guest:${randomId}`;
  const now = Date.now();
  users[id] = { id, kind: 'guest', name: 'Guest', email: '', picture: '', completed: [], jobs: [], createdAt: now, lastLoginAt: now };
  // Keep the file small: forget guests that have been idle for over 7 days.
  for (const [k, v] of Object.entries(users)) {
    if (v.kind === 'guest' && now - (v.lastLoginAt || 0) > 7 * 86400000) delete users[k];
  }
  save();
  return users[id];
}

/** Removes the account record (high-risk action: the route asks for a typed confirmation). Returns the old record. */
export function deleteUser(userId) {
  const u = users[userId];
  if (!u) return null;
  delete users[userId];
  save();
  return u;
}

/** The user's recent edits that still exist on disk, newest first. */
export function listUserJobs(userId) {
  const u = users[userId];
  if (!u) return [];
  return u.jobs.slice().reverse().map((id) => getJob(id)).filter((j) => j && j.status !== 'draft');
}

/** Demo mode only: the plan a judge chose to try ("View as plan" in Settings), or null to use the real plan. */
export function setViewAs(userId, plan) {
  const u = users[userId];
  if (!u) return null;
  if (plan) u.viewAs = plan;
  else delete u.viewAs;
  save();
  return u.viewAs || null;
}

/** Everyone who has signed in with Google: [{ email, name }] (for the sign-up list in Google Sheets). */
export const listGoogleUsers = () =>
  Object.values(users).filter((u) => u?.kind === 'google' && u.email).map((u) => ({ email: u.email, name: u.name || '' }));

export const getUser = (id) => (id === LOCAL_USER.id ? LOCAL_USER : users[id] || null);

/** Remember that this user started a job (so in-progress edits count toward the limit). */
export function recordStartedJob(userId, jobId) {
  const u = users[userId];
  if (!u) return;
  if (!u.jobs.includes(jobId)) u.jobs.push(jobId);
  u.jobs = u.jobs.slice(-200);
  save();
}

/** A free edit is used when an edit finishes successfully. */
export function recordCompletedEdit(userId, jobId) {
  const u = users[userId];
  if (!u || u.completed.includes(jobId)) return;
  u.completed.push(jobId);
  save();
}

/** Completed edits + edits still in progress. Failed edits don't count. */
function counts(u, id) {
  if (u.completed.includes(id)) return true;
  const j = getJob(id);
  return Boolean(j && ['queued', 'running', 'awaiting_approval'].includes(j.status));
}

export function editsUsed(userId) {
  const u = users[userId];
  if (!u) return 0;
  return u.jobs.filter((id) => counts(u, id)).length;
}

// ---------- credits: the free allowance (watermarked) and purchases (no watermark) ----------
// Each started edit is tied to one credit bucket in u.jobCredit { jobId: bucketId }. Older edits without an entry count
// against the free bucket. Paid buckets are used first (the one that expires soonest), then the free one.

const activePurchase = (p, now = Date.now()) => !p.expiresAt || p.expiresAt > now;

function buckets(u) {
  const now = Date.now();
  const map = u.jobCredit || {};
  const usedBy = (bucketId) => u.jobs.filter((id) => (map[id] || 'free') === bucketId && counts(u, id)).length;
  const paid = (u.purchases || [])
    .filter((p) => activePurchase(p, now))
    .map((p) => ({ id: p.id, plan: p.plan, label: PLAN_LABELS[p.plan] || p.plan, total: p.edits, used: usedBy(p.id), watermark: false, expiresAt: p.expiresAt || null }))
    .sort((a, b) => (a.expiresAt || Infinity) - (b.expiresAt || Infinity));
  const free = freeAllowance();
  const list = [...paid, { id: 'free', plan: 'free', label: PLAN_LABELS.free, total: free.edits, used: usedBy('free'), watermark: free.watermark, expiresAt: null }];
  return list.map((b) => ({ ...b, left: Math.max(0, b.total - b.used) }));
}

/** { limited, used, left, limit, watermark, credits } for the user. The limit applies only when sign-in is on. */
export function quotaFor(userId) {
  if (!authEnabled || userId === LOCAL_USER.id) return { limited: false, used: 0, left: null, limit: null, watermark: false, credits: [] };
  const u = users[userId];
  if (!u) {
    const free = freeAllowance();
    return { limited: true, used: 0, left: free.edits, limit: free.edits, watermark: true, credits: [] };
  }
  const list = buckets(u);
  const next = list.find((b) => b.left > 0);
  return {
    limited: true,
    used: list.reduce((n, b) => n + b.used, 0),
    left: list.reduce((n, b) => n + b.left, 0),
    limit: list.reduce((n, b) => n + b.total, 0),
    // Whether the NEXT edit gets the watermark (true when only free edits are left).
    watermark: next ? next.watermark : true,
    credits: list.map(({ id, plan, label, total, used, left, watermark, expiresAt }) => ({ id, plan, label, total, used, left, watermark, expiresAt })),
  };
}

/**
 * Ties a starting edit to a credit. Returns { watermark } for the job. The local user (sign-in off) never gets one.
 * Call after the quota check and before the job runs.
 */
export function assignCredit(userId, jobId) {
  if (!authEnabled || userId === LOCAL_USER.id) return { watermark: false, bucket: null };
  const u = users[userId];
  if (!u) return { watermark: true, bucket: 'free' };
  u.jobCredit ||= {};
  if (!u.jobCredit[jobId]) {
    const next = buckets(u).find((b) => b.left > 0);
    u.jobCredit[jobId] = next ? next.id : 'free';
    save();
  }
  const id = u.jobCredit[jobId];
  return { watermark: id === 'free' ? freeAllowance().watermark : false, bucket: id };
}

/** The user's plan for features and labels: the best active purchase (creator > pro), else free. */
export function activePlan(userId) {
  const u = users[userId];
  const active = (u?.purchases || []).filter((p) => activePurchase(p));
  // "max" is the old name of Creator.
  if (active.some((p) => p.plan === 'creator' || p.plan === 'max')) return 'creator';
  if (active.some((p) => p.plan === 'pro')) return 'pro';
  return 'free';
}

export const hasPurchased = (userId, productId) => Boolean(users[userId]?.purchases?.some((p) => p.product === productId));
export const listPurchases = (userId) => (users[userId]?.purchases || []).slice().reverse();

/** Adds a paid purchase once (keyed by the Razorpay payment id). Returns the purchase. */
export function grantPurchase(userId, { paymentId, orderId, productId, amount }) {
  const u = users[userId];
  const product = PRODUCTS[productId];
  if (!u || !product) throw new Error('Unknown user or product.');
  u.purchases ||= [];
  const existing = u.purchases.find((p) => p.id === paymentId);
  if (existing) return existing;
  const now = Date.now();
  const purchase = {
    id: paymentId, orderId, product: productId, plan: product.plan, edits: product.edits, amount,
    startsAt: now, expiresAt: product.days ? now + product.days * 86400000 : null,
  };
  u.purchases.push(purchase);
  save();
  return purchase;
}

/**
 * Saved notification defaults (Settings → Notifications). Signed-in Google users default to their Google email;
 * guests and the local user start with an empty address. WhatsApp is off unless the user turned it on with consent.
 */
export function getNotifyPrefs(userId) {
  const u = users[userId];
  const saved = u?.notify;
  const accountEmail = u?.kind === 'google' ? u.email || '' : '';
  return {
    email: { enabled: saved?.email?.enabled ?? false, address: saved?.email?.address || accountEmail },
    whatsapp: { enabled: false, phone: '', consent: false, consentAt: null, ...(saved?.whatsapp || {}) },
  };
}

/** prefs must already be validated (notify/validate.js cleanPrefs). The local user's choices are kept in memory only. */
export function setNotifyPrefs(userId, prefs) {
  const u = users[userId];
  if (!u) return;
  u.notify = prefs;
  save();
}

// Style memory: preference KEYS from server/notes.js STYLE_PREFS (never free text, so no personal data).
// The local user's memory lives in memory only.
const localStyle = { keys: [] };
const styleOf = (userId) => (userId === LOCAL_USER.id ? localStyle : users[userId] || null);

export const getStylePrefs = (userId) => [...(styleOf(userId)?.stylePrefs || styleOf(userId)?.keys || [])];

export function addStylePrefs(userId, keys = []) {
  const u = styleOf(userId);
  if (!u || !keys.length) return;
  const field = u === localStyle ? 'keys' : 'stylePrefs';
  // Newest first; a preference and its opposite never both stay.
  const opposite = { captions_bigger: 'captions_smaller', captions_smaller: 'captions_bigger', pacing_faster: 'pacing_slower', pacing_slower: 'pacing_faster', more_broll: 'less_broll', less_broll: 'more_broll' };
  let list = (u[field] || []).filter((k) => !keys.includes(k) && !keys.includes(opposite[k]));
  list = [...keys, ...list].slice(0, 10);
  u[field] = list;
  if (u !== localStyle) save();
}

export function clearStylePrefs(userId) {
  const u = styleOf(userId);
  if (!u) return;
  if (u === localStyle) u.keys = [];
  else {
    delete u.stylePrefs;
    save();
  }
}

// ---------- WhatsApp Concierge: the user's own number (Settings → Notifications, onboarding after first sign-in) ----------
// Fields on the user record: phone_e164, whatsapp_opt_in, consent_at, whatsapp_verified (true once a message from that
// number reaches the webhook), last_inbound_at (for the 24-hour window), wa_onboarded ('done' | 'skipped').
const WA_FIELDS = ['phone_e164', 'whatsapp_opt_in', 'consent_at', 'whatsapp_verified', 'last_inbound_at'];

export function getWhatsApp(userId) {
  const u = users[userId];
  return {
    phone_e164: u?.phone_e164 || '',
    whatsapp_opt_in: Boolean(u?.whatsapp_opt_in),
    consent_at: u?.consent_at || null,
    whatsapp_verified: Boolean(u?.whatsapp_verified),
    last_inbound_at: u?.last_inbound_at || null,
    wa_onboarded: u?.wa_onboarded || null,
  };
}

/** Saves a (validated) number with consent. A new number starts unverified until its first "Hi". */
export function setWhatsApp(userId, { phone, consent }) {
  const u = users[userId];
  if (!u) return null;
  if (u.phone_e164 !== phone) Object.assign(u, { whatsapp_verified: false, last_inbound_at: null });
  Object.assign(u, { phone_e164: phone, whatsapp_opt_in: Boolean(consent), consent_at: consent ? Date.now() : null, wa_onboarded: 'done' });
  save();
  return getWhatsApp(userId);
}

/** Removes the number and every WhatsApp field. */
export function removeWhatsApp(userId) {
  const u = users[userId];
  if (!u) return null;
  for (const k of WA_FIELDS) delete u[k];
  save();
  return getWhatsApp(userId);
}

export function setWaOnboarded(userId, value) {
  const u = users[userId];
  if (!u) return;
  u.wa_onboarded = value;
  save();
}

/** STOP by message: turns off opt-in (the number stays so the user can see it in Settings). */
export function optOutWhatsApp(userId) {
  const u = users[userId];
  if (!u) return;
  u.whatsapp_opt_in = false;
  save();
}

/** The account that saved this number (most recent consent wins if two did). */
export function findUserByPhone(phone) {
  return Object.values(users)
    .filter((u) => u.phone_e164 && u.phone_e164 === phone)
    .sort((a, b) => (b.consent_at || 0) - (a.consent_at || 0))[0] || null;
}

/** A message from this number reached the webhook: verified, and the 24-hour window starts now. */
export function recordInbound(userId, at = Date.now()) {
  const u = users[userId];
  if (!u) return;
  Object.assign(u, { whatsapp_verified: true, last_inbound_at: at });
  save();
}
