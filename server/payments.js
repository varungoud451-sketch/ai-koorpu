// Payments with Razorpay Standard Checkout (UPI QR, UPI apps, cards, netbanking, wallets).
// Flow: the server creates an order for a product (the price comes from server/products.js, never the browser) → the
// browser opens Razorpay's checkout → Razorpay returns { order_id, payment_id, signature } → the server checks the
// signature with the secret key and only then adds the purchase. If the window was closed after paying, /sync asks
// Razorpay about the user's recent orders and adds any that were paid. Orders are kept in DATA_DIR/payments.json.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, config } from './config.js';
import { PRODUCTS } from './products.js';
import { grantPurchase, hasPurchased } from './users.js';

const FILE = path.join(DATA_DIR, 'payments.json');
// Tests point this at a local fake Razorpay (only http://127.0.0.1 addresses are accepted for the override).
const API = /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.RAZORPAY_API_BASE || '') ? process.env.RAZORPAY_API_BASE : 'https://api.razorpay.com/v1';

// TEST MODE ONLY until the judges' demo: a live key (rzp_live_…) is ignored, so no real money can ever be taken.
export const liveKeyRefused = () => String(config.razorpay.keyId || '').startsWith('rzp_live_');
export const paymentsConfigured = () => Boolean(config.razorpay.keyId && config.razorpay.keySecret && !liveKeyRefused());
export const upiConfigured = () => Boolean(config.upi.id);
/** 'test' (Razorpay test keys only; live keys are refused), 'upi' (direct UPI QR, checked by the owner) or 'off' (Pricing shows a waitlist). */
export const paymentsMode = () => (paymentsConfigured()
  ? 'test'
  : upiConfigured() ? 'upi' : 'off');

export class PaymentError extends Error {
  constructor(message, status = 400, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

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

async function razorpay(method, url, body) {
  const auth = Buffer.from(`${config.razorpay.keyId}:${config.razorpay.keySecret}`).toString('base64');
  let res;
  try {
    res = await fetch(API + url, {
      method,
      headers: { Authorization: `Basic ${auth}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new PaymentError('Could not reach the payment service. Please try again.', 502);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.warn(`[payments] Razorpay ${method} ${url.split('?')[0]} failed: ${res.status} ${data?.error?.description || ''}`);
    throw new PaymentError(res.status === 401 ? 'Payments are not set up correctly yet.' : 'The payment service refused the request. Please try again.', 502);
  }
  return data;
}

// ---------- rate limit: 10 orders per user per hour ----------
const hits = new Map();
export function limited(userId) {
  const now = Date.now();
  const list = (hits.get(userId) || []).filter((t) => now - t < 3600000);
  list.push(now);
  hits.set(userId, list);
  if (hits.size > 5000) hits.clear();
  return list.length > 10;
}

export function checkBuyer(user, productId, enabled = paymentsConfigured()) {
  if (!enabled) throw new PaymentError('Payments are opening soon.', 503, 'payments_off');
  const product = PRODUCTS[productId];
  if (!product) throw new PaymentError('Please choose a plan.');
  if (!product.amount) throw new PaymentError(`${product.label} is not on sale yet. Join the waitlist and we'll tell you when it opens.`, 409, 'not_for_sale');
  if (!user || user.kind !== 'google') throw new PaymentError('Please sign in with Google to buy, so your purchase stays with your account.', 403, 'google_required');
  if (product.oncePerAccount && hasPurchased(user.id, productId)) throw new PaymentError(`${product.label} can be bought once per account. Pro gives you more edits.`, 409, 'already_bought');
  return product;
}

/** Creates a Razorpay order. Returns what the checkout needs (key id, order id, amount in paise). */
export async function createOrder(user, productId) {
  const product = checkBuyer(user, productId);
  if (limited(user.id)) throw new PaymentError('Too many payment attempts. Please wait a while and try again.', 429);
  const amount = product.amount * 100; // paise
  const order = await razorpay('POST', '/orders', {
    amount,
    currency: 'INR',
    receipt: `ak_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    notes: { product: productId, user: user.id.slice(0, 60) },
  });
  if (order.amount !== amount || order.currency !== 'INR') throw new PaymentError('The payment service returned a different amount. Nothing was charged.', 502);
  const list = load();
  list.push({ orderId: order.id, userId: user.id, product: productId, amount: product.amount, status: 'created', createdAt: Date.now() });
  save(list);
  return {
    keyId: config.razorpay.keyId,
    orderId: order.id,
    amount,
    currency: 'INR',
    name: 'AI Koorpu',
    description: product.label,
    prefill: { name: user.name || '', email: user.email || '' },
  };
}

const sign = (orderId, paymentId) => crypto.createHmac('sha256', config.razorpay.keySecret).update(`${orderId}|${paymentId}`).digest('hex');

/** True when Razorpay's signature for order|payment is valid (constant-time compare). */
export function signatureValid(orderId, paymentId, signature) {
  if (!paymentsConfigured() || typeof signature !== 'string' || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = Buffer.from(sign(orderId, paymentId), 'hex');
  const given = Buffer.from(signature, 'hex');
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

function markPaid(order, paymentId) {
  const purchase = grantPurchase(order.userId, { paymentId, orderId: order.orderId, productId: order.product, amount: order.amount });
  const list = load();
  const row = list.find((o) => o.orderId === order.orderId);
  if (row && row.status !== 'paid') {
    Object.assign(row, { status: 'paid', paymentId, paidAt: Date.now() });
    save(list);
    console.log(`[payments] ${order.product} paid (₹${order.amount}).`);
  }
  return purchase;
}

/** Called by the browser after checkout succeeds. Adds the purchase only for a valid signature on this user's order. */
export function verifyPayment(user, { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = {}) {
  if (!paymentsConfigured()) throw new PaymentError('Payments are opening soon.', 503, 'payments_off');
  if (typeof orderId !== 'string' || typeof paymentId !== 'string' || !/^order_\w{6,40}$/.test(orderId) || !/^pay_\w{6,40}$/.test(paymentId)) {
    throw new PaymentError('Payment details are missing.');
  }
  const order = load().find((o) => o.orderId === orderId);
  if (!order || order.userId !== user?.id) throw new PaymentError('This payment does not belong to your account.', 403);
  if (!signatureValid(orderId, paymentId, signature)) throw new PaymentError('We could not confirm this payment. If money was taken, it will be checked automatically.', 400, 'bad_signature');
  return { product: order.product, purchase: markPaid(order, paymentId) };
}

/**
 * Checks the user's unpaid orders from the last 2 days with Razorpay and adds any that were paid (for example when the
 * checkout window was closed right after paying). Returns the products that were added.
 */
export async function syncOrders(user) {
  if (!paymentsConfigured() || !user) return [];
  const since = Date.now() - 2 * 86400000;
  const pending = load().filter((o) => o.userId === user.id && o.status === 'created' && o.createdAt > since).slice(-5);
  const added = [];
  for (const order of pending) {
    try {
      const { items = [] } = await razorpay('GET', `/orders/${encodeURIComponent(order.orderId)}/payments`);
      const paid = items.find((p) => p.status === 'captured' && p.order_id === order.orderId && p.amount === order.amount * 100 && p.currency === 'INR');
      if (paid) {
        markPaid(order, paid.id);
        added.push(order.product);
      }
    } catch {
      // try again next time
    }
  }
  return added;
}

export const pendingOrders = (userId) => load().some((o) => o.userId === userId && o.status === 'created' && o.createdAt > Date.now() - 2 * 86400000);
