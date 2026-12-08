import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import { config, WEB_DIST, authEnabled, isProduction, demoMode, googleConfigured } from './config.js';
import { createJob, getJob, updateJob, getLogs, publicJob, jobDir, bus, normaliseOptions, forgetJob } from './jobs.js';
import { receiveUpload, UploadError } from './upload.js';
import { startEdit, startRevision, answerApproval, cancelJob, retryJob } from './worker.js';
import { configuredSources } from './assets.js';
import { getTrace, answerWait, waitingFor, logApproval } from './agents.js';
import { replayRoutes, replayAvailable } from './replay.js';
import { demoRateLimit, checkDemoUpload, DemoLimitError, demoJobBlocked, recordDemoJob, publicDemoLimits } from './demo.js';
import { startCleanup } from './cleanup.js';
import { attachUser, requireUser, requireQuota, sameOriginOnly, authRoutes, protectPages } from './auth.js';
import { assignCredit, recordStartedJob, listUserJobs, getNotifyPrefs, setNotifyPrefs, getStylePrefs, clearStylePrefs } from './users.js';
import { featureAccess, PLANS, requireEntitlement, planOf, realPlanOf, blockedFeature, upgradeRequired, entitlementsFor } from './plans.js';
import {
  GENERATED, MusicError, listTracks, publicTrack, countTracks, receiveTrack, trackFile, renameTrack, deleteTrack,
  generatedPreview, generatedList, parseMusicChoice, attachMusic, MAX_TRACK_BYTES,
} from './music.js';
import {
  SkillError, listSkills, publicSkill, countSkills, getSkill, receiveSkillForm, pickJobs, trainSkill, renameSkill, deleteSkill,
  attachSkill, skillDir, cleanBrand, cleanSkillNotes, BRAND_FONTS, MAX_EXAMPLES, MAX_EXAMPLE_BYTES,
} from './skills.js';
import { validateExport, exportInfo, startExport, getExport, exportFile, ExportError } from './export.js';
import { PLANS as PLAN_CONFIG } from '../src/config/plans.js';
import { setViewAs, listGoogleUsers } from './users.js';
import { cleanNote, STYLE_PREFS } from './notes.js';
import { notifyStatusLine, channelModes } from './notify/index.js';
import { readWatchToken, unsubscribe, resubscribe } from './notify/store.js';
import { cleanPrefs, maskEmail } from './notify/validate.js';
import { recordSignup, waitlistLimited, WAITLIST_PLANS, sheetsMode, syncSignups } from './signups.js';
import { publicShowcase, showcaseFile } from './showcase.js';
import { publicProducts, PLAN_LABELS } from './products.js';
import { createOrder, verifyPayment, syncOrders, paymentsConfigured, paymentsMode, liveKeyRefused, PaymentError } from './payments.js';
import { listPurchases, quotaFor, deleteUser, getUser } from './users.js';
import { removeUserMusic } from './music.js';
import { removeUserSkills } from './skills.js';
import { verifySignature, handleWebhook, sendTest, conciergeStatus, forgetNumber } from './concierge.js';
import { whatsappSettings } from './notify/providers/whatsapp.js';
import { getWhatsApp, setWhatsApp, removeWhatsApp, setWaOnboarded } from './users.js';
import { isE164, normalisePhone, maskPhone } from './notify/validate.js';
import { createUpiOrder, claimUpiPayment, listUpiClaims, listAllClaims, reviewByToken, decideByToken, decide, isPaymentsAdmin } from './upi.js';

const app = express();
app.set('trust proxy', true); // behind the host's HTTPS proxy
app.disable('x-powered-by');
// WhatsApp Cloud API webhook. Registered before the JSON parser: the signature covers the raw body.
// GET = Meta's one-time verification (hub.verify_token must match WHATSAPP_VERIFY_TOKEN).
app.get('/webhooks/whatsapp', (req, res) => {
  const ok = req.query['hub.mode'] === 'subscribe' && whatsappSettings.verifyToken && req.query['hub.verify_token'] === whatsappSettings.verifyToken;
  if (!ok) return res.sendStatus(403);
  res.type('text').send(String(req.query['hub.challenge'] || '').slice(0, 200));
});
// POST = messages. Every call must carry a valid X-Hub-Signature-256; Meta gets its 200 at once, the work runs after.
app.post('/webhooks/whatsapp', express.raw({ type: '*/*', limit: '1mb' }), (req, res) => {
  if (!Buffer.isBuffer(req.body) || !verifySignature(req.body, req.headers['x-hub-signature-256'])) {
    console.warn('[whatsapp] webhook call with a missing or bad signature refused');
    return res.sendStatus(401);
  }
  let body;
  try {
    body = JSON.parse(req.body.toString('utf8'));
  } catch {
    return res.sendStatus(400);
  }
  res.sendStatus(200);
  handleWebhook(body).catch(() => {});
});
app.use(express.json({ limit: '100kb' }));
app.use(attachUser);
app.use(sameOriginOnly);

// Liveness checks for the host (Fly, Render, Railway, Docker HEALTHCHECK). /api/health adds readiness details,
// without revealing any secret: only whether each piece is configured.
app.get('/health', (_req, res) => res.status(200).type('text').send('OK'));
app.get('/api/health', (_req, res) => res.json({
  ok: true,
  uptimeSeconds: Math.round(process.uptime()),
  agents: { mode: config.agentMode, anthropicKey: Boolean(process.env.ANTHROPIC_API_KEY), maxTurns: config.agents.maxTurns },
  speechToText: Boolean(config.whisperModel),
  publicDemo: Boolean(config.publicDemo),
}));
// Public demo: per-IP rate limit on the API (off unless PUBLIC_DEMO=true).
app.use('/api', demoRateLimit);
// The recorded sample run (public, read-only).
replayRoutes(app);

authRoutes(app);

// In production, never run open to the public: with sign-in switched off, uploads and edits are refused.
if (isProduction && !authEnabled) {
  app.use('/api', (req, res, next) =>
    req.path === '/config' ? next() : res.status(503).json({ error: 'Sign-in is not set up on this server yet. Please try again later.' }));
}

