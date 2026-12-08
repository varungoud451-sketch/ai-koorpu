// Notification tests (dry_run, no network): validation, templates, the shared email + WhatsApp flow,
// independence of channels, rate limits, unsubscribe, failure email, watch tokens.
//   node scripts/notify-test.js            (writes test-output/email-ready.html and email-failed.html to look at)
//   node scripts/notify-test.js --send-to you@example.com   also sends one real email if SMTP_USER/SMTP_PASS are set
import fs from 'node:fs';
import path from 'node:path';

const DATA = path.resolve('test-output', 'notify-data');
fs.rmSync(DATA, { recursive: true, force: true });
fs.mkdirSync(DATA, { recursive: true });
process.env.DATA_DIR = DATA;
process.env.WHATSAPP_PROVIDER = 'dry_run';
const realSendTo = process.argv.includes('--send-to') ? process.argv[process.argv.indexOf('--send-to') + 1] : null;
// The checks always run in dry_run (instant, nothing leaves the PC); --send-to sends one real email at the end
// from a separate process that uses the real settings in .env.
const realProvider = process.env.EMAIL_PROVIDER;
process.env.EMAIL_PROVIDER = 'dry_run';

const { isEmail, isE164, cleanPrefs, maskEmail, maskPhone } = await import('../server/notify/validate.js');
const { readyEmail, failedEmail } = await import('../server/notify/templates.js');
const store = await import('../server/notify/store.js');
const { createJob, updateJob, getJob, jobDir } = await import('../server/jobs.js');
const { whatsappProvider } = await import('../server/notify/providers/whatsapp.js');
const { emailProvider } = await import('../server/notify/providers/email.js');
await import('../server/notify/index.js');

