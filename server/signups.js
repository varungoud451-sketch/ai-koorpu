// Sign-up list: emails of people who sign in with Google, and of people who join the Pricing waitlist.
// Saved to DATA_DIR/signups.json (git-ignored) and, when SHEETS_WEBHOOK_URL is set, sent once to a Google Sheet through a
// free Google Apps Script web app (see scripts/google-sheets-signups.gs). Each email + source is sent only once.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, config } from './config.js';

const FILE = path.join(DATA_DIR, 'signups.json');
const EMAIL_RE = /^[^\s@<>"'()]{1,64}@[^\s@<>"'()]{1,190}\.[a-z]{2,}$/i;
export const WAITLIST_PLANS = ['feel_it', 'pro', 'creator'];

export const isEmail = (s) => typeof s === 'string' && s.length <= 254 && EMAIL_RE.test(s.trim());
const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

function load() {
  try {
    const list = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
function save(list) {
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2));
  fs.renameSync(tmp, FILE);
}

export const sheetsMode = () => (config.sheetsWebhookUrl ? 'Google Sheets' : 'local file only');

/** Sends one row to the Google Sheet. Resolves true when Google accepted it; never throws. */
async function sendToSheet(row) {
  if (!config.sheetsWebhookUrl) return false;
  try {
    const res = await fetch(config.sheetsWebhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(row),
      redirect: 'follow', // Apps Script answers through a redirect to googleusercontent.com
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => null);
    return Boolean(res.ok && data?.ok);
  } catch {
    return false;
  }
}

/**
 * Records a sign-up. { email, name, source: 'google-signin' | 'pricing-waitlist', plan, page }.
 * Returns { ok, duplicate } right away; the Sheet upload finishes in the background.
 */
export function recordSignup({ email, name, source, plan = '', page = '' }) {
  if (!isEmail(email)) return { ok: false, error: 'Please enter a valid email address.' };
  const row = {
    email: email.trim().toLowerCase(),
    name: text(name, 100),
    source: text(source, 40) || 'unknown',
    plan: text(plan, 20),
    page: text(page, 100),
  };
  const list = load();
  const existing = list.find((r) => r.email === row.email && r.source === row.source);
  if (existing && (existing.sheet || !config.sheetsWebhookUrl)) return { ok: true, duplicate: true };
  const entry = existing || { ...row, at: new Date().toISOString(), sheet: false };
  if (!existing) {
    list.push(entry);
    save(list);
  }
  sendToSheet(row).then((sent) => {
    if (!sent) {
      if (config.sheetsWebhookUrl) console.warn(`[signups] Google Sheet did not accept a ${row.source} row; it is kept in signups.json and retried next time.`);
      return;
    }
    const fresh = load();
    const r = fresh.find((x) => x.email === row.email && x.source === row.source);
    if (r) {
      r.sheet = true;
      save(fresh);
    }
  });
  return { ok: true, duplicate: Boolean(existing) };
}

/**
 * Runs at server start: makes sure every Google account that ever signed in is in the sign-up list (also people who
 * signed in before the list or the Sheet existed), and re-sends rows the Sheet did not accept earlier.
 * Sends one row at a time so the Sheet is never flooded. Returns the number of rows sent.
 */
export async function syncSignups(googleUsers = []) {
  if (!config.sheetsWebhookUrl) return 0;
  const list = load();
  const key = (email, source) => `${String(email).trim().toLowerCase()}|${source}`;
  const known = new Map(list.map((r) => [key(r.email, r.source), r]));
  let added = false;
  for (const u of googleUsers) {
    if (!isEmail(u.email) || known.has(key(u.email, 'google-signin'))) continue;
    const entry = { email: u.email.trim().toLowerCase(), name: text(u.name, 100), source: 'google-signin', plan: '', page: '', at: new Date().toISOString(), sheet: false };
    list.push(entry);
    known.set(key(entry.email, entry.source), entry);
    added = true;
  }
  if (added) save(list);
  let sent = 0;
  for (const r of list.filter((x) => !x.sheet)) {
    if (!(await sendToSheet({ email: r.email, name: r.name, source: r.source, plan: r.plan, page: r.page }))) continue;
    const fresh = load();
    const f = fresh.find((x) => x.email === r.email && x.source === r.source);
    if (f) {
      f.sheet = true;
      save(fresh);
    }
    sent++;
  }
  return sent;
}

// ---------- Pricing waitlist rate limit: 5 per IP per hour ----------
const hits = new Map();
export function waitlistLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 3600000);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > 5;
}