// ---------- public, token-based: the watch page and unsubscribe links from notification emails ----------
// The 128-bit random token is the only key; it expires after 48 hours. Rate-limited per IP to stop token guessing.
const tokenHits = new Map();
function tokenRateLimit(req, res, next) {
  const now = Date.now();
  const k = req.ip;
  const hits = (tokenHits.get(k) || []).filter((t) => now - t < 60000);
  hits.push(now);
  tokenHits.set(k, hits);
  if (tokenHits.size > 5000) tokenHits.clear();
  if (hits.length > 120) return res.status(429).json({ error: 'Too many requests. Please wait a minute.' });
  next();
}
function withWatch(req, res, next) {
  const w = readWatchToken(req.params.token);
  const job = w && getJob(w.jobId);
  if (!job || job.version < 1) return res.status(404).json({ error: 'This link has expired or is not valid.' });
  req.job = job;
  req.watch = w;
  next();
}
app.get('/api/watch/:token', tokenRateLimit, withWatch, (req, res) => {
  const { job, watch } = req;
  res.json({
    version: job.version,
    versions: Array.from({ length: job.version }, (_, i) => i + 1).filter((v) => fs.existsSync(path.join(jobDir(job.id), `output_v${v}.mp4`))),
    outputSeconds: job.outputSeconds || null,
    expiresAt: watch.exp,
    jobId: job.id, // lets "Request changes" open this job's chat after the owner signs in (the job stays owner-only)
    qualityScore: Number.isFinite(job.quality?.score) ? job.quality.score : null,
  });
});
app.get('/api/watch/:token/video', tokenRateLimit, withWatch, (req, res) => {
  const v = Number(req.query.v) || req.job.version;
  const file = path.join(jobDir(req.job.id), `output_v${v}.mp4`);
  if (!Number.isInteger(v) || v < 1 || v > req.job.version || !fs.existsSync(file)) return res.status(404).json({ error: 'Not found.' });
  res.set('Cache-Control', 'private, no-store');
  if (req.query.download) return res.download(file, `ai-koorpu-edit-v${v}.mp4`);
  res.sendFile(file);
});
function unsubscribePage(req, res) {
  const address = unsubscribe(req.params.token);
  const body = address
    ? `<h1>You're unsubscribed</h1><p>We won't email ${maskEmail(address)} about edits any more. You can turn emails back on in Settings → Notifications.</p>`
    : '<h1>Link not valid</h1><p>This unsubscribe link is not valid. You can turn emails off in Settings → Notifications.</p>';
  res.status(address ? 200 : 404).type('html').send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribe · AI Koorpu</title></head>
<body style="margin:0;background:#F7F4F0;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#0B1220"><main style="max-width:480px;margin:12vh auto;padding:32px;background:#fff;border:1px solid #ECE7E1;border-radius:16px">
${body}<p><a href="/" style="color:#2347FF;font-weight:600;text-decoration:none">Go to AI Koorpu</a></p></main></body></html>`);
}
app.get('/unsubscribe/:token', tokenRateLimit, unsubscribePage);
app.post('/unsubscribe/:token', tokenRateLimit, unsubscribePage); // one-click unsubscribe (List-Unsubscribe-Post)

// ---------- public: Showcase videos and the Pricing waitlist ----------
app.get('/api/showcase', (_req, res) => res.json({ videos: publicShowcase() }));
app.get('/showcase-media/:name', tokenRateLimit, (req, res) => {
  const file = showcaseFile(req.params.name);
  if (!file) return res.status(404).type('text').send('Not found');
  res.set('Cache-Control', 'public, max-age=3600');
  res.sendFile(file);
});
app.post('/api/waitlist', (req, res) => {
  if (waitlistLimited(req.ip)) return res.status(429).json({ error: 'Too many requests. Please try again later.' });
  const plan = String(req.body?.plan || '').toLowerCase();
  if (!WAITLIST_PLANS.includes(plan)) return res.status(400).json({ error: 'Please choose a plan.' });
  const result = recordSignup({ email: req.body?.email, name: req.body?.name, source: 'pricing-waitlist', plan, page: '/pricing' });
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ ok: true });
});

// Plans and prices for the Pricing page (public). `payments` is off until Razorpay keys are set.
app.get('/api/plans', (_req, res) => res.json({ products: publicProducts(), freeEdits: config.freeEdits, payments: paymentsMode() }));

// UPI payment review link from the owner's email (the long random link is the permission; approving needs a POST).
const reviewFail = (res, err) => {
  if (err instanceof PaymentError) return res.status(err.status).json({ error: err.message, code: err.code });
  console.error('[upi]', err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
};
const reviewHits = new Map();
const reviewLimited = (ip) => {
  const now = Date.now();
  const list = (reviewHits.get(ip) || []).filter((t) => now - t < 600000);
  list.push(now);
  reviewHits.set(ip, list);
  if (reviewHits.size > 5000) reviewHits.clear();
  return list.length > 60;
};
app.get('/api/payment-review/:token', (req, res) => {
  if (reviewLimited(req.ip)) return res.status(429).json({ error: 'Too many requests. Please try again later.' });
  res.set('Cache-Control', 'no-store');
  try {
    res.json({ payment: reviewByToken(req.params.token) });
  } catch (err) {
    reviewFail(res, err);
  }
});
app.post('/api/payment-review/:token', async (req, res) => {
  if (reviewLimited(req.ip)) return res.status(429).json({ error: 'Too many requests. Please try again later.' });
  try {
    res.json({ payment: await decideByToken(req.params.token, req.body || {}) });
  } catch (err) {
    reviewFail(res, err);
  }
});

// Everything below under /api needs a signed-in user (or the local user when login is off).
app.use('/api', (req, res, next) => (req.path === '/config' ? next() : requireUser(req, res, next)));

// ---------- notification defaults (Settings → Notifications) ----------
/**
 * Editing notes from a start request. Cleans them (plain text) and enforces the paid-only switch on the server:
 * returns the note text, or sends 400/402 and returns null.
 */
function notesFor(req, res, raw) {
  const { text, error } = cleanNote(raw);
  if (error) {
    res.status(400).json({ error });
    return null;
  }
  if (text) {
    const access = featureAccess(req.user, 'editing_notes');
    if (!access.allowed) {
      res.status(402).json({ error: `Notes for the editor are part of the ${PLANS[access.requiredPlan].label} plan.`, feature: 'editing_notes', requiredPlan: access.requiredPlan });
      return null;
    }
  }
  return text;
}

// Style memory: preferences remembered from earlier notes (fixed labels only, never personal data).
app.get('/api/settings/style', (req, res) => {
  res.json({ prefs: getStylePrefs(req.user.id).map((key) => ({ key, label: STYLE_PREFS[key] })).filter((p) => p.label) });
});
app.delete('/api/settings/style', (req, res) => {
  clearStylePrefs(req.user.id);
  res.json({ prefs: [] });
});

// Delete my account: HIGH risk. Needs { confirm: 'DELETE' } typed by the user; refused while an edit is working.
// Removes the account record, every job folder (uploads + results), the music library and Style Skills.
app.delete('/api/account', (req, res) => {
  const u = req.user;
  if (!u || u.id === 'local') return res.status(400).json({ error: 'There is no account to delete when sign-in is off.' });
  if (req.body?.confirm !== 'DELETE') {
    logApproval({ action: 'delete_account', decision: 'rejected', detail: 'confirmation not typed' });
    return res.status(400).json({ error: 'Type DELETE to confirm.' });
  }
  const record = getUser(u.id);
  const jobIds = record?.jobs || [];
  if (jobIds.some((id) => ['running', 'queued', 'awaiting_approval'].includes(getJob(id)?.status))) {
    return res.status(409).json({ error: 'An edit is still working. Cancel it or wait for it to finish, then try again.' });
  }
  for (const id of jobIds) {
    if (getJob(id)?.owner && getJob(id).owner !== u.id) continue;
    try {
      fs.rmSync(jobDir(id), { recursive: true, force: true });
    } catch {
      /* already gone */
    }
    forgetJob(id);
  }
  removeUserMusic(u.id);
  removeUserSkills(u.id);
  forgetNumber(getWhatsApp(u.id).phone_e164); // phone, consent and verification go with the account record
  deleteUser(u.id);
  logApproval({ action: 'delete_account', decision: 'approved', detail: `${u.kind || 'user'} account, ${jobIds.length} job folders removed` });
  res.set('Set-Cookie', `koorpu_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${isProduction ? '; Secure' : ''}`);
  res.json({ ok: true, removedJobs: jobIds.length });
});

// ---------- WhatsApp Concierge: the account's number (Google accounts only) ----------
const waLink = () => (whatsappSettings.displayNumber ? `https://wa.me/${whatsappSettings.displayNumber}?text=Hi` : null);
const waView = (userId) => {
  const w = getWhatsApp(userId);
  return { phone: w.phone_e164 ? maskPhone(w.phone_e164) : '', optIn: w.whatsapp_opt_in, verified: w.whatsapp_verified, consentAt: w.consent_at, lastInboundAt: w.last_inbound_at, onboarded: w.wa_onboarded, link: waLink(), concierge: conciergeStatus() };
};
const googleOnly = (req, res, next) => (req.user?.kind === 'google' ? next() : res.status(403).json({ error: 'WhatsApp updates need a Google account.' }));
app.get('/api/settings/whatsapp', googleOnly, (req, res) => res.json(waView(req.user.id)));
app.put('/api/settings/whatsapp', googleOnly, (req, res) => {
  const phone = normalisePhone(req.body?.phone);
  if (!isE164(phone)) return res.status(400).json({ error: 'Please enter your WhatsApp number with country code, e.g. +91 98765 43210.' });
  if (req.body?.consent !== true) return res.status(400).json({ error: 'Please tick the box to agree to WhatsApp messages about your edits.' });
  setWhatsApp(req.user.id, { phone, consent: true });
  logApproval({ action: 'notify_whatsapp', decision: 'consent given', detail: `WhatsApp updates to ${maskPhone(phone)}` });
  res.json(waView(req.user.id));
});
app.delete('/api/settings/whatsapp', googleOnly, (req, res) => {
  forgetNumber(getWhatsApp(req.user.id).phone_e164);
  removeWhatsApp(req.user.id);
  logApproval({ action: 'notify_whatsapp', decision: 'number removed' });
  res.json(waView(req.user.id));
});
app.post('/api/settings/whatsapp/skip', googleOnly, (req, res) => {
  setWaOnboarded(req.user.id, 'skipped');
  res.json(waView(req.user.id));
});
// "Send test notification": a plain message, or (kind: "approval") the Approve / Skip / View details buttons.
app.post('/api/settings/whatsapp/test', googleOnly, async (req, res) => {
  const r = await sendTest(req.user.id, req.body?.kind === 'approval' ? 'approval' : 'text');
  res.json(r);
});

app.get('/api/settings/notifications', (req, res) => {
  res.json({ prefs: getNotifyPrefs(req.user.id), accountEmail: req.user.kind === 'google' ? req.user.email || '' : '', guest: req.user.kind === 'guest', channels: channelModes() });
});
app.put('/api/settings/notifications', (req, res) => {
  const { value, error } = cleanPrefs(req.body || {}, { requireEmail: true });
  if (error) return res.status(400).json({ error });
  setNotifyPrefs(req.user.id, value);
  if (value.email.enabled && value.email.address) resubscribe(value.email.address);
  res.json({ prefs: getNotifyPrefs(req.user.id) });
});

/** The address links in emails should use: PUBLIC_URL, else the host the user is on (e.g. the tunnel URL). */
function requestBaseUrl(req) {
  if (config.publicUrl) return config.publicUrl;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  return /^[A-Za-z0-9.-]+(:\d+)?$/.test(host) && /^https?$/.test(proto) ? `${proto}://${host}` : null;
}

// Look up the job for any /api/jobs/:id route. Only its owner may see or change it.
function withJob(req, res, next) {
  const job = getJob(req.params.id);
  if (!job || (job.owner ? job.owner !== req.user.id : authEnabled)) return res.status(404).json({ error: 'Job not found. It may have expired.' });
  req.job = job;
  next();
}

// What the upload screen needs to know about this server.
app.get('/api/config', (_req, res) => {
  res.json({ assetSources: configuredSources(), speechToText: Boolean(config.whisperModel), authEnabled, authRequired: authEnabled, demoMode, googleConfigured, freeEdits: config.freeEdits, publicDemo: publicDemoLimits(), replay: replayAvailable() });
});

// Upload reference + footage, then queue the edit. Optional fields: outputLength, allowInternet.
app.post('/api/jobs', requireQuota, async (req, res) => {
  const blocked = demoJobBlocked(req.ip);
  if (blocked) return res.status(429).json({ error: blocked, code: 'demo_daily_limit' });
  const id = crypto.randomUUID();
  const dir = jobDir(id);
  fs.mkdirSync(dir, { recursive: true });
  try {
    const { fields, ...files } = await receiveUpload(req, dir);
    await checkDemoUpload(dir, files, [files.reference, ...files.footage].filter(Boolean));
    const notes = notesFor(req, res, fields.notes);
    if (notes === null) {
      fs.rm(dir, { recursive: true, force: true }, () => {});
      return;
    }
    createJob(id, files, 'queued', fields, req.user.id);
    if (notes) updateJob(id, { brief: { text: notes, checklist: null, review: null } });
    updateJob(id, { watermark: assignCredit(req.user.id, id).watermark });
    recordStartedJob(req.user.id, id);
    recordDemoJob(req.ip);
    startEdit(id);
    res.status(201).json({ jobId: id });
  } catch (err) {
    fs.rm(dir, { recursive: true, force: true }, () => {});
    const status = err instanceof UploadError || err instanceof DemoLimitError ? err.status : 500;
    if (status === 500) console.error(err);
    if (!res.headersSent) res.status(status).json({ error: err.message || 'Upload failed.' });
  }
});

// --- Step-by-step upload used by the web app: draft -> add files -> start ---

app.post('/api/drafts', requireQuota, (req, res) => {
  const id = crypto.randomUUID();
  fs.mkdirSync(jobDir(id), { recursive: true });
  res.status(201).json(publicJob(createJob(id, { reference: null, footage: [] }, 'draft', {}, req.user.id)));
});

// One or more files ("reference" replaces the current one, "footage" adds clips).
app.post('/api/drafts/:id/files', withJob, async (req, res) => {
  const { job } = req;
  if (job.status !== 'draft') return res.status(409).json({ error: 'This edit has already started.' });
  try {
    const files = await receiveUpload(req, jobDir(job.id), { existing: job.files, partial: true });
    // Re-read: another upload may have finished while this one streamed.
    const latest = getJob(job.id);
    const footage = [...latest.files.footage];
    for (const f of files.footage) if (!footage.some((x) => x.path === f.path)) footage.push(f);
    const reference = files.reference !== job.files.reference ? files.reference : latest.files.reference;
    const fresh = [files.reference !== job.files.reference ? files.reference : null, ...files.footage.filter((f) => !latest.files.footage.some((x) => x.path === f.path))].filter(Boolean);
    await checkDemoUpload(jobDir(job.id), { reference, footage }, fresh);
    res.json(publicJob(updateJob(job.id, { files: { reference, footage } })));
  } catch (err) {
    const status = err instanceof UploadError || err instanceof DemoLimitError ? err.status : 500;
    if (status === 500) console.error(err);
    if (!res.headersSent) res.status(status).json({ error: err.message || 'Upload failed.' });
  }
});

// Remove a file: /api/drafts/:id/files/reference or /api/drafts/:id/files/footage/2 (0-based).
app.delete('/api/drafts/:id/files/:field{/:index}', withJob, (req, res) => {
  const { job } = req;
  if (job.status !== 'draft') return res.status(409).json({ error: 'This edit has already started.' });
  const files = { reference: job.files.reference, footage: [...job.files.footage] };
  let removed;
  if (req.params.field === 'reference') {
    removed = files.reference;
    files.reference = null;
  } else if (req.params.field === 'footage' && req.params.index === undefined) {
    // No index: clear all footage (used when the user picks a different folder).
    removed = files.footage;
    files.footage = [];
  } else if (req.params.field === 'footage') {
    [removed] = files.footage.splice(Number(req.params.index), 1);
  }
  if (!removed) return res.status(404).json({ error: 'File not found.' });
  for (const f of [removed].flat()) fs.rm(path.join(jobDir(job.id), f.path), { force: true }, () => {});
  res.json(publicJob(updateJob(job.id, { files })));
});

app.post('/api/drafts/:id/start', withJob, requireQuota, (req, res) => {
  const { job } = req;
  if (job.status !== 'draft') return res.status(409).json({ error: 'This edit has already started.' });
  const blocked = demoJobBlocked(req.ip);
  if (blocked) return res.status(429).json({ error: blocked, code: 'demo_daily_limit' });
  // Style: the uploaded reference video, or one of the user's Style Skills (Creator; 402 otherwise).
  const useSkill = req.body?.style?.source === 'skill';
  if (!useSkill && !job.files.reference) return res.status(400).json({ error: 'Please add a reference video.' });
  if (!job.files.footage.length) return res.status(400).json({ error: 'Please add at least one raw footage clip.' });
  const notes = notesFor(req, res, req.body?.notes);
  if (notes === null) return;
  let skill = null;
  if (useSkill) {
    const block = blockedFeature(req.user, ['skills']);
    if (block) return upgradeRequired(res, block, `Style Skills are part of the ${block.requiredPlanLabel} plan. Upload a reference video instead.`);
    try {
      skill = attachSkill(job.id, req.user.id, String(req.body.style.skillId || ''));
    } catch (err) {
      if (err instanceof SkillError) return res.status(err.status).json({ error: err.message, code: err.code });
      throw err;
    }
  }
  updateJob(job.id, { skill });
  // Background music: none, generated (every plan) or one of the user's own tracks (Pro and Creator; 402 otherwise).
  let music = null;
  try {
    const choice = parseMusicChoice(req.body?.music);
    const block = blockedFeature(req.user, choice.features);
    if (block) return upgradeRequired(res, block, `Your own music is part of the ${block.requiredPlanLabel} plan. Choose generated music or no music.`);
    music = attachMusic(job.id, req.user.id, choice);
  } catch (err) {
    if (err instanceof MusicError) return res.status(err.status).json({ error: err.message, code: err.code });
    throw err;
  }
  updateJob(job.id, { music });
  // Notification choices for this edit (validated; the phone number is kept only with WhatsApp consent).
  let notify = null;
  if (req.body?.notify) {
    const { value, error } = cleanPrefs(req.body.notify, { requireEmail: true });
    if (error) return res.status(400).json({ error });
    notify = value;
    if (notify.email.enabled) resubscribe(notify.email.address);
    if (req.body.saveNotifyDefaults) setNotifyPrefs(req.user.id, notify);
  }
  updateJob(job.id, { status: 'queued', options: normaliseOptions(req.body || {}), notify, baseUrl: requestBaseUrl(req), brief: notes ? { text: notes, checklist: null, review: null } : null });
  updateJob(job.id, { watermark: assignCredit(req.user.id, job.id).watermark });
  recordStartedJob(req.user.id, job.id);
  // Sending email or WhatsApp is a medium-risk action: it needs the user's explicit consent (the Notify card ticks).
  if (notify?.email?.enabled) logApproval({ jobId: job.id, action: 'notify_email', decision: 'consent given', detail: `email to ${maskEmail(notify.email.address)} when the edit is ready` });
  if (notify?.whatsapp?.enabled) logApproval({ jobId: job.id, action: 'notify_whatsapp', decision: notify.whatsapp.consent ? 'consent given' : 'no consent: will not send', detail: 'WhatsApp message when the edit is ready' });
  recordDemoJob(req.ip);
  startEdit(job.id);
  res.json({ jobId: job.id });
});

// Stop a running first edit (e.g. when transcription looks stuck). Cancelled edits don't use up a free edit.
app.post('/api/jobs/:id/cancel', withJob, (req, res) => {
  if (!cancelJob(req.job.id)) return res.status(409).json({ error: 'This edit is not running.' });
  res.json({ ok: true });
});

// Start a failed (or stuck) first edit again. Uploads stay; clips already transcribed come from the cache.
// A failed edit didn't count against the free edits, so retrying one needs a free edit left.
app.post('/api/jobs/:id/retry', withJob, (req, res, next) => (req.job.status === 'error' ? requireQuota(req, res, next) : next()), (req, res) => {
  if (!retryJob(req.job.id)) return res.status(409).json({ error: 'This edit cannot be retried.' });
  res.json({ ok: true });
});

// The agent trace: every tool call, approval, fallback and replan of this job (also streamed as "trace" events).
app.get('/api/jobs/:id/trace', withJob, (req, res) => {
  res.json({ entries: getTrace(req.job.id) });
});

// "Review the plan before rendering": { decision: 'approve' | 'change' | 'cancel', comment }.
app.post('/api/jobs/:id/plan-review', withJob, (req, res) => {
  const decision = ['approve', 'change', 'cancel'].includes(req.body?.decision) ? req.body.decision : null;
  if (!decision) return res.status(400).json({ error: 'Choose approve, change or cancel.' });
  const cleaned = cleanNote(String(req.body?.comment || '').slice(0, 600));
  if (cleaned.error) return res.status(400).json({ error: cleaned.error });
  const comment = cleaned.text;
  if (decision === 'change' && !comment) return res.status(400).json({ error: 'Say what to change.' });
  if (waitingFor(req.job.id) !== 'plan_review') return res.status(409).json({ error: 'This edit is not waiting for a plan review.' });
  answerWait(req.job.id, 'plan_review', { decision, comment, summary: decision === 'change' ? 'changes requested' : decision === 'approve' ? 'approved' : 'cancelled' });
  res.json({ ok: true });
});

// "Needs your input": confirm (and optionally correct) a low-confidence transcript.
// { decision: 'confirm' | 'keep', edits: { [clipFile]: [{ s, text }] } }
app.post('/api/jobs/:id/transcript', withJob, (req, res) => {
  const decision = req.body?.decision === 'confirm' ? 'confirm' : 'keep';
  if (waitingFor(req.job.id) !== 'transcript_confirm') return res.status(409).json({ error: 'This edit is not waiting for a transcript check.' });
  const allowed = new Set((req.job.pending?.clips || []).map((c) => c.file));
  const edits = {};
  const raw = req.body?.edits && typeof req.body.edits === 'object' ? req.body.edits : {};
  for (const [file, lines] of Object.entries(raw)) {
    if (!allowed.has(file) || !Array.isArray(lines)) continue;
    edits[file] = lines.slice(0, 400).map((l) => ({ s: Number(l?.s), text: String(l?.text ?? '').slice(0, 300) })).filter((l) => Number.isFinite(l.s));
  }
  answerWait(req.job.id, 'transcript_confirm', { decision, edits, summary: decision === 'confirm' ? 'confirmed by you' : 'kept as it is' });
  res.json({ ok: true });
});

// The user's answer to the asset approval card:
// { approve: true | false, selections: { [requestId]: { candidate: 0-2 } | { url: "https://..." } | "skip" } }
app.post('/api/jobs/:id/assets', withJob, (req, res) => {
  const raw = req.body?.selections && typeof req.body.selections === 'object' ? req.body.selections : {};
  const selections = {};
  for (const [k, v] of Object.entries(raw).slice(0, 40)) {
    if (!/^[\w-]{1,40}$/.test(k)) continue;
    if (v && Number.isInteger(v.candidate) && v.candidate >= 0 && v.candidate < 3) selections[k] = { candidate: v.candidate };
    else if (v && typeof v.url === 'string' && /^https?:\/\//i.test(v.url.trim()) && v.url.length < 2000) selections[k] = { url: v.url.trim() };
    else selections[k] = 'skip';
  }
  const ok = answerApproval(req.job.id, req.body?.approve === true, selections);
  if (!ok) return res.status(409).json({ error: 'This edit is not waiting for an answer.' });
  res.json(publicJob(getJob(req.job.id)));
});

// Cached candidate thumbnails for the approval card.
app.get('/api/jobs/:id/thumbs/:name', withJob, (req, res) => {
  if (!/^[\w-]{1,60}\.jpg$/.test(req.params.name)) return res.status(400).end();
  const file = path.join(jobDir(req.job.id), 'assets', 'thumbs', req.params.name);
  if (!fs.existsSync(file)) return res.status(404).end();
  res.set('Content-Type', 'image/jpeg').sendFile(file);
});

// Credits for the assets used in the edit.
// ---------- exports: re-render a finished edit at the chosen settings, or export its captions ----------
// What each plan may export is in src/config/plans.js; requireEntitlement answers 402 (with the plan needed) otherwise.
const exportFail = (res, err) => {
  if (err instanceof ExportError) return res.status(err.status).json({ error: err.message, code: err.code });
  console.error('[export]', err);
  res.status(500).json({ error: 'The export failed. Please try again.' });
};
const parseExport = (req, res, next) => {
  try {
    req.exportReq = validateExport(req.body || {});
    next();
  } catch (err) {
    exportFail(res, err);
  }
};
app.get('/api/jobs/:id/export', withJob, (req, res) => res.json({ ...exportInfo(req.job, req.user), plan: planOf(req.user) }));
app.post('/api/jobs/:id/export', withJob, parseExport, requireEntitlement((req) => req.exportReq.features), (req, res) => {
  try {
    res.json(startExport(req.job, req.user, req.exportReq.settings));
  } catch (err) {
    exportFail(res, err);
  }
});
app.get('/api/jobs/:id/exports/:exportId', withJob, (req, res) => {
  const st = getExport(req.job.id, req.params.exportId);
  if (!st) return res.status(404).json({ error: 'Export not found. Please start it again.' });
  res.set('Cache-Control', 'no-store').json(st);
});
app.get('/api/jobs/:id/exports/:exportId/:index', withJob, (req, res) => {
  const f = /^[a-f0-9]{20}$/.test(req.params.exportId) ? exportFile(req.job.id, req.params.exportId, req.params.index) : null;
  if (!f) return res.status(404).json({ error: 'Export not found. Please start it again.' });
  res.download(f.file, f.name);
});

// ---------- My Music: private library of the user's own tracks + generated music ----------
const musicFail = (res, err) => {
  if (err instanceof MusicError) return res.status(err.status).json({ error: err.message, code: err.code });
  console.error('music error:', err);
  res.status(500).json({ error: 'Something went wrong with the music. Please try again.' });
};
async function musicState(user) {
  const m = entitlementsFor(user).music;
  const block = blockedFeature(user, ['music.upload']);
  return {
    tracks: listTracks(user.id).map(publicTrack),
    canUpload: !block,
    maxTracks: m.maxTracks,
    requiredPlan: block?.requiredPlan || null,
    maxBytes: MAX_TRACK_BYTES,
    formats: ['mp3', 'wav', 'm4a'],
    generated: await generatedList().catch(() => Object.values(GENERATED)),
  };
}
app.get('/api/music', async (req, res) => res.set('Cache-Control', 'no-store').json(await musicState(req.user)));
// Upload: plan check first (music.upload, then music.tracks:N for the Nth track), then size/type/rights in receiveTrack.
app.post('/api/music', requireEntitlement((req) => ['music.upload', `music.tracks:${countTracks(req.user.id) + 1}`]), async (req, res) => {
  const len = Number(req.headers['content-length'] || 0);
  if (len > MAX_TRACK_BYTES + 64 * 1024) return res.status(413).json({ error: 'This file is larger than 20 MB.', code: 'too_large' });
  try {
    const track = await receiveTrack(req, req.user.id);
    res.json({ track: publicTrack(track), ...(await musicState(req.user)) });
  } catch (err) {
    musicFail(res, err);
  }
});
app.get('/api/music/generated/:mood', (req, res) => {
  try {
    const file = generatedPreview(req.params.mood);
    if (!file) return res.status(404).json({ error: 'Not found.' });
    res.set('Cache-Control', 'private, max-age=86400').sendFile(file);
  } catch (err) {
    musicFail(res, err);
  }
});
// The owner's own file only (the library folder is per user; ids are random).
app.get('/api/music/:id/audio', (req, res) => {
  const f = trackFile(req.user.id, req.params.id);
  if (!f) return res.status(404).json({ error: 'Track not found.' });
  res.set('Cache-Control', 'private, no-store').sendFile(f.file);
});
app.patch('/api/music/:id', (req, res) => {
  try {
    res.json({ track: publicTrack(renameTrack(req.user.id, req.params.id, req.body?.name)) });
  } catch (err) {
    musicFail(res, err);
  }
});
app.delete('/api/music/:id', async (req, res) => {
  try {
    deleteTrack(req.user.id, req.params.id);
    res.json(await musicState(req.user));
  } catch (err) {
    musicFail(res, err);
  }
});

// ---------- Style Skills (Creator, at most 2): learned from the user's own videos/edits + brand kit ----------
const skillFail = (res, err) => {
  if (err instanceof SkillError) return res.status(err.status).json({ error: err.message, code: err.code });
  console.error('skill error:', err);
  res.status(500).json({ error: 'Something went wrong with the Style Skill. Please try again.' });
};
function skillsState(user) {
  const block = blockedFeature(user, ['skills']);
  return {
    skills: listSkills(user.id).map(publicSkill),
    canUse: !block,
    max: entitlementsFor(user).skills.max,
    requiredPlan: block?.requiredPlan || null,
    fonts: BRAND_FONTS,
    maxExamples: MAX_EXAMPLES,
    maxExampleBytes: MAX_EXAMPLE_BYTES,
  };
}
const tooBig = (req) => Number(req.headers['content-length'] || 0) > MAX_EXAMPLES * MAX_EXAMPLE_BYTES + 1024 * 1024;
app.get('/api/skills', (req, res) => res.set('Cache-Control', 'no-store').json(skillsState(req.user)));
// Train a new skill: plan check (skills), then the limit (Creator keeps 2), then the upload.
app.post('/api/skills', requireEntitlement('skills'), async (req, res) => {
  const max = entitlementsFor(req.user).skills.max;
  if (countSkills(req.user.id) >= max) {
    req.resume();
    return res.status(409).json({ error: `You can keep ${max} Style Skills. Delete one to train a new one.`, code: 'skill_limit', max });
  }
  if (tooBig(req)) return res.status(413).json({ error: 'The example videos are too large (200 MB each at most).', code: 'too_large' });
  const id = crypto.randomBytes(6).toString('hex');
  const dir = skillDir(req.user.id, id);
  try {
    const { fields, files } = await receiveSkillForm(req, dir);
    const jobs = pickJobs(req.user.id, fields.jobs);
    const skill = trainSkill(req.user, { newId: id, name: fields.name, brand: cleanBrand(fields.brand), notes: cleanSkillNotes(fields.notes), files, jobs });
    res.status(201).json({ skill: publicSkill(skill), ...skillsState(req.user) });
  } catch (err) {
    if (!getSkill(req.user.id, id)) fs.rmSync(dir, { recursive: true, force: true });
    skillFail(res, err);
  }
});
// Improve: more examples and/or a new brand kit or notes; the current profile is refined.
app.post('/api/skills/:id/improve', requireEntitlement('skills'), async (req, res) => {
  const s = getSkill(req.user.id, req.params.id);
  if (!s) {
    req.resume();
    return res.status(404).json({ error: 'Skill not found.' });
  }
  if (tooBig(req)) return res.status(413).json({ error: 'The example videos are too large (200 MB each at most).', code: 'too_large' });
  try {
    const { fields, files } = await receiveSkillForm(req, skillDir(req.user.id, s.id));
    const jobs = pickJobs(req.user.id, fields.jobs);
    const skill = trainSkill(req.user, {
      skillId: s.id, name: fields.name ?? s.name, files, jobs,
      brand: fields.brand != null ? cleanBrand(fields.brand) : undefined,
      notes: fields.notes != null ? cleanSkillNotes(fields.notes) : undefined,
    });
    res.json({ skill: publicSkill(skill), ...skillsState(req.user) });
  } catch (err) {
    fs.rmSync(path.join(skillDir(req.user.id, s.id), 'incoming'), { recursive: true, force: true });
    skillFail(res, err);
  }
});
app.patch('/api/skills/:id', (req, res) => {
  try {
    res.json({ skill: publicSkill(renameSkill(req.user.id, req.params.id, req.body?.name)) });
  } catch (err) {
    skillFail(res, err);
  }
});
app.delete('/api/skills/:id', (req, res) => {
  try {
    deleteSkill(req.user.id, req.params.id);
    res.json(skillsState(req.user));
  } catch (err) {
    skillFail(res, err);
  }
});

// ---------- demo mode: "View as plan" (Settings) so judges can try every plan without paying ----------
app.post('/api/demo/view-as', (req, res) => {
  if (!demoMode) return res.status(404).json({ error: 'Not found.' });
  if (!req.user || req.user.id === 'local') return res.status(400).json({ error: 'Sign in first.' });
  const plan = req.body?.plan == null || req.body.plan === '' ? null : String(req.body.plan);
  if (plan && !PLAN_CONFIG[plan]) return res.status(400).json({ error: 'Choose Free, Pro or Creator.' });
  const viewAs = setViewAs(req.user.id, plan);
  res.json({ viewAs, plan: planOf({ ...req.user, viewAs }), realPlan: realPlanOf(req.user) });
});

app.get('/api/jobs/:id/credits', withJob, (req, res) => {
  const file = path.join(jobDir(req.job.id), 'credits.txt');
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'No credits for this edit.' });
  res.download(file, 'ai-koorpu-credits.txt');
});

