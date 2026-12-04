// Notification state on disk (DATA_DIR/notify.json): watch/unsubscribe tokens, unsubscribed addresses,
// and a short send log for rate limits. Never holds credentials.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from '../config.js';

const FILE = path.join(DATA_DIR, 'notify.json');
export const WATCH_TTL_MS = 48 * 60 * 60 * 1000;
const RATE_WINDOW_MS = 60 * 60 * 1000;
export const LIMITS = { perUser: 10, perAddress: 5 }; // messages per hour

let state = { watch: {}, unsub: {}, unsubscribed: {}, sends: [] };
try {
  state = { ...state, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) };
} catch {
  /* first run */
}

function save() {
  const now = Date.now();
  for (const [t, w] of Object.entries(state.watch)) if (w.exp < now) delete state.watch[t];
  state.sends = state.sends.filter((s) => now - s.at < RATE_WINDOW_MS);
  const data = JSON.stringify(state);
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, data);
  // Atomic replace. On Windows (OneDrive, antivirus) the rename can briefly fail with EPERM/EBUSY: retry, then
  // fall back to a direct write so a notification is never lost over a file lock.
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

/** Random 128-bit token, URL-safe. */
export const newToken = () => crypto.randomBytes(16).toString('base64url');
const isToken = (t) => typeof t === 'string' && /^[A-Za-z0-9_-]{22}$/.test(t);

/** A watch link for this job, valid for 48 hours (a fresh one each time a link is sent). */
export function createWatchToken(jobId) {
  const token = newToken();
  state.watch[token] = { jobId, exp: Date.now() + WATCH_TTL_MS };
  save();
  return { token, exp: state.watch[token].exp };
}

export function readWatchToken(token) {
  if (!isToken(token)) return null;
  const w = state.watch[token];
  return w && w.exp > Date.now() ? w : null;
}

/** Stable unsubscribe token for an address (unsubscribe links keep working after the watch link expires). */
export function unsubTokenFor(address) {
  const key = address.toLowerCase();
  let token = Object.keys(state.unsub).find((t) => state.unsub[t] === key);
  if (!token) {
    token = newToken();
    state.unsub[token] = key;
    save();
  }
  return token;
}

/** Stops emails to the token's address. Returns the address, or null for an unknown token. */
export function unsubscribe(token) {
  if (!isToken(token) || !state.unsub[token]) return null;
  const address = state.unsub[token];
  state.unsubscribed[address] = Date.now();
  save();
  return address;
}

export const isUnsubscribed = (address) => Boolean(state.unsubscribed[String(address).toLowerCase()]);

/** Re-enables an address the user typed in again themselves (Settings or the Notify card). */
export function resubscribe(address) {
  const key = String(address).toLowerCase();
  if (state.unsubscribed[key]) {
    delete state.unsubscribed[key];
    save();
  }
}

/** True if another message is allowed now; call recordSend() after sending. */
export function withinRateLimit(userId, address) {
  const now = Date.now();
  const recent = state.sends.filter((s) => now - s.at < RATE_WINDOW_MS);
  const key = String(address).toLowerCase();
  return recent.filter((s) => s.user === userId).length < LIMITS.perUser
    && recent.filter((s) => s.address === key).length < LIMITS.perAddress;
}

export function recordSend(userId, address, channel) {
  state.sends.push({ user: userId, address: String(address).toLowerCase(), channel, at: Date.now() });
  save();
}

/** Test helper: forget the send log. */
export function _resetSends() {
  state.sends = [];
  save();
}
