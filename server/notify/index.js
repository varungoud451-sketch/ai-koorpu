// Job notifications: email and WhatsApp through one flow.
// When a first edit finishes (or fails), each enabled channel is tried on its own: one failing never blocks the
// other, and nothing here can fail the job. The result per channel (sent / failed / skipped) is stored on the job.
import { config } from '../config.js';
import { getJob, updateJob, onStatusChange } from '../jobs.js';
import { emailProvider } from './providers/email.js';
import { whatsappProvider } from './providers/whatsapp.js';
import { readyEmail, failedEmail, readyWhatsApp, failedWhatsApp } from './templates.js';
import { createWatchToken, unsubTokenFor, isUnsubscribed, withinRateLimit, recordSend, WATCH_TTL_MS } from './store.js';
import { maskEmail, maskPhone } from './validate.js';

const SEND_TIMEOUT_MS = 30000;
const providers = { email: emailProvider, whatsapp: whatsappProvider };

export function notifyStatusLine() {
  return `Email: ${emailProvider.mode}${emailProvider.note ? ` (${emailProvider.note})` : ''} · WhatsApp: ${whatsappProvider.mode === 'none' ? 'not set up' : whatsappProvider.mode}`;
}
export const channelModes = () => ({ email: emailProvider.mode, whatsapp: whatsappProvider.mode });

const withTimeout = (p) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timed out')), SEND_TIMEOUT_MS))]);
// Never echo provider errors verbatim (they can contain server replies); keep them short and credential-free.
const safeError = (err) => String(err?.code || err?.message || 'send failed').replace(/(pass(word)?|auth)[^\s]*\s*\S+/gi, '$1 ***').slice(0, 120);

function baseUrl(job) {
  return (config.publicUrl || job.baseUrl || `http://localhost:${config.port}`).replace(/\/+$/, '');
}

async function sendOne(channel, job, event, ctx) {
  const prefs = job.notify?.[channel];
  const provider = providers[channel];
  const to = channel === 'email' ? prefs?.address : prefs?.phone;
  const masked = to ? (channel === 'email' ? maskEmail(to) : maskPhone(to)) : null;
  const result = (status, detail) => ({ status, to: masked, detail: detail || null, at: Date.now() });

  if (!prefs?.enabled || !to) return result('skipped', 'turned off');
  if (channel === 'whatsapp' && !prefs.consent) return result('skipped', 'no consent');
  // WhatsApp now goes through the Concierge (server/concierge.js) to the account's verified number.
  if (channel === 'whatsapp') return result('skipped', 'sent by the WhatsApp Concierge');
  if (!provider.configured) return result('skipped', 'not set up yet');
  if (channel === 'email' && isUnsubscribed(to)) return result('skipped', 'unsubscribed');
  if (!withinRateLimit(job.owner || 'local', to)) return result('skipped', 'too many messages, try later');

  try {
    let message;
    if (channel === 'email') {
      const unsubUrl = `${ctx.base}/unsubscribe/${unsubTokenFor(to)}`;
      const m = event === 'ready'
        ? readyEmail({ watchUrl: ctx.watchUrl, unsubUrl, qualityScore: job.quality?.score })
        : failedEmail({ studioUrl: `${ctx.base}/studio`, unsubUrl, reason: ctx.reason });
      message = {
        to, ...m,
        // One-click unsubscribe for Gmail/Outlook (RFC 8058).
        headers: { 'List-Unsubscribe': `<${unsubUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
      };
    } else {
      message = { to, text: event === 'ready' ? readyWhatsApp({ watchUrl: ctx.watchUrl }) : failedWhatsApp({ studioUrl: `${ctx.base}/studio` }) };
    }
    const r = await withTimeout(provider.send(message));
    recordSend(job.owner || 'local', to, channel);
    return result('sent', r?.dryRun ? 'dry run (printed, not sent)' : null);
  } catch (err) {
    console.warn(`[notify] ${channel} for job ${job.id} failed: ${safeError(err)}`);
    return result('failed', safeError(err));
  }
}

/** Sends the "ready" or "failed" notifications for a job. Never throws. */
export async function notifyJob(jobId, event) {
  try {
    const job = getJob(jobId);
    if (!job) return null;
    const ctx = { base: baseUrl(job), reason: event === 'failed' ? shortReason(job.error) : null };
    const wantsAny = job.notify?.email?.enabled || job.notify?.whatsapp?.enabled;
    if (event === 'ready' && wantsAny) {
      const { token, exp } = createWatchToken(jobId);
      ctx.watchUrl = `${ctx.base}/v/${token}`;
      // Keep the result files for the life of the link (cleanup reads watchExp).
      updateJob(jobId, { watchExp: Math.max(job.watchExp || 0, exp) });
    }
    const [email, whatsapp] = await Promise.all(['email', 'whatsapp'].map((ch) =>
      sendOne(ch, getJob(jobId), event, ctx).catch((err) => ({ status: 'failed', detail: safeError(err), at: Date.now() }))));
    return updateJob(jobId, { notifications: { event, email, whatsapp } })?.notifications;
  } catch (err) {
    console.warn(`[notify] job ${jobId}: ${safeError(err)}`);
    return null;
  }
}

function shortReason(error) {
  const s = String(error || '').split(/[.\n]/)[0].trim();
  return s.length > 0 && s.length <= 120 ? s : null;
}

// Fire on the job's own status changes: first edit done, or first edit failed (not when the user cancelled).
onStatusChange((job, prev) => {
  if (job.status === 'done' && prev !== 'done' && job.version === 1 && !job.revisions && !job.readyNotified) {
    updateJob(job.id, { readyNotified: true });
    notifyJob(job.id, 'ready');
  } else if (job.status === 'error' && prev !== 'error' && !job.version && !job.cancelled) {
    notifyJob(job.id, 'failed');
  }
});

export { WATCH_TTL_MS };