// The signed-in user's recent edits (My edits page).
// ---------- billing: edits left, purchases and Razorpay payments ----------
const billingState = (user) => ({
  payments: paymentsMode(),
  quota: quotaFor(user.id),
  upiClaims: listUpiClaims(user.id),
  isAdmin: isPaymentsAdmin(user),
  purchases: listPurchases(user.id).map(({ product, plan, edits, amount, startsAt, expiresAt, id }) => ({
    product, plan, planLabel: PLAN_LABELS[plan] || plan, edits, amount, startsAt, expiresAt, ref: `…${String(id).slice(-6)}`,
  })),
});
const paymentFail = (res, err) => {
  if (err instanceof PaymentError) return res.status(err.status).json({ error: err.message, code: err.code });
  console.error('[payments]', err);
  res.status(500).json({ error: 'Something went wrong with the payment. If money was taken, it will be checked automatically.' });
};
app.get('/api/billing', (req, res) => res.json(billingState(req.user)));
app.post('/api/payments/order', async (req, res) => {
  try {
    res.json(await createOrder(req.user, String(req.body?.product || '')));
  } catch (err) {
    paymentFail(res, err);
  }
});
app.post('/api/payments/verify', (req, res) => {
  try {
    const { product } = verifyPayment(req.user, req.body || {});
    res.json({ ok: true, product, ...billingState(req.user) });
  } catch (err) {
    paymentFail(res, err);
  }
});
// Direct UPI: QR for the order, then the buyer's UPI transaction ID; the owner approves (see server/upi.js).
app.post('/api/payments/upi/order', async (req, res) => {
  try {
    res.json(await createUpiOrder(req.user, String(req.body?.product || '')));
  } catch (err) {
    paymentFail(res, err);
  }
});
app.post('/api/payments/upi/claim', async (req, res) => {
  try {
    const claim = await claimUpiPayment(req.user, req.body || {}, `${req.protocol}://${req.get('host')}`);
    res.json({ ok: true, claim, ...billingState(req.user) });
  } catch (err) {
    paymentFail(res, err);
  }
});
// Owner's list of UPI payments (Google account in ADMIN_EMAILS).
const adminOnly = (req, res, next) => (isPaymentsAdmin(req.user) ? next() : res.status(404).json({ error: 'Not found.' }));
app.get('/api/admin/payments', adminOnly, (_req, res) => res.json({ payments: listAllClaims() }));
app.post('/api/admin/payments/:id', adminOnly, async (req, res) => {
  try {
    res.json({ payment: await decide(String(req.params.id), req.body || {}) });
  } catch (err) {
    reviewFail(res, err);
  }
});
app.post('/api/payments/sync', async (req, res) => {
  try {
    const added = paymentsConfigured() ? await syncOrders(req.user) : [];
    res.json({ added, ...billingState(req.user) });
  } catch (err) {
    paymentFail(res, err);
  }
});

