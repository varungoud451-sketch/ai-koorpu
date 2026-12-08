// Checks direct UPI payments: QR orders, UPI transaction ID (UTR) claims, the owner's review link and admin page,
// approving/rejecting, emails, and the HTTP routes. No money, no real emails. Run: node scripts/upi-payments-test.js
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0;
const check = (ok, label, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) fails++;
};
const errorCode = async (fn) => {
  try {
    await fn();
    return 'no error';
  } catch (err) {
    return err.code || err.status || 'error';
  }
};

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'koorpu-upi-'));
fs.mkdirSync(path.join(data, 'jobs'));
Object.assign(process.env, {
  DATA_DIR: data, AUTH_REQUIRED: 'true', FREE_EDITS: '3', RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '',
  UPI_ID: 'owner-2@ybl', UPI_NAME: 'AI Koorpu', PAYMENTS_EMAIL: 'owner@example.com', ADMIN_EMAILS: 'owner@example.com',
  EMAIL_PROVIDER: 'dry_run', SMTP_USER: '', SMTP_PASS: '', PUBLIC_URL: '',
});
const users = await import('../server/users.js');
const pay = await import('../server/payments.js');
const upi = await import('../server/upi.js');
const products = await import('../server/products.js');
const { emailProvider } = await import('../server/notify/providers/email.js');
const sent = [];
emailProvider.send = async (m) => {
  sent.push(m);
  return { dryRun: true };
};
const settle = () => new Promise((r) => setTimeout(r, 30));

// ---------- orders and the QR code ----------
check(pay.paymentsMode() === 'upi', 'without Razorpay keys, a UPI ID means UPI mode');
const alice = users.upsertGoogleUser({ sub: 'a1', email: 'alice@example.com', name: 'Alice', picture: '' });
const bob = users.upsertGoogleUser({ sub: 'b1', email: 'bob@example.com', name: 'Bob', picture: '' });
const guest = users.createGuestUser('g1');
check(await errorCode(() => upi.createUpiOrder(guest, 'feel_it')) === 'google_required', 'guests must sign in with Google to buy');
check(await errorCode(() => upi.createUpiOrder(alice, 'free_money')) !== 'no error', 'unknown product refused');
const o = await upi.createUpiOrder(alice, 'feel_it');
const uri = new URL(o.uri.replace('upi://', 'http://'));
check(o.amount === 25 && uri.searchParams.get('am') === '25.00' && uri.searchParams.get('pa') === 'owner-2@ybl' && uri.searchParams.get('cu') === 'INR',
  'the QR pays exactly ₹25 to the UPI ID, from the server price', o.uri);
check(uri.searchParams.get('tn').includes(o.ref) && /^AK[0-9A-F]{8}$/.test(o.ref), 'the payment note carries the order reference');
check(o.uri.includes('pn=AI%20Koorpu') && o.uri.includes('pa=owner-2@ybl'), 'the payee name is encoded and the UPI ID keeps its @');
check(/^[A-Za-z0-9 ]+$/.test(uri.searchParams.get('tn')), 'the payment note has only letters, numbers and spaces', uri.searchParams.get('tn'));
check(o.qr.startsWith('data:image/svg+xml;base64,') && Buffer.from(o.qr.split(',')[1], 'base64').toString().includes('<svg'), 'a QR code image comes with the order');
check(products.forSale('pro_year') && products.PRODUCTS.pro_year.amount === 4990, 'Pro yearly has its configured price (₹4,990)');

// ---------- claiming with the UPI transaction ID ----------
check(await errorCode(() => upi.claimUpiPayment(alice, { orderId: o.orderId, utr: '12345' })) === 'bad_utr', 'a short transaction ID is refused');
check(await errorCode(() => upi.claimUpiPayment(alice, { orderId: o.orderId, utr: 'abcdefghijkl' })) === 'bad_utr', 'letters are refused');
check(await errorCode(() => upi.claimUpiPayment(bob, { orderId: o.orderId, utr: '412345678901' })) === 403, 'someone else’s order cannot be claimed');
check(users.quotaFor(alice.id).limit === 3, 'nothing is added before the owner approves');
const claim = await upi.claimUpiPayment(alice, { orderId: o.orderId, utr: '4123 4567 8901' }, 'https://evil.example.com');
await settle();
check(claim.status === 'pending' && claim.utrEnd === '8901', 'a 12-digit ID (spaces allowed) is sent for checking');
check(users.quotaFor(alice.id).limit === 3, 'still nothing added while waiting');
check(await errorCode(() => upi.claimUpiPayment(alice, { orderId: o.orderId, utr: '412345678902' })) === 'already_claimed', 'an order can be claimed once');
check(await errorCode(() => upi.createUpiOrder(alice, 'feel_it')) === 'pending', 'no second Feel It order while one is waiting');
const bobOrder = await upi.createUpiOrder(bob, 'feel_it');
check(await errorCode(() => upi.claimUpiPayment(bob, { orderId: bobOrder.orderId, utr: '412345678901' })) === 'utr_used', 'the same transaction ID cannot be used twice');

// ---------- the owner's email and review link ----------
const mail = sent.find((m) => m.to === 'owner@example.com');
check(Boolean(mail) && mail.subject.includes('₹25') && mail.text.includes('412345678901'), 'the owner gets an email with the amount and UTR');
const link = mail?.text.match(/https?:\/\/\S+\/payment-review\/([\w-]+)/);
check(Boolean(link) && link[0].startsWith('http://localhost:'), 'the review link never uses an address someone typed in', link?.[0]);
const token = link?.[1];
const stored = fs.readFileSync(path.join(data, 'upi-payments.json'), 'utf8');
check(token && !stored.includes(token), 'the review link is stored only as a hash');
check(await errorCode(() => upi.reviewByToken('x'.repeat(32))) === 404, 'a made-up review link shows nothing');
const view = upi.reviewByToken(token);
check(view.utr === '412345678901' && view.buyer.email === 'alice@example.com' && view.status === 'pending', 'the review page shows the UTR and buyer');

