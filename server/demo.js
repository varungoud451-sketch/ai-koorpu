// Public demo limits (PUBLIC_DEMO=true on the public deployment for the judges):
//   - at most DEMO_MAX_UPLOAD_MB in total per edit (reference + footage),
//   - every video at most DEMO_MAX_VIDEO_SECONDS long, and the footage together too,
//   - DEMO_REQUESTS_PER_IP_PER_MINUTE API actions per visitor IP (5× that for reads such as status polling),
//   - DEMO_JOBS_PER_IP_PER_DAY edits per IP and DEMO_JOBS_PER_DAY edits per day for the whole site.
// Daily counts are kept in DATA_DIR/demo-usage.json so a restart doesn't reset them. Off unless PUBLIC_DEMO=true.
import fs from 'node:fs';
import path from 'node:path';
import { config, DATA_DIR } from './config.js';
import { probe } from './media.js';

const L = () => config.demoLimits;
export const demoOn = () => Boolean(config.publicDemo);
const MB = 1024 * 1024;

/** Limits shown in the UI (null when the public demo limits are off). */
export function publicDemoLimits() {
  if (!demoOn()) return null;
  const l = L();
  return { maxUploadMB: Math.round(l.maxUploadBytes / MB), maxVideoSeconds: l.maxVideoSeconds, jobsPerIpPerDay: l.jobsPerIpPerDay, jobsPerDay: l.jobsPerDay };
}

// ---------- per-IP request rate ----------
const hits = new Map(); // ip → timestamps in the last minute
export function demoRateLimit(req, res, next) {
  if (!demoOn()) return next();
  const now = Date.now();
  // Reads (status polling, the live trace) get 5× the allowance of uploads and actions.
  const read = req.method === 'GET';
  const key = `${read ? 'r' : 'w'}:${req.ip}`;
  const list = (hits.get(key) || []).filter((t) => now - t < 60000);
  list.push(now);
  hits.set(key, list);
  if (hits.size > 20000) hits.clear();
  if (list.length > L().requestsPerIpPerMinute * (read ? 5 : 1)) {
    res.set('Retry-After', '60');
    return res.status(429).json({ error: 'Too many requests from your network. Please wait a minute.', code: 'demo_rate_limit' });
  }
  next();
}

// ---------- upload size and video length ----------
export class DemoLimitError extends Error {
  constructor(message, status = 413, code = 'demo_limit') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const sizeOf = (dir, f) => {
  try {
    return fs.statSync(path.join(dir, f.path)).size;
  } catch {
    return Number(f?.size) || 0;
  }
};

/**
 * Checks the files of an edit against the demo limits. `fresh` are the files just uploaded: when the edit is too big
 * or a video too long, those files are deleted and a DemoLimitError explains why. Does nothing when the demo is off.
 */
export async function checkDemoUpload(dir, files, fresh = []) {
  if (!demoOn()) return;
  const l = L();
  const all = [files.reference, ...(files.footage || [])].filter(Boolean);
  const drop = () => {
    for (const f of fresh) fs.rmSync(path.join(dir, f.path), { force: true });
  };
  const total = all.reduce((n, f) => n + sizeOf(dir, f), 0);
  if (total > l.maxUploadBytes) {
    drop();
    throw new DemoLimitError(`The public demo takes up to ${Math.round(l.maxUploadBytes / MB)} MB per edit in total. Use shorter or smaller clips.`, 413, 'demo_upload_size');
  }
  let footageSeconds = 0;
  for (const f of all) {
    const info = await probe(path.join(dir, f.path)).catch(() => null);
    const seconds = Number(info?.duration) || 0;
    if (seconds > l.maxVideoSeconds) {
      drop();
      throw new DemoLimitError(`The public demo takes videos up to ${l.maxVideoSeconds} seconds; “${f.name}” is ${Math.round(seconds)} s.`, 400, 'demo_video_length');
    }
    if (f !== files.reference) footageSeconds += seconds;
  }
  if (footageSeconds > l.maxVideoSeconds) {
    drop();
    throw new DemoLimitError(`The public demo takes up to ${l.maxVideoSeconds} seconds of footage per edit; these clips add up to ${Math.round(footageSeconds)} s.`, 400, 'demo_video_length');
  }
}

// ---------- daily edit caps ----------
const USAGE_FILE = path.join(DATA_DIR, 'demo-usage.json');
const today = () => new Date().toISOString().slice(0, 10);
let usage = { day: today(), total: 0, byIp: {} };
try {
  const saved = JSON.parse(fs.readFileSync(USAGE_FILE, 'utf8'));
  if (saved?.day === today()) usage = { day: saved.day, total: Number(saved.total) || 0, byIp: saved.byIp || {} };
} catch {
  /* first run */
}
function roll() {
  if (usage.day !== today()) usage = { day: today(), total: 0, byIp: {} };
}
function saveUsage() {
  try {
    fs.writeFileSync(USAGE_FILE, JSON.stringify(usage));
  } catch {
    /* best effort */
  }
}

/** Returns an error message when this IP (or the whole site) has used today's demo edits, else null. */
export function demoJobBlocked(ip) {
  if (!demoOn()) return null;
  roll();
  const l = L();
  if (usage.total >= l.jobsPerDay) return `The public demo has reached today’s limit of ${l.jobsPerDay} edits. Please come back tomorrow, or press “Replay a sample run” to see a full run.`;
  if ((usage.byIp[ip] || 0) >= l.jobsPerIpPerDay) return `You have used today’s ${l.jobsPerIpPerDay} demo edits from this network. Press “Replay a sample run” to see a full run.`;
  return null;
}

/** Counts one started edit for the daily caps. */
export function recordDemoJob(ip) {
  if (!demoOn()) return;
  roll();
  usage.total += 1;
  usage.byIp[ip] = (usage.byIp[ip] || 0) + 1;
  saveUsage();
}