app.get('/api/jobs', (req, res) => {
  res.json({ jobs: listUserJobs(req.user.id).map(publicJob) });
});

app.get('/api/jobs/:id', withJob, (req, res) => res.json(publicJob(req.job)));

// Server-Sent Events: replays recent log lines, then streams new ones and status changes.
app.get('/api/jobs/:id/events', withJob, (req, res) => {
  const { id } = req.job;
  // no-transform + X-Accel-Buffering: proxies and tunnels (e.g. the Cloudflare demo link) must not compress or hold
  // back the stream. The padding comment pushes the first bytes past any small proxy buffer.
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  res.write(`: ${' '.repeat(2048)}\n\n`);

  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  send('status', publicJob(req.job));
  for (const entry of getLogs(id)) send('log', entry);

  const onLog = (entry) => send('log', entry);
  const onStatus = (job) => send('status', job);
  const onTrace = (entry) => send('trace', entry);
  bus.on(`log:${id}`, onLog);
  bus.on(`status:${id}`, onStatus);
  bus.on(`trace:${id}`, onTrace);
  const ping = setInterval(() => res.write(': ping\n\n'), 20000);

  req.on('close', () => {
    clearInterval(ping);
    bus.off(`log:${id}`, onLog);
    bus.off(`status:${id}`, onStatus);
    bus.off(`trace:${id}`, onTrace);
  });
});

