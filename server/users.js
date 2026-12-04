// Signed-in users and their free-edit usage, stored in DATA_DIR/users.json (on the persistent volume).
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, config, authEnabled } from './config.js';
import { getJob } from './jobs.js';

const FILE = path.join(DATA_DIR, 'users.json');
let users = {};
try {
  users = JSON.parse(fs.readFileSync(FILE, 'utf8'));
} catch {
  users = {};
}

function save() {
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(users, null, 2));
  fs.renameSync(tmp, FILE); // atomic replace, so a crash never leaves a half-written file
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

/** The user's recent edits that still exist on disk, newest first. */
export function listUserJobs(userId) {
  const u = users[userId];
  if (!u) return [];
  return u.jobs.slice().reverse().map((id) => getJob(id)).filter((j) => j && j.status !== 'draft');
}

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
export function editsUsed(userId) {
  const u = users[userId];
  if (!u) return 0;
  const inProgress = u.jobs.filter((id) => {
    if (u.completed.includes(id)) return false;
    const j = getJob(id);
    return j && ['queued', 'running', 'awaiting_approval'].includes(j.status);
  }).length;
  return u.completed.length + inProgress;
}

/** { limited, used, left, limit } for the user. The limit applies only when Google login is on. */
export function quotaFor(userId) {
  if (!authEnabled || userId === LOCAL_USER.id) return { limited: false, used: 0, left: null, limit: null };
  const used = editsUsed(userId);
  return { limited: true, used, left: Math.max(0, config.freeEdits - used), limit: config.freeEdits };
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
    email: { enabled: saved?.email?.enabled ?? true, address: saved?.email?.address || accountEmail },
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
