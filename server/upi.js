// Direct UPI payments: free, no payment company, no API keys.
// Flow: the buyer picks a plan → the server makes an order and a UPI QR code for the owner's UPI ID with the exact
// amount (the price comes from server/products.js) → the buyer pays with any UPI app and types the 12-digit UPI
// transaction ID (UTR) → the owner gets an email, checks their UPI app or bank, and approves or rejects with a private
// link (or on /admin/payments) → approving adds the purchase. A plain UPI QR can't confirm payments by itself, so
// nothing is added until the owner approves. Kept in DATA_DIR/upi-payments.json (git-ignored).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { DATA_DIR, config } from './config.js';
import { PRODUCTS } from './products.js';
import { grantPurchase, getUser } from './users.js';
import { checkBuyer, limited, upiConfigured, PaymentError } from './payments.js';
import { emailProvider } from './notify/providers/email.js';

const FILE = path.join(DATA_DIR, 'upi-payments.json');
const ORDER_TTL_MS = 2 * 86400000; // a QR can be claimed for 2 days
const REVIEW_TTL_MS = 30 * 86400000; // review links work for 30 days
const MAX_WAITING = 3; // claims waiting for the owner, per buyer
export const UTR_RE = /^\d{12}$/;

// ---------- storage ----------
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
  fs.writeFileSync(tmp, JSON.stringify(list.slice(-5000), null, 2));
  fs.renameSync(tmp, FILE);
}
const hash = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ---------- claim rate limit: 5 per buyer per hour ----------
const claimHits = new Map();
function claimLimited(userId) {
  const now = Date.now();
  const list = (claimHits.get(userId) || []).filter((t) => now - t < 3600000);
  list.push(now);
  claimHits.set(userId, list);
  if (claimHits.size > 5000) claimHits.clear();
  return list.length > 5;
}

/** The upi:// link inside the QR code: payee, exact amount, and a note with the order reference. */
export function upiUri({ amount, ref, label }) {
  // Plain letters and numbers in the note, and a literal "@" in the UPI ID: some UPI apps refuse anything else.
  const note = `${ref} AI Koorpu ${label}`.replace(/[^A-Za-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50);
  const q = new URLSearchParams({ pa: config.upi.id, pn: config.upi.name, am: amount.toFixed(2), cu: 'INR', tn: note });
  return `upi://pay?${q.toString().replace(/\+/g, '%20').replace(/%40/g, '@')}`;
}

/** Creates a UPI order and its QR code. Returns what the pay window shows. */
export async function createUpiOrder(user, productId) {
  const product = checkBuyer(user, productId, upiConfigured());
  const list = load();
  const mine = list.filter((o) => o.userId === user.id);
  if (product.oncePerAccount && mine.some((o) => o.product === productId && o.status === 'pending')) {
    throw new PaymentError(`Your ${product.label} payment is waiting for confirmation. Your edits unlock as soon as it is checked.`, 409, 'pending');
  }
  if (limited(user.id)) throw new PaymentError('Too many payment attempts. Please wait a while and try again.', 429);
  const ref = `AK${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const order = {
    id: `upi_${crypto.randomBytes(8).toString('hex')}`, ref, userId: user.id, product: productId, amount: product.amount,
    status: 'awaiting_utr', createdAt: Date.now(),
  };
  list.push(order);
  save(list);
  const uri = upiUri({ amount: product.amount, ref, label: product.label });
  const svg = await QRCode.toString(uri, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0b1220', light: '#ffffff' } });
  return {
    orderId: order.id, ref, product: productId, label: product.label, amount: product.amount,
    upiId: config.upi.id, payee: config.upi.name, uri, qr: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`,
  };
}

/** Only public addresses we serve ourselves go into emailed links (never a Host header someone typed). */
export function linkBase(requestBase = '') {
  if (config.publicUrl) return config.publicUrl;
  try {
    const u = new URL(requestBase);
    if (/^(localhost|127\.0\.0\.1)$/.test(u.hostname) || (u.protocol === 'https:' && /^[a-z0-9-]+\.trycloudflare\.com$/.test(u.hostname))) return u.origin;
  } catch {
    // fall through
  }
  return `http://localhost:${config.port}`;
}