let failed = 0;
const check = (ok, name, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const quiet = async (fn) => {
  const log = console.log;
  console.log = () => {};
  try {
    return await fn();
  } finally {
    console.log = log;
  }
};

// --- validation ---
check(isEmail('a.b+c@gmail.com') && !isEmail('a@b') && !isEmail('a b@c.com') && !isEmail('x@y.com\nBcc: z@w.com'), 'email validation');
check(isE164('+919876543210') && !isE164('9876543210') && !isE164('+0123456789') && !isE164('+91 98765'), 'E.164 validation');
check(cleanPrefs({ email: { enabled: true, address: 'bad' } }).error, 'invalid email is refused');
check(cleanPrefs({ email: { enabled: false }, whatsapp: { enabled: true, phone: '+91 98765 43210', consent: false } }).error, 'WhatsApp without consent is refused');
const ok = cleanPrefs({ email: { enabled: true, address: 'me@example.com' }, whatsapp: { enabled: true, phone: '+91 98765-43210', consent: true } }).value;
check(ok?.whatsapp.phone === '+919876543210' && ok.whatsapp.consentAt > 0, 'phone normalised and consent time stored');
const off = cleanPrefs({ email: { enabled: true, address: 'me@example.com' }, whatsapp: { enabled: false, phone: '+919876543210', consent: true } }).value;
check(off.whatsapp.phone === '', 'phone not stored when WhatsApp is off');
check(maskEmail('alice@gmail.com') === 'a***@gmail.com' && maskPhone('+919876543210') === '+91******3210', 'masking');

// --- templates ---
const r = readyEmail({ watchUrl: 'https://x.test/v/TOKEN', unsubUrl: 'https://x.test/unsubscribe/U', qualityScore: 87.4 });
check(r.subject === 'Your AI Koorpu edit is ready', 'ready subject');
check(r.html.includes('Watch your edit') && r.html.includes('Request changes') && r.html.includes('/unsubscribe/U') && r.html.includes('87/100') && r.html.includes('48 hours'), 'ready HTML has button, changes link, score, expiry, unsubscribe');
check(r.html.includes('role="presentation"') && !/<style[^>]*>(?![\s\S]*mso)/.test(r.html.replace(/<!--\[if mso\]>[\s\S]*?<!\[endif\]-->/g, '')), 'table layout, inline CSS only');
check(r.text.includes('https://x.test/v/TOKEN') && r.text.includes('Unsubscribe: https://x.test/unsubscribe/U'), 'plain-text version');
const r2 = readyEmail({ watchUrl: 'https://x.test/v/T', unsubUrl: 'u' });
check(!r2.html.includes('Quality report'), 'no score line when there is no quality report');
const f = failedEmail({ studioUrl: 'https://x.test/studio', unsubUrl: 'u', reason: '<script>x</script>' });
check(f.html.includes('refunded automatically') && !f.html.includes('<script>'), 'failure email: refund note, escaped reason');
fs.mkdirSync('test-output', { recursive: true });
fs.writeFileSync('test-output/email-ready.html', r.html);
fs.writeFileSync('test-output/email-failed.html', f.html);

// --- flow ---
function makeJob(id, notify) {
  fs.mkdirSync(jobDir(id), { recursive: true });
  fs.writeFileSync(path.join(jobDir(id), 'output_v1.mp4'), 'x');
  createJob(id, { reference: { path: 'reference.mp4' }, footage: [] }, 'running', {}, 'google:test');
  updateJob(id, { notify, baseUrl: 'https://demo.test' });
}
const prefs = { email: { enabled: true, address: 'alice@example.com' }, whatsapp: { enabled: true, phone: '+919876543210', consent: true } };

// 1. Done → email + WhatsApp sent (dry run), watch link valid for 48 h.
makeJob('job-ready-1', prefs);
await quiet(async () => {
  updateJob('job-ready-1', { status: 'done', version: 1 });
  await wait(300);
});
let n = getJob('job-ready-1').notifications;
check(n?.event === 'ready' && n.email.status === 'sent' && n.email.to === 'a***@example.com', 'email sent on done', JSON.stringify(n?.email));
check(n?.whatsapp.status === 'skipped' && n?.whatsapp.detail === 'sent by the WhatsApp Concierge', 'WhatsApp on done is left to the Concierge (scripts/whatsapp-test.js)', JSON.stringify(n?.whatsapp));
const exp = getJob('job-ready-1').watchExp;
check(exp - Date.now() > 47.9 * 3600e3 && exp - Date.now() <= 48 * 3600e3, 'watch link expires in 48 h; retention follows it');
// A revision finishing later does not email again.
await quiet(async () => {
  updateJob('job-ready-1', { status: 'running' });
  updateJob('job-ready-1', { status: 'done', version: 2, revisions: 1 });
  await wait(200);
});
check(getJob('job-ready-1').notifications.email.at === n.email.at, 'revisions do not send another email');

// 2. WhatsApp failing never blocks email (and the job stays done).
const realWa = whatsappProvider.send;
whatsappProvider.send = async () => { throw new Error('provider down'); };
makeJob('job-ready-2', prefs);
await quiet(async () => {
  updateJob('job-ready-2', { status: 'done', version: 1 });
  await wait(300);
});
n = getJob('job-ready-2').notifications;
check(n.email.status === 'sent' && n?.whatsapp.detail === 'sent by the WhatsApp Concierge' && getJob('job-ready-2').status === 'done', 'email still sends and the job finishes while WhatsApp goes through the Concierge', JSON.stringify(n));
whatsappProvider.send = realWa;
// And email failing never blocks WhatsApp.
const realEmail = emailProvider.send;
emailProvider.send = async () => { throw Object.assign(new Error('Invalid login: 535 password=hunter2'), {}); };
makeJob('job-ready-3', prefs);
await quiet(async () => {
  updateJob('job-ready-3', { status: 'done', version: 1 });
  await wait(300);
});
n = getJob('job-ready-3').notifications;
check(n.email.status === 'failed' && n?.whatsapp.detail === 'sent by the WhatsApp Concierge', 'email failing does not affect the WhatsApp Concierge path');
check(!JSON.stringify(n).includes('hunter2'), 'provider error text never leaks a password', n.email.detail);
emailProvider.send = realEmail;

// 3. Off / no consent → skipped.
makeJob('job-off-1', { email: { enabled: false, address: '' }, whatsapp: { enabled: false, phone: '', consent: false } });
await quiet(async () => {
  updateJob('job-off-1', { status: 'done', version: 1 });
  await wait(200);
});
n = getJob('job-off-1').notifications;
check(n.email.status === 'skipped' && n.whatsapp.status === 'skipped', 'channels turned off are skipped');

// 4. Failure email (not when cancelled).
makeJob('job-fail', prefs);
await quiet(async () => {
  updateJob('job-fail', { status: 'error', error: 'The AI did not produce a plan.' });
  await wait(300);
});
n = getJob('job-fail').notifications;
check(n?.event === 'failed' && n.email.status === 'sent', 'failure email sent');
makeJob('job-cancel', prefs);
await quiet(async () => {
  updateJob('job-cancel', { status: 'error', error: 'Cancelled.', cancelled: true });
  await wait(200);
});
check(!getJob('job-cancel').notifications, 'no failure email when the user cancelled');

// 5. Unsubscribe stops email for that address only.
const token = store.unsubTokenFor('alice@example.com');
check(store.unsubscribe(token) === 'alice@example.com' && store.unsubscribe('bad') === null, 'unsubscribe token works, bad token refused');
makeJob('job-unsub', prefs);
await quiet(async () => {
  updateJob('job-unsub', { status: 'done', version: 1 });
  await wait(300);
});
n = getJob('job-unsub').notifications;
check(n.email.status === 'skipped' && n.email.detail === 'unsubscribed' && n?.whatsapp.detail === 'sent by the WhatsApp Concierge', 'unsubscribed address is skipped, WhatsApp unaffected');
store.resubscribe('alice@example.com');

// 6. Rate limit per address.
store._resetSends();
const statuses = [];
for (let i = 0; i < 7; i++) {
  makeJob(`job-rate-${i}`, { email: { enabled: true, address: 'bob@example.com' }, whatsapp: { enabled: false } });
  await quiet(async () => {
    updateJob(`job-rate-${i}`, { status: 'done', version: 1 });
    await wait(150);
  });
  statuses.push(getJob(`job-rate-${i}`).notifications.email.status);
}
check(statuses.filter((s) => s === 'sent').length === store.LIMITS.perAddress && statuses.at(-1) === 'skipped', 'rate limit per address', statuses.join(','));

// 7. Watch tokens: 128-bit, expire.
const { token: wt } = store.createWatchToken('job-ready-1');
check(Buffer.from(wt, 'base64url').length === 16 && store.readWatchToken(wt)?.jobId === 'job-ready-1', 'watch token is 128-bit and resolves');
check(store.readWatchToken('A'.repeat(22)) === null && store.readWatchToken('../etc') === null, 'unknown or malformed tokens are refused');

// 8. Optional real send.
if (realSendTo) {
  const { spawnSync } = await import('node:child_process');
  const env = { ...process.env, EMAIL_PROVIDER: realProvider || '' };
  delete env.DATA_DIR;
  const r = spawnSync(process.execPath, ['scripts/send-test-email.js', realSendTo], { env, encoding: 'utf8', timeout: 60000 });
  const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
  if (/not set up/.test(out)) console.log(`SKIP  real send: ${out}`);
  else check(r.status === 0, `real email sent to ${maskEmail(realSendTo)}`, r.status === 0 ? '' : out.slice(-120));
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll notification checks passed');
process.exit(failed ? 1 : 0);
