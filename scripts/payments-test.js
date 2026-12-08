// Checks edit credits, the watermark rule and Razorpay payments against a local fake Razorpay (no keys, no money).
// Run: node scripts/payments-test.js
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0;
const check = (ok, label, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) fails++;
};
const expectError = async (fn, code) => {
  try {
    await fn();
    return false;
  } catch (err) {
    return code ? err.code === code : true;
  }
};

// ---------- a fake Razorpay: orders and their payments ----------
const orders = new Map();
const fake = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const send = (code, data) => res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    if (!String(req.headers.authorization || '').startsWith('Basic ')) return send(401, { error: { description: 'no auth' } });
    if (req.method === 'POST' && req.url === '/orders') {
      const b = JSON.parse(body);
      const order = { id: `order_${crypto.randomBytes(7).toString('hex')}`, amount: b.amount, currency: b.currency, status: 'created', notes: b.notes };
      orders.set(order.id, { order, payments: [] });
      return send(200, order);
    }
    const m = req.url.match(/^\/orders\/(order_\w+)\/payments$/);
    if (req.method === 'GET' && m) return send(200, { items: orders.get(m[1])?.payments || [] });
    send(404, { error: { description: 'not found' } });
  });
});
await new Promise((r) => fake.listen(0, '127.0.0.1', r));

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'koorpu-pay-'));
fs.mkdirSync(path.join(data, 'jobs'));
Object.assign(process.env, {
  DATA_DIR: data, AUTH_REQUIRED: 'true', FREE_EDITS: '3',
  RAZORPAY_KEY_ID: 'rzp_test_fakekey123', RAZORPAY_KEY_SECRET: 'fake_secret_for_tests', RAZORPAY_API_BASE: `http://127.0.0.1:${fake.address().port}`,
});
const users = await import('../server/users.js');
const jobs = await import('../server/jobs.js');
const pay = await import('../server/payments.js');
const { planOf } = await import('../server/plans.js');
const sign = (o, p) => crypto.createHmac('sha256', 'fake_secret_for_tests').update(`${o}|${p}`).digest('hex');

let n = 0;
const startEdit = (userId, status = 'running') => {
  const id = `job-test-${String(++n).padStart(4, '0')}`;
  fs.mkdirSync(path.join(data, 'jobs', id));
  jobs.createJob(id, { reference: null, footage: [] }, status, {}, userId);
  const credit = users.assignCredit(userId, id);
  users.recordStartedJob(userId, id);
  return { id, ...credit };
};
const finish = (userId, id) => {
  jobs.updateJob(id, { status: 'done', version: 1 });
  users.recordCompletedEdit(userId, id);
};

