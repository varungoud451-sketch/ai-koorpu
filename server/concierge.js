// The WhatsApp Concierge agent: tells the user on WhatsApp when an edit is ready, failed or needs approval, and takes
// their replies (buttons, text or voice notes) as commands: status, stop, approve, skip, or a revision.
//
// Rules it never breaks:
// - Only numbers that opted in (Settings or onboarding, with the consent box) ever get a message.
// - Free-form and button messages only inside WhatsApp's 24-hour window (last message FROM the user); outside it, the
//   approved "edit_ready" template for finished edits if configured, otherwise email instead.
// - Nothing here can fail a job: every send is wrapped, and the trace says which channel was used and why.
// - Incoming text is untrusted data: cleaned like editor notes and fenced before it reaches the revise prompt.
// - Webhook calls must carry a valid X-Hub-Signature-256 (HMAC-SHA256 of the raw body with the app secret).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config, DATA_DIR, editingDisabled } from './config.js';
import { getJob, updateJob, onStatusChange } from './jobs.js';
import * as A from './agents.js';
import { getUser, getWhatsApp, findUserByPhone, recordInbound, optOutWhatsApp, listUserJobs } from './users.js';
import { whatsappProvider, whatsappSettings } from './notify/providers/whatsapp.js';
import { emailProvider } from './notify/providers/email.js';
import { readyEmail, failedEmail } from './notify/templates.js';
import { createWatchToken, unsubTokenFor, isUnsubscribed } from './notify/store.js';
import { maskPhone } from './notify/validate.js';
import { cleanNote, fenceNote } from './notes.js';
import { answerApproval, cancelJob, startRevision } from './worker.js';
import { transcribeAudioFile } from './media.js';

export const WINDOW_MS = 24 * 60 * 60 * 1000;
const LIMITS = { inboundPerHour: 20, outboundPerHour: 30 };
const HOUR = 60 * 60 * 1000;

// ---------- small state file: seen message ids (dedupe) and per-number rate limits (numbers stored hashed) ----------
const FILE = path.join(DATA_DIR, 'whatsapp.json');
let state = { seen: {}, inbound: [], outbound: [] };
try {
  state = { ...state, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) };
} catch {
  /* first run */
}
function save() {
  const now = Date.now();
  for (const [id, at] of Object.entries(state.seen)) if (now - at > 3 * 86400000) delete state.seen[id];
  state.inbound = state.inbound.filter((x) => now - x.at < HOUR);
  state.outbound = state.outbound.filter((x) => now - x.at < HOUR);
  try {
    fs.writeFileSync(FILE, JSON.stringify(state));
  } catch {
    /* best effort */
  }
}
const numKey = (phone) => crypto.createHash('sha256').update(`wa:${phone}`).digest('hex').slice(0, 16);
function allow(list, phone, max) {
  const k = numKey(phone);
  const now = Date.now();
  if (state[list].filter((x) => x.n === k && now - x.at < HOUR).length >= max) return false;
  state[list].push({ n: k, at: now });
  save();
  return true;
}
/** Account deletion / number removed: forget rate-limit entries for this number. */
export function forgetNumber(phone) {
  if (!phone) return;
  const k = numKey(phone);
  state.inbound = state.inbound.filter((x) => x.n !== k);
  state.outbound = state.outbound.filter((x) => x.n !== k);
  save();
}
export function _resetConcierge() {
  state = { seen: {}, inbound: [], outbound: [] };
  save();
}

// ---------- webhook signature ----------
/** True when X-Hub-Signature-256 matches HMAC-SHA256(raw body, WHATSAPP_APP_SECRET). No secret = always false. */
export function verifySignature(rawBody, header, secret = whatsappSettings.appSecret) {
  if (!secret || typeof header !== 'string' || !header.startsWith('sha256=')) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const got = header.slice(7);
  if (!/^[a-f0-9]{64}$/i.test(got)) return false;
  return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(got, 'hex'));
}

