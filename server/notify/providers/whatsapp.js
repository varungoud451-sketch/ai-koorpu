// WhatsApp channel: the WhatsApp Cloud API (graph.facebook.com), or dry_run that prints instead of sending.
//   WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID      → mode "cloud" (real messages)
//   WHATSAPP_PROVIDER=dry_run (or no token)        → "dry_run" when asked for, else "none" (WhatsApp skipped)
// Tokens stay in the backend env only (agents never see WHATSAPP_* variables, see worker.js AGENT_HIDDEN_ENV).
import '../../config.js'; // loads .env first

const env = (k) => String(process.env[k] || '').trim();
const TOKEN = env('WHATSAPP_TOKEN');
const PHONE_ID = env('WHATSAPP_PHONE_NUMBER_ID');
// Tests point this at a local fake Graph API; anything else always goes to Meta.
const API = /^http:\/\/127\.0\.0\.1:\d+$/.test(env('WHATSAPP_API_BASE')) ? env('WHATSAPP_API_BASE') : 'https://graph.facebook.com/v21.0';
const wantDry = env('WHATSAPP_PROVIDER').toLowerCase() === 'dry_run';
const mode = wantDry ? 'dry_run' : TOKEN && PHONE_ID ? 'cloud' : 'none';

export const whatsappSettings = {
  appSecret: env('WHATSAPP_APP_SECRET'),
  verifyToken: env('WHATSAPP_VERIFY_TOKEN'),
  displayNumber: env('WHATSAPP_DISPLAY_NUMBER').replace(/[^\d]/g, ''), // digits only, for wa.me links
  template: env('WHATSAPP_TEMPLATE_EDIT_READY'), // approved template name (optional)
  templateLang: env('WHATSAPP_TEMPLATE_LANG') || 'en',
  // Welcome sent the moment a number is saved. "hello_world" is pre-approved on every WhatsApp Business account
  // (including Meta's free test number), so it works before any custom template is approved. "off" disables it.
  welcomeTemplate: env('WHATSAPP_TEMPLATE_WELCOME') || 'hello_world',
  welcomeLang: env('WHATSAPP_TEMPLATE_WELCOME_LANG') || 'en_US',
};

const digits = (to) => String(to).replace(/[^\d]/g, '');
const clip = (s, n) => String(s ?? '').slice(0, n);
export const dryRunLog = []; // last messages printed in dry_run (tests read it)

async function graph(method, pathPart, body) {
  const res = await fetch(`${API}/${pathPart}`, {
    method,
    headers: { Authorization: `Bearer ${TOKEN}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const j = await res.json().catch(() => ({}));
  // Never pass Meta's error text on verbatim: code only.
  if (!res.ok) throw Object.assign(new Error(`WhatsApp API error ${j?.error?.code || res.status}`), { code: `wa_${j?.error?.code || res.status}` });
  return j;
}

async function post(payload) {
  if (mode === 'dry_run') {
    dryRunLog.push(payload);
    if (dryRunLog.length > 50) dryRunLog.shift();
    if (!process.env.WHATSAPP_QUIET) console.log(`\n[whatsapp dry_run] ${JSON.stringify(payload)}\n`);
    return { dryRun: true, id: `dry.${Date.now()}` };
  }
  if (mode !== 'cloud') throw new Error('WhatsApp sending is not set up yet.');
  const r = await graph('POST', `${PHONE_ID}/messages`, { messaging_product: 'whatsapp', ...payload });
  return { id: r?.messages?.[0]?.id || null };
}

export const whatsappProvider = {
  channel: 'whatsapp',
  mode,
  configured: mode !== 'none',
  note: null,

  /** Free-form text (only inside the 24-hour window). message: { to (E.164), text } */
  send({ to, text }) {
    return post({ to: digits(to), type: 'text', text: { preview_url: true, body: clip(text, 4000) } });
  },

  /** Reply buttons (max 3, titles ≤ 20 characters). buttons: [{ id, title }] */
  sendButtons({ to, text, buttons }) {
    return post({
      to: digits(to),
      type: 'interactive',
      interactive: { type: 'button', body: { text: clip(text, 1024) }, action: { buttons: buttons.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: clip(b.id, 256), title: clip(b.title, 20) } })) } },
    });
  },

  /** An approved template (works outside the 24-hour window). params: body {{1}}, {{2}}… */
  sendTemplate({ to, name, lang, params = [] }) {
    return post({
      to: digits(to),
      type: 'template',
      template: { name, language: { code: lang }, components: params.length ? [{ type: 'body', parameters: params.map((p) => ({ type: 'text', text: clip(p, 500) })) }] : [] },
    });
  },

  /** Downloads an inbound media file (voice note). Returns a Buffer (max 16 MB). */
  async downloadMedia(mediaId) {
    if (mode !== 'cloud' && !(mode === 'dry_run' && TOKEN)) throw new Error('WhatsApp media download needs WHATSAPP_TOKEN.');
    if (!/^[\w.-]{1,128}$/.test(String(mediaId))) throw new Error('bad media id');
    const meta = await graph('GET', encodeURIComponent(mediaId));
    const url = String(meta?.url || '');
    // Meta's media URLs are on lookaside.fbsbx.com; tests use the local fake API.
    const host = (() => { try { return new URL(url).hostname; } catch { return ''; } })();
    if (!(/(^|\.)fbsbx\.com$|(^|\.)whatsapp\.net$|(^|\.)facebook\.com$/.test(host) || url.startsWith(`${API}/`))) throw new Error('unexpected media host');
    const res = await fetch(url, { headers: { Authorization: `Bearer ${TOKEN}` }, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`media download ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 16 * 1024 * 1024) throw new Error('voice note too large');
    return buf;
  },
};