function ownerEmail(order, buyer, url) {
  const product = PRODUCTS[order.product];
  const rows = [
    ['Plan', product?.label || order.product], ['Amount', `₹${order.amount}`], ['UPI transaction ID (UTR)', order.utr],
    ['Note in the payment', order.ref], ['Buyer', `${buyer?.name || ''} <${buyer?.email || 'unknown'}>`],
    ['Paid to', config.upi.id], ['Submitted', new Date(order.claimedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })],
  ];
  const text = [
    `Someone says they paid ₹${order.amount} for ${product?.label || order.product}.`, '',
    ...rows.map(([k, v]) => `${k}: ${v}`), '',
    `1. Open your UPI app or bank and look for ₹${order.amount} with UTR ${order.utr}.`,
    `2. Approve or reject it here: ${url}`, '',
    'Their edits unlock only when you approve. If the money did not arrive, reject it.',
  ].join('\n');
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;color:#0b1220">
<h2 style="margin:0 0 8px">New payment to check: ₹${esc(order.amount)}</h2>
<p style="color:#5b6472">Someone says they paid for <b>${esc(product?.label || order.product)}</b>. Check your UPI app or bank, then approve or reject.</p>
<table style="border-collapse:collapse;width:100%;font-size:14px;margin:16px 0">${rows.map(([k, v]) => `<tr><td style="padding:6px 0;color:#5b6472">${esc(k)}</td><td style="padding:6px 0;font-weight:bold">${esc(v)}</td></tr>`).join('')}</table>
<p><a href="${esc(url)}" style="display:inline-block;background:#ff6a2b;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:bold">Check and approve</a></p>
<p style="color:#8a919c;font-size:12px">Their edits unlock only when you approve. Don't forward this email: the button lets anyone approve this payment.</p></div>`;
  return { subject: `New payment to check: ${product?.label || order.product} ₹${order.amount}`, text, html };
}

function buyerEmail(order, approved, base) {
  const product = PRODUCTS[order.product];
  const label = product?.label || order.product;
  const text = approved
    ? `Your payment of ₹${order.amount} for ${label} is confirmed. ${product?.edits || ''} edits without the watermark are ready in your account.\n\nStart editing: ${base}/studio`
    : `We could not confirm your payment of ₹${order.amount} for ${label} (UTR ${order.utr}).${order.reason ? `\nReason: ${order.reason}` : ''}\n\nIf money left your account, reply to this email with a screenshot of the payment and we will sort it out.`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;color:#0b1220"><h2 style="margin:0 0 8px">${approved ? 'Payment confirmed 🎉' : 'We could not confirm your payment'}</h2>${text.split('\n').filter(Boolean).map((l) => `<p>${esc(l)}</p>`).join('')}</div>`;
  return { subject: approved ? `AI Koorpu: ${label} is active` : 'AI Koorpu: we could not confirm your payment', text, html };
}

async function send(to, message) {
  if (!to) return false;
  try {
    await Promise.race([emailProvider.send({ to, ...message }), new Promise((_, rej) => setTimeout(() => rej(new Error('timed out')), 30000))]);
    return true;
  } catch (err) {
    console.warn(`[upi] Email not sent: ${String(err?.code || err?.message || 'failed').slice(0, 80)}`);
    return false;
  }
}

/**
 * The buyer submits the UPI transaction ID for one of their orders. Emails the owner a private review link.
 * Returns the claim as the buyer sees it.
 */
export async function claimUpiPayment(user, { orderId, utr } = {}, requestBase = '') {
  if (!upiConfigured()) throw new PaymentError('Payments are opening soon.', 503, 'payments_off');
  const cleanUtr = String(utr ?? '').replace(/[\s-]/g, '');
  if (!UTR_RE.test(cleanUtr)) throw new PaymentError('Enter the 12-digit UPI transaction ID (UTR) from your payment app.', 400, 'bad_utr');
  if (typeof orderId !== 'string' || !/^upi_[a-f0-9]{16}$/.test(orderId)) throw new PaymentError('Payment details are missing.');
  if (claimLimited(user?.id)) throw new PaymentError('Too many attempts. Please wait a while and try again.', 429);
  const list = load();
  const order = list.find((o) => o.id === orderId);
  if (!order || order.userId !== user?.id) throw new PaymentError('This payment does not belong to your account.', 403);
  if (order.status !== 'awaiting_utr') throw new PaymentError('This payment was already submitted.', 409, 'already_claimed');
  if (Date.now() - order.createdAt > ORDER_TTL_MS) throw new PaymentError('This QR code has expired. Please start the payment again.', 410, 'expired');
  if (list.some((o) => o.utr === cleanUtr && o.status !== 'rejected')) throw new PaymentError('This transaction ID was already used for another payment.', 409, 'utr_used');
  if (list.filter((o) => o.userId === user.id && o.status === 'pending').length >= MAX_WAITING) {
    throw new PaymentError('You already have payments waiting for confirmation. Please wait until they are checked.', 429);
  }
  const token = crypto.randomBytes(24).toString('base64url');
  Object.assign(order, { status: 'pending', utr: cleanUtr, claimedAt: Date.now(), reviewHash: hash(token) });
  save(list);
  console.log(`[upi] Payment to check: ${order.product} (₹${order.amount}).`);
  const base = linkBase(requestBase);
  if (config.paymentsEmail) send(config.paymentsEmail, ownerEmail(order, getUser(order.userId), `${base}/payment-review/${token}`));
  else console.warn('[upi] No PAYMENTS_EMAIL or SMTP_USER set: check payments on /admin/payments.');
  return buyerView(order);
}