try {
  // ---------- free credits ----------
  const alice = users.upsertGoogleUser({ sub: 'a1', email: 'alice@example.com', name: 'Alice', picture: '' });
  let q = users.quotaFor(alice.id);
  check(q.left === 3 && q.limit === 3 && q.watermark === true, 'a new account has 3 free edits with the watermark');
  const e1 = startEdit(alice.id);
  check(e1.watermark === true && e1.bucket === 'free', 'a free edit is marked for the watermark');
  finish(alice.id, e1.id);
  const failed = startEdit(alice.id);
  jobs.updateJob(failed.id, { status: 'error' });
  check(users.quotaFor(alice.id).left === 2, 'a failed edit does not use a credit', String(users.quotaFor(alice.id).left));

  // ---------- payments: order → checkout → verify ----------
  check(pay.paymentsMode() === 'test', 'rzp_test_ keys mean test mode');
  const guest = users.createGuestUser('g1');
  check(await expectError(() => pay.createOrder(guest, 'feel_it'), 'google_required'), 'guests must sign in with Google to buy');
  check(await expectError(() => pay.createOrder(alice, 'free_money')), 'unknown product refused');
  const o = await pay.createOrder(alice, 'feel_it');
  check(o.amount === 2500 && o.currency === 'INR' && o.keyId === 'rzp_test_fakekey123', 'Feel It order is ₹25 (2500 paise) from the server price', String(o.amount));
  check(!JSON.stringify(o).includes('fake_secret'), 'the secret key never goes to the browser');
  const payId = 'pay_TESTabc123456';
  check(await expectError(() => pay.verifyPayment(alice, { razorpay_order_id: o.orderId, razorpay_payment_id: payId, razorpay_signature: 'ab'.repeat(32) }), 'bad_signature'), 'a forged signature is refused');
  const bob = users.upsertGoogleUser({ sub: 'b1', email: 'bob@example.com', name: 'Bob', picture: '' });
  check(await expectError(() => pay.verifyPayment(bob, { razorpay_order_id: o.orderId, razorpay_payment_id: payId, razorpay_signature: sign(o.orderId, payId) })), 'someone else’s order cannot be claimed');
  check(users.quotaFor(alice.id).limit === 3, 'nothing is added before a valid payment');
  const v = pay.verifyPayment(alice, { razorpay_order_id: o.orderId, razorpay_payment_id: payId, razorpay_signature: sign(o.orderId, payId) });
  check(v.product === 'feel_it', 'a valid signature adds the purchase');
  pay.verifyPayment(alice, { razorpay_order_id: o.orderId, razorpay_payment_id: payId, razorpay_signature: sign(o.orderId, payId) });
  q = users.quotaFor(alice.id);
  check(q.limit === 6 && q.left === 5, 'verifying twice adds Feel It only once (3 + 3 edits)', `${q.left}/${q.limit}`);
  check(q.watermark === false, 'after Feel It the next edit has no watermark');
  check(await expectError(() => pay.createOrder(alice, 'feel_it'), 'already_bought'), 'Feel It can be bought once per account');

  // ---------- paid credits are used first, then free ----------
  const paidEdits = [startEdit(alice.id), startEdit(alice.id), startEdit(alice.id)];
  check(paidEdits.every((e) => e.watermark === false && e.bucket === payId), 'the next 3 edits use Feel It (no watermark)');
  paidEdits.forEach((e) => finish(alice.id, e.id));
  const back = startEdit(alice.id);
  check(back.watermark === true && back.bucket === 'free', 'when paid edits run out, free edits (watermarked) are used');
  check(users.assignCredit(alice.id, back.id).bucket === 'free', 'a job keeps its credit when asked again (retries)');

  // ---------- Pro and Creator open Razorpay (test mode) at the server's price ----------
  const erin = users.upsertGoogleUser({ sub: 'e1', email: 'erin@example.com', name: 'Erin', picture: '' });
  const proOrder = await pay.createOrder(erin, 'pro_month');
  check(proOrder.amount === 49900 && proOrder.keyId.startsWith('rzp_test_'), 'Pro order is ₹499 (49900 paise) with a test key', String(proOrder.amount));
  const creatorOrder = await pay.createOrder(erin, 'creator_year');
  check(creatorOrder.amount === 1499000, 'Creator yearly order is ₹14,990 from the server price', String(creatorOrder.amount));
  // Test mode only: a live key is refused, so no real money can be taken.
  const { config: cfg } = await import('../server/config.js');
  const testKey = cfg.razorpay.keyId;
  cfg.razorpay.keyId = 'rzp_live_fakekey123';
  check(pay.liveKeyRefused() && !pay.paymentsConfigured() && pay.paymentsMode() !== 'test', 'a live Razorpay key is refused (test mode only)');
  check(await expectError(() => pay.createOrder(erin, 'pro_month')), 'no order can be created with a live key');
  cfg.razorpay.keyId = testKey;
  check(pay.paymentsMode() === 'test', 'back to test mode with the test key');

  // ---------- window closed after paying: sync asks Razorpay ----------
  const o2 = await pay.createOrder(bob, 'feel_it');
  check(o2.amount === 2500, 'Feel It order for Bob is ₹25');
  check((await pay.syncOrders(bob)).length === 0, 'sync adds nothing while the order is unpaid');
  orders.get(o2.orderId).payments.push({ id: 'pay_SYNCED123456', status: 'captured', order_id: o2.orderId, amount: 2500, currency: 'INR' });
  check((await pay.syncOrders(bob)).join() === 'feel_it', 'sync adds a payment made before the window was closed');
  check((await pay.syncOrders(bob)).length === 0, 'sync does not add it twice');
  check(users.quotaFor(bob.id).limit === 6, 'the synced Feel It adds 3 edits');

  // ---------- a Pro purchase (granted directly, as after a verified payment) ----------
  users.grantPurchase(bob.id, { paymentId: 'pay_PROTEST12345', orderId: 'order_PROTEST', productId: 'pro_month', amount: 0 });
  q = users.quotaFor(bob.id);
  const proCredit = q.credits.find((c) => c.plan === 'pro');
  check(q.limit === 36 && proCredit?.expiresAt > Date.now() + 29 * 86400000, 'Pro adds 30 edits for 30 days', String(q.limit));
  check(planOf(users.getUser(bob.id)) === 'pro', 'the plan becomes Pro (unlocks Pro features)');

  // ---------- expiry ----------
  const bobUser = users.getUser(bob.id);
  bobUser.purchases.find((x) => x.plan === 'pro').expiresAt = Date.now() - 1000;
  q = users.quotaFor(bob.id);
  check(q.limit === 6 && planOf(bobUser) === 'free', 'an expired Pro month stops counting');

  // ---------- underpaid sync is ignored ----------
  const carol = users.upsertGoogleUser({ sub: 'c1', email: 'carol@example.com', name: 'Carol', picture: '' });
  const o3 = await pay.createOrder(carol, 'feel_it');
  orders.get(o3.orderId).payments.push({ id: 'pay_CHEAP1234567', status: 'captured', order_id: o3.orderId, amount: 100, currency: 'INR' });
  check((await pay.syncOrders(carol)).length === 0, 'a payment for the wrong amount is ignored');
  check(pay.signatureValid(o3.orderId, 'pay_X123456', 'zz') === false, 'malformed signatures are refused');
} finally {
  fake.close();
}

// ---------- watermark: clean copy kept, served file marked ----------
const sample = path.join(root, 'samples', 'clip1.mp4');
if (fs.existsSync(sample)) {
  const { applyWatermark, cleanSource, watermarkFilter } = await import('../server/watermark.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koorpu-wm-'));
  fs.copyFileSync(sample, path.join(dir, 'output_v1.mp4'));
  const before = fs.readFileSync(path.join(dir, 'output_v1.mp4'));
  await applyWatermark(dir, 1);
  check(fs.existsSync(path.join(dir, 'clean_v1.mp4')) && fs.readFileSync(path.join(dir, 'clean_v1.mp4')).equals(before), 'the clean render is kept privately');
  check(!fs.readFileSync(path.join(dir, 'output_v1.mp4')).equals(before), 'the served file is re-encoded with the watermark');
  check(cleanSource(dir, 1).endsWith('clean_v1.mp4'), 'revisions start from the clean copy');
  check(watermarkFilter().includes("text='AI Koorpu'"), 'the watermark says AI Koorpu');
  fs.rmSync(dir, { recursive: true, force: true });
} else {
  console.log('SKIP  watermark render (samples/clip1.mp4 missing; run node scripts/make-samples.js)');
}

fs.rmSync(data, { recursive: true, force: true, maxRetries: 3 });
console.log(fails ? `\n${fails} check(s) failed` : '\nAll payment and credit checks passed');
process.exit(fails ? 1 : 0);