// ---------- helpers ----------
const baseUrl = (job) => (config.publicUrl || job?.baseUrl || `http://localhost:${config.port}`).replace(/\/+$/, '');
const ago = (t) => {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};
export const insideWindow = (wa, now = Date.now()) => Boolean(wa.last_inbound_at && now - wa.last_inbound_at < WINDOW_MS);
const lane = (jobId, tool, input, output, status = 'ok') => {
  if (jobId && getJob(jobId)) A.trace(jobId, { agent: 'whatsapp', kind: 'message', tool, input, output, status });
};
const shortReason = (error) => {
  const s = String(error || '').split(/[.\n]/)[0].trim();
  return s && s.length <= 120 ? s : 'something went wrong while editing';
};
const QUESTIONS = {
  asset_download: (job) => `The editor wants to download ${job.pending?.requests || job.assetRequests?.length || 'a few'} free stock clip(s) or image(s) from the internet for your edit (medium risk).\nApprove = download the best match for each · Skip = use built-in graphics instead.`,
  plan_review: (job) => `Your edit plan is ready to review${job.pending?.summary ? `: ${String(job.pending.summary).slice(0, 300)}` : '.'}\nApprove = render it now · Skip = skip the review and render as planned.`,
  transcript_confirm: (job) => `The speech in ${job.pending?.clips?.length || 'some'} clip(s) was hard to hear, so captions may have mistakes.\nApprove = use the words as heard · Skip = keep the transcript as it is. (To correct words, use View details.)`,
};