// Chat revision: Claude adjusts plan.json and re-renders. Waits until the new version is ready.
app.post('/api/jobs/:id/chat', withJob, async (req, res) => {
  const { job } = req;
  const message = String(req.body?.message || '').trim();
  if (!message) return res.status(400).json({ error: 'Please type what you would like to change.' });
  if (message.length > 500) return res.status(400).json({ error: 'Please keep your request under 500 characters.' });
  if (job.version < 1) return res.status(409).json({ error: 'Wait for the first edit to finish, then ask for changes.' });
  if (['running', 'queued', 'awaiting_approval'].includes(job.status)) return res.status(409).json({ error: 'I’m still working on the last change.' });
  if (job.revisions >= config.maxRevisions) {
    return res.status(429).json({ error: `You’ve used all ${config.maxRevisions} revisions for this edit. Start a new edit to keep going.` });
  }
  // A revision takes minutes. Send a byte every 20 s so hosting proxies don't close the idle connection;
  // leading whitespace is valid JSON, and errors are reported in the body ({ error }).
  req.setTimeout(0);
  res.status(200).type('application/json');
  res.flushHeaders();
  const beat = setInterval(() => res.write(' '), 20000);
  try {
    const result = await startRevision(job.id, message);
    res.end(JSON.stringify(result));
  } catch (err) {
    res.end(JSON.stringify({ error: `Sorry, that change didn’t work: ${err.message}` }));
  } finally {
    clearInterval(beat);
  }
});

