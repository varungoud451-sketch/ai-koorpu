// Validation and masking for notification addresses.

/** A practical email check (one @, a dot in the domain, no spaces), max 254 characters. */
export function isEmail(v) {
  const s = String(v ?? '').trim();
  return s.length <= 254 && /^[^\s@<>()[\]\\,;:"]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(s);
}

/** E.164 phone number: + then 8 to 15 digits, no leading zero. */
export const isE164 = (v) => /^\+[1-9]\d{7,14}$/.test(String(v ?? ''));

/** "+91 98765 43210" → "+919876543210" (spaces, dashes and brackets removed). */
export const normalisePhone = (v) => String(v ?? '').replace(/[\s()-]/g, '');

/** a***@gmail.com */
export function maskEmail(e) {
  const [user, domain] = String(e).split('@');
  return domain ? `${user.slice(0, 1)}***@${domain}` : '***';
}

/** +91******3210 */
export const maskPhone = (p) => String(p).replace(/^(\+\d{2})\d+(\d{4})$/, (_, a, b) => `${a}******${b}`);

/**
 * Cleans notification choices from the client. Returns { value, error }.
 * { email: { enabled, address }, whatsapp: { enabled, phone, consent } }
 * The phone number is kept only when WhatsApp is on AND consent is given.
 */
export function cleanPrefs(raw = {}, { requireEmail = true } = {}) {
  const email = { enabled: raw.email?.enabled !== false, address: String(raw.email?.address ?? '').trim().slice(0, 254) };
  if (email.enabled && requireEmail && !isEmail(email.address)) return { error: 'Please enter a valid email address, or turn off email.' };
  if (email.address && !isEmail(email.address)) return { error: 'Please enter a valid email address.' };
  const wantsWa = raw.whatsapp?.enabled === true;
  const whatsapp = { enabled: false, phone: '', consent: false, consentAt: null };
  if (wantsWa) {
    const phone = normalisePhone(raw.whatsapp?.phone);
    if (!isE164(phone)) return { error: 'Please enter your WhatsApp number with country code, e.g. +91 98765 43210.' };
    if (raw.whatsapp?.consent !== true) return { error: 'Please tick the box to agree to WhatsApp messages, or turn WhatsApp off.' };
    Object.assign(whatsapp, { enabled: true, phone, consent: true, consentAt: Number(raw.whatsapp?.consentAt) || Date.now() });
  }
  return { value: { email, whatsapp } };
}