// ---------- approving ----------
const approved = await upi.decideByToken(token, { action: 'approve' });
await settle();
let q = users.quotaFor(alice.id);
check(approved.status === 'approved' && q.limit === 6 && q.watermark === false, 'approving adds Feel It: 3 more edits without the watermark', `${q.left}/${q.limit}`);
await upi.decideByToken(token, { action: 'approve' });
check(users.quotaFor(alice.id).limit === 6, 'approving twice adds it only once');
check(await errorCode(() => upi.decideByToken(token, { action: 'reject' })) === 'decided', 'an approved payment cannot be rejected later');
check(sent.some((m) => m.to === 'alice@example.com' && m.subject.includes('active')), 'the buyer gets a confirmation email');
check(upi.listUpiClaims(alice.id)[0]?.status === 'approved', 'the buyer sees it approved in Settings');
check(await errorCode(() => upi.createUpiOrder(alice, 'feel_it')) === 'already_bought', 'Feel It can be bought once per account');

// ---------- rejecting (admin page) ----------
const carol = users.upsertGoogleUser({ sub: 'c1', email: 'carol@example.com', name: 'Carol', picture: '' });
const co = await upi.createUpiOrder(carol, 'feel_it');
await upi.claimUpiPayment(carol, { orderId: co.orderId, utr: '598765432101' });
check(upi.listAllClaims()[0]?.id === co.orderId, 'the owner page lists waiting payments first');
const rejected = await upi.decide(co.orderId, { action: 'reject', reason: 'not_received' });
await settle();
check(rejected.status === 'rejected' && users.quotaFor(carol.id).limit === 3, 'rejecting adds nothing');
check(sent.some((m) => m.to === 'carol@example.com' && m.text.includes('did not arrive')), 'the buyer is told why it was rejected');
const co2 = await upi.createUpiOrder(carol, 'feel_it');
check((await upi.claimUpiPayment(carol, { orderId: co2.orderId, utr: '598765432101' })).status === 'pending', 'a rejected transaction ID can be sent again (after a mix-up)');
check(upi.isPaymentsAdmin(users.getUser(users.upsertGoogleUser({ sub: 'o1', email: 'Owner@Example.com', name: 'Owner', picture: '' }).id)), 'the owner’s Google account is an admin');
check(!upi.isPaymentsAdmin(alice) && !upi.isPaymentsAdmin(guest), 'buyers and guests are not admins');
check(upi.linkBase('https://abc-def.trycloudflare.com') === 'https://abc-def.trycloudflare.com' && upi.linkBase('http://evil.com') === 'http://localhost:3000',
  'emailed links use only our own addresses');

// ---------- HTTP routes ----------
const port = 3995;
const child = spawn(process.execPath, ['server/index.js'], {
  cwd: root,
  env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: data, GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '', DEMO_MODE: 'true', SHEETS_WEBHOOK_URL: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let out = '';
child.stdout.on('data', (d) => (out += d));
child.stderr.on('data', (d) => (out += d));
for (let i = 0; i < 60 && !out.includes('running at'); i++) await new Promise((r) => setTimeout(r, 200));
const base = `http://127.0.0.1:${port}`;
const json = (p, opts = {}) => fetch(base + p, { redirect: 'manual', ...opts, headers: { 'Content-Type': 'application/json', Origin: base, ...(opts.headers || {}) } });
try {
  check(out.includes('Payments: UPI QR to owner-2@ybl'), 'start-up log says UPI payments are on');
  check((await (await json('/api/plans')).json()).payments === 'upi', '/api/plans reports UPI mode');
  check((await json('/payment-review/abcdefghijklmnopqrstuvwxyz')).status === 200, 'the review page loads without sign-in');
  check((await json('/api/payment-review/abcdefghijklmnopqrstuvwxyz')).status === 404, 'a wrong review link is refused');
  const r = await json(`/api/payment-review/${token}`);
  check(r.status === 200 && (await r.json()).payment.status === 'approved', 'the real review link works over HTTP');
  check((await json(`/api/payment-review/${token}`, { method: 'POST', headers: { Origin: 'https://evil.example.com' }, body: '{"action":"approve"}' })).status === 403,
    'approving from another site is blocked');
  check((await json('/api/admin/payments')).status === 401, 'the admin list needs sign-in');
  const g = await json('/auth/guest', { method: 'POST', body: '{}' });
  const cookie = (g.headers.get('set-cookie') || '').split(';')[0];
  check((await json('/api/admin/payments', { headers: { Cookie: cookie } })).status === 404, 'a guest cannot open the admin list');
  const go = await json('/api/payments/upi/order', { method: 'POST', headers: { Cookie: cookie }, body: '{"product":"feel_it"}' });
  check(go.status === 403 && (await go.json()).code === 'google_required', 'a guest is asked to sign in with Google to pay');
} finally {
  child.kill();
}

await new Promise((r) => setTimeout(r, 300));
fs.rmSync(data, { recursive: true, force: true, maxRetries: 3 });
console.log(fails ? `\n${fails} check(s) failed` : '\nAll UPI payment checks passed');
process.exit(fails ? 1 : 0);