// The finished edit. ?inline=1 streams it for a <video> tag; otherwise it downloads.
app.get('/api/jobs/:id/result', withJob, (req, res) => {
  const { job } = req;
  const version = Number(req.query.v) || job.version;
  const file = path.join(jobDir(job.id), `output_v${version}.mp4`);
  if (job.version < 1 || !fs.existsSync(file)) return res.status(404).json({ error: 'The edit is not ready yet.' });
  if (req.query.inline) return res.sendFile(file);
  res.download(file, `ai-koorpu-edit-v${version}.mp4`);
});

// The uploaded reference, for side-by-side playback.
app.get('/api/jobs/:id/reference', withJob, (req, res) => {
  if (!req.job.files.reference) return res.status(404).json({ error: 'This edit used a Style Skill, not a reference video.' });
  res.sendFile(path.join(jobDir(req.job.id), req.job.files.reference.path));
});

// App pages (/studio, /edits, /settings) need a signed-in user; others are public.
app.use(protectPages);

// Frontend build.
if (fs.existsSync(WEB_DIST)) {
  app.use(express.static(WEB_DIST));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(WEB_DIST, 'index.html')));
} else {
  app.get('/', (_req, res) => res.type('text').send('AI Koorpu API is running. The web app has not been built yet.'));
}

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