/** Email instead of WhatsApp (outside the 24-hour window, or WhatsApp failed). Returns a short result. */
async function emailInstead(user, job, kind, ctx) {
  const to = user?.kind === 'google' ? user.email : '';
  if (!to) return 'no email address on the account';
  if (job?.notify?.email?.enabled && (kind === 'ready' || kind === 'failed')) return 'email already sent by the email notification';
  if (isUnsubscribed(to)) return 'email unsubscribed';
  const base = baseUrl(job);
  const unsubUrl = `${base}/unsubscribe/${unsubTokenFor(to)}`;
  let m;
  if (kind === 'ready') m = readyEmail({ watchUrl: ctx.watchUrl, unsubUrl, qualityScore: job?.quality?.score });
  else if (kind === 'failed') m = failedEmail({ studioUrl: `${base}/studio`, unsubUrl, reason: ctx.reason });
  else m = { subject: ctx.subject || 'AI Koorpu', text: `${ctx.text}\n\nUnsubscribe: ${unsubUrl}`, html: `<p>${String(ctx.text).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]).replace(/\n/g, '<br>')}</p><p><a href="${unsubUrl}">Unsubscribe</a></p>` };
  try {
    const r = await emailProvider.send({ to, ...m, headers: { 'List-Unsubscribe': `<${unsubUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
    return r?.dryRun ? 'email (dry run, printed)' : 'email sent';
  } catch {
    return 'email failed';
  }
}

/**
 * Sends one Concierge message to a user, choosing the channel. Never throws. Returns { channel, why }.
 * msg: { kind: 'ready'|'failed'|'approval'|'reply'|'test', text, buttons?, template?: [params], ctx (for email) }
 */
export async function deliver(userId, jobId, msg) {
  const label = { ready: 'Edit ready', failed: 'Edit failed', approval: 'Approval request', reply: 'Reply', test: 'Test message' }[msg.kind] || msg.kind;
  try {
    const user = getUser(userId);
    const wa = getWhatsApp(userId);
    const job = jobId ? getJob(jobId) : null;
    if (!wa.phone_e164) return { channel: 'none', why: 'no WhatsApp number saved' };
    const to = maskPhone(wa.phone_e164);
    const fallback = async (why) => {
      const r = msg.kind === 'reply' || msg.kind === 'test' ? 'not sent' : await emailInstead(user, job, msg.kind, msg.ctx || { text: msg.text });
      lane(jobId, `${label} → ${r.startsWith('email') ? 'email' : 'not sent'}`, `to ${to} · ${why}`, r, r.includes('failed') ? 'error' : 'ok');
      return { channel: r.startsWith('email') ? 'email' : 'none', why, result: r };
    };
    if (!wa.whatsapp_opt_in) return fallback('WhatsApp not opted in (or turned off with STOP)');
    if (!whatsappProvider.configured) return fallback('WhatsApp is not set up on this server');
    const inside = insideWindow(wa);
    if (!inside && !(msg.kind === 'ready' && whatsappSettings.template && msg.template)) {
      return fallback(wa.last_inbound_at ? `outside the 24-hour window (last message from you ${ago(wa.last_inbound_at)})${msg.kind === 'ready' ? ', no approved template set' : ''}` : 'no message from you yet (waiting for your "Hi")');
    }
    if (!allow('outbound', wa.phone_e164, LIMITS.outboundPerHour)) return fallback('too many WhatsApp messages to this number in the last hour');
    let r;
    let how;
    if (inside) {
      r = msg.buttons ? await whatsappProvider.sendButtons({ to: wa.phone_e164, text: msg.text, buttons: msg.buttons }) : await whatsappProvider.send({ to: wa.phone_e164, text: msg.text });
      how = `inside the 24-hour window (last message from you ${ago(wa.last_inbound_at)}), ${msg.buttons ? 'interactive buttons' : 'free-form text'}`;
    } else {
      r = await whatsappProvider.sendTemplate({ to: wa.phone_e164, name: whatsappSettings.template, lang: whatsappSettings.templateLang, params: msg.template });
      how = `outside the 24-hour window: approved template "${whatsappSettings.template}"`;
    }
    lane(jobId, `${label} → WhatsApp`, `to ${to} · ${how}`, r?.dryRun ? 'dry run (printed, not sent)' : 'sent');
    return { channel: 'whatsapp', why: how, dryRun: Boolean(r?.dryRun) };
  } catch (err) {
    console.warn(`[whatsapp] ${label} failed: ${String(err?.code || err?.message || err).slice(0, 80)}`);
    try {
      const user = getUser(userId);
      const r = msg.kind === 'reply' || msg.kind === 'test' ? 'not sent' : await emailInstead(user, jobId ? getJob(jobId) : null, msg.kind, msg.ctx || { text: msg.text });
      lane(jobId, `${label} → ${r.startsWith('email') ? 'email' : 'not sent'}`, `WhatsApp send failed (${String(err?.code || 'error').slice(0, 40)})`, r, 'error');
      return { channel: r.startsWith('email') ? 'email' : 'none', why: 'WhatsApp send failed', result: r };
    } catch {
      return { channel: 'none', why: 'WhatsApp send failed' };
    }
  }
}

// ---------- job events → messages ----------
function readyMessage(job) {
  const { token, exp } = createWatchToken(job.id);
  updateJob(job.id, { watchExp: Math.max(job.watchExp || 0, exp) });
  const watchUrl = `${baseUrl(job)}/v/${token}`;
  const score = job.quality?.score;
  const left = Math.max(0, config.maxRevisions - (job.revisions || 0));
  const text = [
    job.version > 1 ? `Your change is done: version ${job.version} of your AI Koorpu edit is ready 🎬` : 'Your AI Koorpu edit is ready 🎬',
    `Watch: ${watchUrl}`,
    score != null ? `Style Match Score: ${score}/100` : null,
    left ? `Reply here with any changes (for example "make the captions bigger"). ${left} revision${left === 1 ? '' : 's'} left.` : 'You have used all revisions for this edit.',
  ].filter(Boolean).join('\n');
  return { kind: 'ready', text, template: [watchUrl, score != null ? `${score}/100` : 'n/a'], ctx: { watchUrl } };
}

function failedMessage(job) {
  const reason = shortReason(job.error);
  return { kind: 'failed', text: `Sorry, your AI Koorpu edit did not finish: ${reason}.\nYour edit credit was refunded (failed edits never use one). You can retry it in the Studio: ${baseUrl(job)}/studio?job=${job.id}`, ctx: { reason } };
}

export function approvalMessage(job) {
  const kind = A.waitingFor(job.id) || job.pending?.kind || 'asset_download';
  const q = (QUESTIONS[kind] || QUESTIONS.asset_download)(job);
  const link = `${baseUrl(job)}/studio?job=${job.id}`;
  return {
    kind: 'approval',
    text: `AI Koorpu needs your OK to continue your edit.\n${q}\nDetails: ${link}\nNo answer in ${Math.round(config.approvalTimeoutMs / 60000)} min = Skip (the safe choice).`,
    buttons: [{ id: `wa:approve:${job.id}`, title: 'Approve' }, { id: `wa:skip:${job.id}`, title: 'Skip' }, { id: `wa:details:${job.id}`, title: 'View details' }],
    ctx: { subject: 'Your AI Koorpu edit needs your approval', text: `${q}\nOpen your edit to answer: ${link}` },
  };
}

onStatusChange((job, prev) => {
  if (!job.owner || job.owner === 'local') return;
  const go = (msg) => setImmediate(() => deliver(job.owner, job.id, typeof msg === 'function' ? msg() : msg));
  if (job.status === 'done' && prev !== 'done' && job.version === 1 && !job.revisions && !job.waReadySent) {
    updateJob(job.id, { waReadySent: true });
    go(() => readyMessage(getJob(job.id)));
  } else if (job.status === 'error' && prev !== 'error' && !job.version && !job.cancelled) {
    go(() => failedMessage(getJob(job.id)));
  } else if (job.status === 'awaiting_approval' && prev !== 'awaiting_approval') {
    // The pause is registered right after the status change: build the message on the next tick.
    go(() => approvalMessage(getJob(job.id)));
  }
});

// ---------- answering approvals ----------
/** Resolves the job's pending approval from WhatsApp. Returns a short text for the reply. */
export function resolveApproval(job, approve) {
  if (!job || job.status !== 'awaiting_approval') return 'There is nothing waiting for your approval right now.';
  const kind = A.waitingFor(job.id) || (job.assetRequests?.length ? 'asset_download' : null);
  let ok = false;
  if (kind === 'asset_download') {
    const selections = approve ? Object.fromEntries((job.assetOptions || []).map((o) => [o.request?.id, o.candidates?.length ? { candidate: 0 } : 'skip']).filter(([k]) => k)) : {};
    ok = answerApproval(job.id, approve, selections);
  } else if (kind === 'plan_review') {
    ok = A.answerWait(job.id, 'plan_review', { decision: 'approve', comment: '', summary: approve ? 'approved on WhatsApp' : 'review skipped on WhatsApp: rendering as planned', via: 'whatsapp' });
  } else if (kind === 'transcript_confirm') {
    ok = A.answerWait(job.id, 'transcript_confirm', { decision: approve ? 'confirm' : 'keep', edits: {}, summary: approve ? 'confirmed on WhatsApp' : 'kept as it is (WhatsApp)', via: 'whatsapp' });
  }
  if (!ok) return 'That approval was already answered or timed out.';
  A.logApproval({ jobId: job.id, action: kind, decision: approve ? 'approved' : 'skipped', by: 'you on WhatsApp', channel: 'whatsapp' });
  lane(job.id, 'Button answered', `${approve ? 'Approve' : 'Skip'} · ${kind.replace(/_/g, ' ')}`, 'Approval resolved from WhatsApp; the job continues');
  return approve ? 'Approved ✅ The edit continues.' : 'Skipped ✅ The edit continues without it.';
}

// ---------- inbound messages ----------
let transcribe = transcribeAudioFile;
/** Tests: replace the speech-to-text step. */
export const _setTranscriber = (fn) => {
  transcribe = fn;
};

function statusText(job) {
  if (!job) return 'You have no edits yet. Start one at the AI Koorpu Studio.';
  const running = job.team?.plan?.find((s) => s.status === 'running');
  const who = running ? `${A.AGENTS[running.agent]?.name || running.agent} is working on "${running.title}"` : null;
  const label = { queued: 'waiting in the queue', running: 'editing', awaiting_approval: 'waiting for your approval', done: `ready (version ${job.version || 1})`, error: 'stopped' }[job.status] || job.status;
  return [`Your latest edit is ${label}${job.progress != null && job.status === 'running' ? ` (${job.progress}%)` : ''}.`, who, job.status === 'awaiting_approval' ? 'Reply "approve" or "skip".' : null].filter(Boolean).join('\n');
}

const HELP = 'You can reply with:\n• status: where your edit is\n• stop: cancel the running edit\n• approve / skip: answer an approval\n• anything else: a change to your latest edit (text or voice note)\n• STOP (capitals): no more WhatsApp messages';

function ack(text) {
  if (/[ఀ-౿]/.test(text)) return 'సరే! మీ మార్పు చేస్తున్నాను. పూర్తయ్యాక ఇక్కడే లింక్ పంపుతాను.';
  if (/[ऀ-ॿ]/.test(text)) return 'ठीक है! आपका बदलाव कर रहा हूँ। पूरा होते ही यहीं लिंक भेजूँगा।';
  if (/[஀-௿]/.test(text)) return 'சரி! உங்கள் மாற்றத்தைச் செய்கிறேன். முடிந்ததும் இங்கே இணைப்பை அனுப்புகிறேன்.';
  return 'Got it! Working on your change now. I\'ll send the new link here when it\'s ready.';
}

async function revise(user, job, text) {
  if (editingDisabled) return 'Live editing is switched off on this demo server, so changes cannot be made here.';
  if (job && ['running', 'queued', 'awaiting_approval'].includes(job.status)) return 'I\'m still working on your edit. Reply "status" to see where it is.';
  if (!job || !job.version) return 'There is no finished edit to change yet. Wait for your edit to finish, then reply with changes.';
  if ((job.revisions || 0) >= config.maxRevisions) return `You've used all ${config.maxRevisions} revisions for this edit. Start a new edit in the Studio to keep going.`;
  const cleaned = cleanNote(text.slice(0, 500));
  if (cleaned.error || !cleaned.text) return 'Please send your change as a short message (up to 500 characters).';
  const message = fenceNote(cleaned.text);
  lane(job.id, 'Revision request received', `${[...message].length} characters from WhatsApp (untrusted data, cleaned and fenced like editor notes)`, `Sent to the Editor as revision ${(job.revisions || 0) + 1} of ${config.maxRevisions}`);
  startRevision(job.id, message)
    .then(() => deliver(user.id, job.id, readyMessage(getJob(job.id))))
    .catch((err) => deliver(user.id, job.id, { kind: 'reply', text: `Sorry, that change didn't work: ${shortReason(err.message)}. Your current version is unchanged.` }));
  return ack(cleaned.text);
}

/**
 * Handles one inbound WhatsApp message (already signature-checked). Returns what was done (for tests/logs).
 * msg: a Cloud API message object { id, from, timestamp, type, text|interactive|button|audio }
 */
export async function handleMessage(msg) {
  if (!msg?.id || !msg?.from) return { action: 'ignored', why: 'malformed' };
  if (state.seen[msg.id]) return { action: 'duplicate' };
  state.seen[msg.id] = Date.now();
  save();
  const phone = `+${String(msg.from).replace(/[^\d]/g, '')}`;
  if (!allow('inbound', phone, LIMITS.inboundPerHour)) {
    console.warn(`[whatsapp] rate limit: messages from ${maskPhone(phone)} ignored for now`);
    return { action: 'rate_limited' };
  }
  const user = findUserByPhone(phone);
  if (!user) {
    console.log(`[whatsapp] message from an unknown number ${maskPhone(phone)} ignored`);
    return { action: 'unknown_number' };
  }
  const wasVerified = Boolean(user.whatsapp_verified);
  recordInbound(user.id, Number(msg.timestamp) ? Number(msg.timestamp) * 1000 : Date.now());
  if (!user.whatsapp_opt_in) return { action: 'not_opted_in' }; // never message a number that has not opted in

  // What did they send?
  let text = '';
  let viaVoice = false;
  if (msg.type === 'text') text = String(msg.text?.body || '');
  else if (msg.type === 'interactive') text = String(msg.interactive?.button_reply?.id || msg.interactive?.list_reply?.id || '');
  else if (msg.type === 'button') text = String(msg.button?.payload || msg.button?.text || '');
  else if (msg.type === 'audio' || msg.type === 'voice') {
    viaVoice = true;
    try {
      const buf = await whatsappProvider.downloadMedia(msg.audio?.id || msg.voice?.id);
      const dir = fs.mkdtempSync(path.join(DATA_DIR, 'wa-voice-'));
      const file = path.join(dir, 'note.ogg');
      fs.writeFileSync(file, buf);
      try {
        text = await transcribe(file);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    } catch (err) {
      await deliver(user.id, null, { kind: 'reply', text: 'Sorry, I couldn\'t hear that voice note. Please type your message instead.' });
      return { action: 'voice_failed', why: String(err.message).slice(0, 80) };
    }
  } else {
    await deliver(user.id, null, { kind: 'reply', text: `I can read text and voice notes. ${HELP}` });
    return { action: 'unsupported' };
  }
  text = text.trim();
  const latest = listUserJobs(user.id)[0] || null;
  const reply = (t) => deliver(user.id, latest?.id || null, { kind: 'reply', text: t });

  // Opt-out first (WhatsApp convention: STOP in capitals). Confirm once, then stop sending.
  if (/^(STOP|UNSUBSCRIBE|STOP MESSAGES)$/.test(text) || /^(unsubscribe|stop messages|stop whatsapp)$/i.test(text)) {
    await reply('You won\'t get WhatsApp messages from AI Koorpu any more. You can turn them back on in Settings → Notifications.');
    optOutWhatsApp(user.id);
    A.logApproval({ action: 'notify_whatsapp', decision: 'opted out (STOP)', by: 'you on WhatsApp', channel: 'whatsapp' });
    return { action: 'opted_out' };
  }

  const button = text.match(/^wa:(approve|skip|details|test-approve|test-skip|test-details):([\w-]{1,80})$/);
  if (button) {
    const [, what, id] = button;
    if (what.startsWith('test-')) {
      await reply(`Test button "${what.slice(5)}" received ✅ Buttons work.`);
      return { action: 'test_button', what: what.slice(5) };
    }
    const job = getJob(id);
    if (!job || job.owner !== user.id) {
      await reply('That edit has expired.');
      return { action: 'unknown_job' };
    }
    if (what === 'details') {
      await deliver(user.id, job.id, { kind: 'reply', text: `Open your edit to see the details and answer there: ${baseUrl(job)}/studio?job=${job.id}` });
      return { action: 'details' };
    }
    const r = resolveApproval(job, what === 'approve');
    await deliver(user.id, job.id, { kind: 'reply', text: r });
    return { action: what, result: r };
  }

  const cmd = text.toLowerCase().replace(/[.!?\s]+$/g, '').trim();
  if (!wasVerified && /^(hi|hello|hey|hii|start|namaste|namaskaram)$/.test(cmd)) {
    await reply(`Hi! Your number is now verified ✅ AI Koorpu will message you here about your edits.\n${HELP}`);
    return { action: 'verified' };
  }
  if (/^(hi|hello|hey|hii|help|menu|start)$/.test(cmd)) {
    await reply(HELP);
    return { action: 'help' };
  }
  if (cmd === 'status') {
    await reply(statusText(latest));
    return { action: 'status' };
  }
  if (cmd === 'stop' || cmd === 'cancel') {
    if (latest && ['running', 'queued', 'awaiting_approval'].includes(latest.status) && cancelJob(latest.id)) {
      lane(latest.id, 'Stop command', 'from WhatsApp', 'Edit cancelled (cancelled edits never use a credit)');
      await reply('Stopped. Your edit was cancelled and did not use an edit credit.');
      return { action: 'cancelled' };
    }
    await reply('Nothing is running right now. (To stop WhatsApp messages, send STOP in capitals.)');
    return { action: 'nothing_to_stop' };
  }
  if (cmd === 'approve' || cmd === 'skip') {
    const r = resolveApproval(latest, cmd === 'approve');
    await reply(r);
    return { action: cmd, result: r };
  }
  // Anything else: a revision on the latest edit.
  const r = await revise(user, latest, text);
  await reply(viaVoice ? `🎙️ I heard: "${text.slice(0, 200)}"\n${r}` : r);
  return { action: 'revision', result: r };
}

/** A whole webhook body: every message in every change. Statuses (delivered/read) are ignored. */
export async function handleWebhook(body) {
  const results = [];
  for (const entry of body?.entry || []) {
    for (const change of entry?.changes || []) {
      for (const msg of change?.value?.messages || []) results.push(await handleMessage(msg).catch((err) => ({ action: 'error', why: String(err.message).slice(0, 80) })));
    }
  }
  return results;
}

// ---------- Welcome message, sent as soon as a number is saved ----------
// Business-started chats need an approved template (free text only works after the user writes to us), so the
// welcome is the welcome template; inside the 24-hour window it is a friendly free-form text instead.
// Never throws. Returns { sent, dryRun?, why }.
export async function sendWelcome(userId) {
  try {
    const wa = getWhatsApp(userId);
    if (!wa.phone_e164 || !wa.whatsapp_opt_in) return { sent: false, why: 'no number with consent' };
    if (!whatsappProvider.configured) return { sent: false, why: 'WhatsApp is not connected on this server yet' };
    const inside = insideWindow(wa);
    const tpl = whatsappSettings.welcomeTemplate;
    if (!inside && (!tpl || tpl === 'off')) return { sent: false, why: 'no welcome template set' };
    if (!allow('outbound', wa.phone_e164, LIMITS.outboundPerHour)) return { sent: false, why: 'too many messages to this number in the last hour' };
    const r = inside
      ? await whatsappProvider.send({ to: wa.phone_e164, text: 'Welcome to AI Koorpu 👋 You will get your edit updates here. Reply "help" to see what you can send.' })
      : await whatsappProvider.sendTemplate({ to: wa.phone_e164, name: tpl, lang: whatsappSettings.welcomeLang });
    const how = inside ? 'free-form text (inside the 24-hour window)' : `approved template "${tpl}"`;
    lane(null, 'Welcome → WhatsApp', `to ${maskPhone(wa.phone_e164)} · ${how}`, r?.dryRun ? 'dry run (printed, not sent)' : 'sent');
    return { sent: true, dryRun: Boolean(r?.dryRun), why: how };
  } catch (err) {
    const code = String(err?.code || err?.message || 'error').slice(0, 60);
    console.warn(`[whatsapp] welcome failed: ${code}`);
    // Meta error codes the owner can act on.
    const hint = {
      wa_190: 'the WhatsApp access token has expired',
      wa_131030: 'this number is not on the allowed list of the Meta test number',
      wa_133010: 'the WhatsApp sender number is not registered yet',
      wa_132001: 'the welcome template does not exist in this language',
    }[code];
    return { sent: false, why: hint || `WhatsApp send failed (${code})` };
  }
}

// ---------- "Send test notification" ----------
export async function sendTest(userId, kind) {
  if (kind === 'approval') {
    return deliver(userId, null, {
      kind: 'test',
      text: 'Test approval from AI Koorpu: this is what an approval request looks like. Tap a button to check that replies reach us.',
      buttons: [{ id: 'wa:test-approve:x', title: 'Approve' }, { id: 'wa:test-skip:x', title: 'Skip' }, { id: 'wa:test-details:x', title: 'View details' }],
    });
  }
  return deliver(userId, null, { kind: 'test', text: 'Test message from AI Koorpu ✅ WhatsApp updates work. Reply "help" to see what you can send.' });
}

export const conciergeStatus = () => ({
  mode: whatsappProvider.mode,
  displayNumber: whatsappSettings.displayNumber || null,
  webhook: Boolean(whatsappSettings.appSecret && whatsappSettings.verifyToken),
  template: whatsappSettings.template || null,
});