// ---------- what each side sees ----------
export const buyerView = (o) => ({
  id: o.id, product: o.product, label: PRODUCTS[o.product]?.label || o.product, amount: o.amount, status: o.status,
  utrEnd: o.utr ? o.utr.slice(-4) : null, claimedAt: o.claimedAt || null, decidedAt: o.decidedAt || null, reason: o.reason || null,
});
function ownerView(o) {
  const buyer = getUser(o.userId);
  return {
    ...buyerView(o), utr: o.utr, ref: o.ref, upiId: config.upi.id, createdAt: o.createdAt,
    buyer: { name: buyer?.name || '', email: buyer?.email || '' }, alreadyBought: o.status === 'pending' && PRODUCTS[o.product]?.oncePerAccount
      ? Boolean(buyer?.purchases?.some((p) => p.product === o.product)) : false,
  };
}

/** The buyer's submitted payments (newest first), for Settings and the pay window. */
export const listUpiClaims = (userId) => load().filter((o) => o.userId === userId && o.status !== 'awaiting_utr').reverse().slice(0, 10).map(buyerView);

/** All submitted payments for the owner's page: waiting ones first. */
export function listAllClaims() {
  const rank = { pending: 0, approved: 1, rejected: 2 };
  return load().filter((o) => o.status !== 'awaiting_utr').sort((a, b) => rank[a.status] - rank[b.status] || b.claimedAt - a.claimedAt).slice(0, 200).map(ownerView);
}

function findByToken(token) {
  if (typeof token !== 'string' || !/^[\w-]{20,64}$/.test(token)) return null;
  const h = hash(token);
  return load().find((o) => o.reviewHash && o.reviewHash.length === h.length && crypto.timingSafeEqual(Buffer.from(o.reviewHash), Buffer.from(h))) || null;
}

/** The review-link page: one payment, for whoever holds the emailed link. */
export function reviewByToken(token) {
  const o = findByToken(token);
  if (!o || Date.now() - (o.claimedAt || 0) > REVIEW_TTL_MS) throw new PaymentError('This link is not valid or has expired. Open Payments to check this payment.', 404);
  return ownerView(o);
}

const REASONS = { not_received: 'The payment did not arrive.', wrong_amount: 'The amount paid was different.', other: '' };

/** Approves or rejects one payment. Approving adds the purchase once (keyed by the UTR). */
export async function decide(orderId, { action, reason = '', note = '' } = {}) {
  if (!['approve', 'reject'].includes(action)) throw new PaymentError('Choose approve or reject.');
  const list = load();
  const o = list.find((x) => x.id === orderId);
  if (!o || o.status === 'awaiting_utr') throw new PaymentError('Payment not found.', 404);
  if (o.status !== 'pending') {
    if ((o.status === 'approved') === (action === 'approve')) return ownerView(o); // same decision twice: nothing to do
    throw new PaymentError(`This payment was already ${o.status}.`, 409, 'decided');
  }
  if (action === 'approve') {
    grantPurchase(o.userId, { paymentId: `upi_${o.utr}`, orderId: o.id, productId: o.product, amount: o.amount });
    Object.assign(o, { status: 'approved', decidedAt: Date.now() });
  } else {
    const text = String(note || '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').trim().slice(0, 200);
    Object.assign(o, { status: 'rejected', decidedAt: Date.now(), reason: (REASONS[reason] ?? '') || text || 'The payment could not be confirmed.' });
  }
  save(list);
  console.log(`[upi] ${o.product} (₹${o.amount}) ${o.status}.`);
  const buyer = getUser(o.userId);
  send(buyer?.email, buyerEmail(o, o.status === 'approved', linkBase()));
  return ownerView(o);
}

export async function decideByToken(token, body) {
  const o = reviewByToken(token);
  return decide(o.id, body);
}

/** Owner check for /admin/payments: a Google account listed in ADMIN_EMAILS (default: PAYMENTS_EMAIL / SMTP_USER). */
export const isPaymentsAdmin = (user) => Boolean(user && user.kind === 'google' && user.email && config.adminEmails.includes(String(user.email).toLowerCase()));