const server = app.listen(config.port, config.host, () => {
  console.log(`AI Koorpu running at http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`);
  console.log(`Claude Code: ${config.claudeBin}`);
  console.log(`Sign-in required: ${authEnabled ? 'yes' : 'no (single local user)'} · Google: ${googleConfigured ? `configured (redirect ${config.publicUrl || `http://localhost:${config.port}`}/auth/google/callback)` : 'not configured'} · Demo guests: ${demoMode ? 'on' : 'off'}`);
  console.log(`Notifications: ${notifyStatusLine()}`);
  { const c = conciergeStatus(); console.log(`WhatsApp Concierge: ${c.mode === 'none' ? 'not set up (needs WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID, or WHATSAPP_PROVIDER=dry_run)' : c.mode}${c.mode !== 'none' ? ` · webhook ${c.webhook ? 'ready' : 'needs WHATSAPP_APP_SECRET + WHATSAPP_VERIFY_TOKEN'} · template ${c.template || 'none (email outside 24 h)'}` : ''}`); }
  console.log(`Sign-up list: ${sheetsMode()}`);
  syncSignups(listGoogleUsers())
    .then((n) => n && console.log(`Sign-up list: ${n} earlier sign-up${n === 1 ? '' : 's'} sent to Google Sheets`))
    .catch(() => {});
  const payMode = paymentsMode();
  if (liveKeyRefused()) console.warn('WARNING: RAZORPAY_KEY_ID is a live key. Live payments are switched off: use an rzp_test_ key.');
  console.log(`Payments: ${payMode === 'off' ? 'not set up (Pricing shows a waitlist)' : payMode === 'upi' ? `UPI QR to ${config.upi.id} (you approve each payment${config.paymentsEmail ? ' from your email' : ' on /admin/payments'})` : `Razorpay (${payMode} mode)`}`);
  if (isProduction && !authEnabled) console.warn('WARNING: production with AUTH_REQUIRED off. The API is disabled until sign-in is turned on.');
  startCleanup();
});
// Long uploads (up to 1.2 GB) and long-running requests: no Node-side request timeout.
server.requestTimeout = 0;
server.headersTimeout = 120000;
