// WhatsApp Concierge tests (DRY_RUN: nothing is sent, no Meta account needed). Signed sample webhook payloads for an
// inbound text, a button reply, a voice note, STOP and "status"; the 24-hour window; approvals; opt-in rules.
// Run: node scripts/whatsapp-test.js
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = fs.mkdtempSync(path.join(root, 'test-output', 'wa-'));
const SECRET = 'test_app_secret_123';
Object.assign(process.env, {
  DATA_DIR: DATA, WHATSAPP_PROVIDER: 'dry_run', WHATSAPP_QUIET: '1', WHATSAPP_APP_SECRET: SECRET, WHATSAPP_VERIFY_TOKEN: 'verify_me',
  WHATSAPP_TEMPLATE_EDIT_READY: 'edit_ready', WHATSAPP_TOKEN: 'test_token', EMAIL_PROVIDER: 'dry_run', APPROVAL_TIMEOUT_MIN: '10',
});

let fails = 0;
const check = (ok, label, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail ? `  (${detail})` : ''}`);
  if (!ok) fails++;
};
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const sign = (raw, secret = SECRET) => `sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}`;

// A fake Graph API for the voice-note download.
const fake = http.createServer((req, res) => {
  if (req.headers.authorization !== 'Bearer test_token') return res.writeHead(401).end();
  if (req.url.startsWith('/media/')) return res.writeHead(200, { 'Content-Type': 'audio/ogg' }).end(Buffer.from('OggS fake voice'));
  res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ url: `${base}/media/voice.ogg` }));
});
await new Promise((r) => fake.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${fake.address().port}`;
process.env.WHATSAPP_API_BASE = base;

const users = await import('../server/users.js');
const jobs = await import('../server/jobs.js');
const A = await import('../server/agents.js');
const C = await import('../server/concierge.js');
const { dryRunLog } = await import('../server/notify/providers/whatsapp.js');
const mkJob = (id) => {
  fs.mkdirSync(jobs.jobDir(id), { recursive: true });
  return jobs.createJob(id, { reference: { path: 'r.mp4' }, footage: [] }, 'running', {}, alice.id);
};
const last = () => dryRunLog[dryRunLog.length - 1];
const lastText = () => last()?.text?.body || last()?.interactive?.body?.text || '';

// Sample Cloud API payloads (the shape Meta posts to the webhook).
let n = 0;
const PHONE = '+919876543210';
const msgOf = (from, extra) => ({ id: `wamid.TEST${++n}`, from: from.replace('+', ''), timestamp: String(Math.floor(Date.now() / 1000)), ...extra });
const textMsg = (body, from = PHONE) => msgOf(from, { type: 'text', text: { body } });
const buttonMsg = (id, title, from = PHONE) => msgOf(from, { type: 'interactive', interactive: { type: 'button_reply', button_reply: { id, title } } });
const voiceMsg = (from = PHONE) => msgOf(from, { type: 'audio', audio: { id: 'MEDIA123', mime_type: 'audio/ogg; codecs=opus', voice: true } });
const payload = (...messages) => ({ object: 'whatsapp_business_account', entry: [{ id: 'WABA', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: '123' }, messages } }] }] });

// ---------- signature ----------
const raw = Buffer.from(JSON.stringify(payload(textMsg('hi'))));
check(C.verifySignature(raw, sign(raw)), 'a correctly signed webhook body is accepted');
check(!C.verifySignature(raw, sign(raw, 'wrong_secret')), 'a body signed with another secret is refused');
check(!C.verifySignature(Buffer.from(`${raw}x`), sign(raw)), 'a changed body is refused');
check(!C.verifySignature(raw, undefined), 'a call without X-Hub-Signature-256 is refused');
check(!C.verifySignature(raw, sign(raw), ''), 'no app secret configured = every call refused');

// ---------- onboarding and opt-in ----------
const alice = users.upsertGoogleUser({ sub: 'wa1', email: 'alice@example.com', name: 'Alice', picture: '' });
check(users.getWhatsApp(alice.id).wa_onboarded === null, 'a new Google user has not seen the WhatsApp step yet');
users.setWhatsApp(alice.id, { phone: PHONE, consent: true });
let wa = users.getWhatsApp(alice.id);
check(wa.phone_e164 === PHONE && wa.whatsapp_opt_in && wa.consent_at && !wa.whatsapp_verified, 'saving the number stores phone, opt-in and consent time, unverified');

// Welcome straight after saving: the pre-approved hello_world template (no "Hi" needed first).
const w0 = dryRunLog.length;
const welcome = await C.sendWelcome(alice.id);
check(welcome.sent && dryRunLog.length === w0 + 1 && last().type === 'template' && last().template.name === 'hello_world' && last().template.language.code === 'en_US' && last().to === PHONE.slice(1),
  'saving a number sends the welcome template (hello_world, en_US) to that number at once', JSON.stringify(welcome));
const bob0 = users.upsertGoogleUser({ sub: 'wa-nowelcome', email: 'nw@example.com', name: 'NW', picture: '' });
users.setWhatsApp(bob0.id, { phone: '+919800000001', consent: false });
const w1 = dryRunLog.length;
check(!(await C.sendWelcome(bob0.id)).sent && dryRunLog.length === w1, 'no welcome is sent without consent');
users.removeWhatsApp(bob0.id);

const before = dryRunLog.length;
let r = await C.deliver(alice.id, null, { kind: 'test', text: 'hello' });
check(r.channel !== 'whatsapp' && dryRunLog.length === before, 'nothing is sent before the first "Hi" (no 24-hour window yet)', JSON.stringify(r));

r = await C.handleWebhook(payload(textMsg('Hi')));
wa = users.getWhatsApp(alice.id);
check(r[0].action === 'verified' && wa.whatsapp_verified && wa.last_inbound_at > Date.now() - 5000, 'inbound "Hi" marks the number verified and opens the window');
check(/verified/.test(lastText()) && last().to === '919876543210', 'the Concierge replies to the verified number');

const again = textMsg('status');
await C.handleMessage(again);
check((await C.handleMessage(again)).action === 'duplicate', 'the same message id is handled only once');

const logs = [];
const origLog = console.log;
console.log = (...a) => logs.push(a.join(' '));
r = await C.handleMessage(textMsg('hello', '+919999911111'));
console.log = origLog;
check(r.action === 'unknown_number' && dryRunLog.at(-1) === last(), 'messages from unknown numbers are ignored (no reply)');
check(logs.some((l) => l.includes('+91******1111')) && !logs.some((l) => l.includes('9999911111')), 'logs show the number masked');

// ---------- status command ----------
mkJob('job-wa-1');
users.recordStartedJob(alice.id, 'job-wa-1');
A.startRun('job-wa-1', 'edit', [{ id: 'story', title: 'Pick the story', agent: 'story' }]);
A.setStep('job-wa-1', 'story', { status: 'running' });
jobs.updateJob('job-wa-1', { progress: 40 });
r = await C.handleWebhook(payload(textMsg('status')));
check(r[0].action === 'status' && /Story Editor is working/.test(lastText()) && /40%/.test(lastText()), '"status" returns the current step and the agent working', lastText());

// ---------- approval: buttons out, button reply resolves it ----------
const waiting = A.waitForUser('job-wa-1', 'plan_review', { summary: 'Hook first, 8 cuts' }, { timeoutMs: 60000, onTimeout: { decision: 'approve', summary: 'timeout' } });
await tick(50);
const buttons = last()?.interactive?.action?.buttons?.map((b) => b.reply.title) || [];
check(last()?.type === 'interactive' && buttons.join() === 'Approve,Skip,View details', 'awaiting_approval sends an interactive message with Approve, Skip, View details', JSON.stringify(last()));
check(/Hook first, 8 cuts/.test(lastText()) && /studio\?job=job-wa-1/.test(lastText()), 'the question is in plain words with a details link');
r = await C.handleWebhook(payload(buttonMsg('wa:approve:job-wa-1', 'Approve')));
const answer = await Promise.race([waiting, tick(2000).then(() => null)]);
check(r[0].action === 'approve' && answer?.decision === 'approve' && answer?.via === 'whatsapp', 'the Approve button resolves the pending approval and the job continues');
check(jobs.getJob('job-wa-1').status === 'running', 'the job is back to running');
let trace = A.getTrace('job-wa-1');
check(trace.some((e) => e.kind === 'approval' && e.channel === 'whatsapp' && /approved/.test(e.output)), 'the approval is in the agent trace with channel "whatsapp"');
const audit = fs.readFileSync(path.join(DATA, 'approvals.log'), 'utf8');
check(/plan_review .*decision=approved .*channel=whatsapp/.test(audit), 'the approval is in the audit log with channel=whatsapp');
check(trace.some((e) => e.agent === 'whatsapp' && /Approval request → WhatsApp/.test(e.tool)) && trace.some((e) => e.agent === 'whatsapp' && e.tool === 'Button answered'), 'the WhatsApp lane shows the message sent and the button answered');

// "skip" by text on a transcript check
const waiting2 = A.waitForUser('job-wa-1', 'transcript_confirm', { clips: [{ file: 'a.mp4' }] }, { timeoutMs: 60000, onTimeout: { decision: 'keep' } });
await tick(50);
r = await C.handleWebhook(payload(textMsg('skip')));
const answer2 = await Promise.race([waiting2, tick(2000).then(() => null)]);
check(answer2?.decision === 'keep' && r[0].action === 'skip', '"skip" by text answers a pending transcript check');

// no answer: the safe default, written to the trace
const timed = await A.waitForUser('job-wa-1', 'asset_download', { requests: 2 }, { timeoutMs: 200, onTimeout: { approve: false, summary: 'no answer in time: skipped' } });
trace = A.getTrace('job-wa-1');
check(timed.approve === false && trace.some((e) => /safe default applied: no answer in time: skipped/.test(e.output || '')), 'no answer in time applies the safe default (skip) and says so in the trace');

// ---------- voice note ----------
C._setTranscriber(async (file) => (fs.existsSync(file) && fs.readFileSync(file, 'utf8').startsWith('OggS') ? 'status' : ''));
r = await C.handleWebhook(payload(voiceMsg()));
check(r[0].action === 'status', 'a voice note is downloaded, transcribed and treated as a command', JSON.stringify(r[0]));

// ---------- revisions: limits and busy state ----------
r = await C.handleWebhook(payload(textMsg('make captions bigger')));
check(r[0].action === 'revision' && /still working/.test(lastText()), 'a change while the edit is running is refused politely');
jobs.updateJob('job-wa-1', { status: 'done', version: 1, revisions: 5 });
r = await C.handleWebhook(payload(textMsg('make captions bigger')));
check(/all 5 revisions/.test(lastText()), 'revisions respect the limit of 5 per job');
r = await C.handleWebhook(payload(textMsg('stop')));
check(r[0].action === 'nothing_to_stop', '"stop" with nothing running says so (STOP in capitals is the opt-out)');

// ---------- finished / failed messages ----------
mkJob('job-wa-2');
users.recordStartedJob(alice.id, 'job-wa-2');
jobs.updateJob('job-wa-2', { quality: { score: 87 } });
jobs.updateJob('job-wa-2', { status: 'done', version: 1, revisions: 0 });
await tick(80);
check(/\/v\/[A-Za-z0-9_-]{22}/.test(lastText()) && /Style Match Score: 87\/100/.test(lastText()) && /Reply here with any changes/.test(lastText()), 'edit finished: watch link, Style Match Score and "reply with changes"', lastText());
mkJob('job-wa-3');
jobs.updateJob('job-wa-3', { status: 'error', error: 'The footage has no audio. Please upload clips with sound.' });
await tick(80);
check(/did not finish: The footage has no audio/.test(lastText()) && /refunded/.test(lastText()), 'edit failed: the reason and the refunded credit', lastText());

// ---------- 24-hour window ----------
const u = users.getUser(alice.id);
u.last_inbound_at = Date.now() - 25 * 3600 * 1000;
const n0 = dryRunLog.length;
mkJob('job-wa-4');
jobs.updateJob('job-wa-4', { status: 'done', version: 1, revisions: 0, quality: { score: 90 } });
await tick(80);
check(dryRunLog.length === n0 + 1 && last().type === 'template' && last().template.name === 'edit_ready', 'outside 24 h, "finished" uses the approved edit_ready template');
check(A.getTrace('job-wa-4').some((e) => e.agent === 'whatsapp' && /outside the 24-hour window: approved template/.test(e.input)), 'the trace says the template was used and why');
mkJob('job-wa-5');
jobs.updateJob('job-wa-5', { status: 'error', error: 'Render failed' });
await tick(80);
check(dryRunLog.length === n0 + 1, 'outside 24 h, a failure message is not sent on WhatsApp');
check(A.getTrace('job-wa-5').some((e) => e.agent === 'whatsapp' && /→ email/.test(e.tool) && /outside the 24-hour window/.test(e.input)), 'it goes by email instead, and the trace shows the channel and why');
u.last_inbound_at = Date.now();

// ---------- test notification tool ----------
r = await C.sendTest(alice.id, 'approval');
check(r.channel === 'whatsapp' && last().interactive?.action?.buttons?.length === 3, '"Send test notification" approval test sends the buttons message');
r = await C.handleWebhook(payload(buttonMsg('wa:test-approve:x', 'Approve')));
check(r[0].action === 'test_button' && /Buttons work/.test(lastText()), 'tapping a test button is confirmed');

// ---------- rate limit ----------
let limited = false;
for (let i = 0; i < 25 && !limited; i++) limited = (await C.handleMessage(textMsg('help'))).action === 'rate_limited';
check(limited, 'inbound messages are rate-limited per number');
C._resetConcierge();

// ---------- STOP ----------
r = await C.handleWebhook(payload(textMsg('STOP')));
check(r[0].action === 'opted_out' && !users.getWhatsApp(alice.id).whatsapp_opt_in, 'STOP turns off opt-in');
const n1 = dryRunLog.length;
await C.deliver(alice.id, null, { kind: 'reply', text: 'should not send' });
r = await C.handleWebhook(payload(textMsg('status')));
check(dryRunLog.length === n1 && r[0].action === 'not_opted_in', 'after STOP nothing is sent to that number, even replies');

// ---------- removal ----------
users.removeWhatsApp(alice.id);
wa = users.getWhatsApp(alice.id);
check(!wa.phone_e164 && !wa.whatsapp_opt_in && !wa.consent_at, 'removing the number clears phone, opt-in and consent');

// ---------- the real HTTP route: signature enforced, verification handshake ----------
const port = 3000 + Math.floor(Math.random() * 900) + 50;
const child = spawn(process.execPath, ['server/index.js'], {
  cwd: root,
  env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: fs.mkdtempSync(path.join(root, 'test-output', 'wa-http-')), GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '', SHEETS_WEBHOOK_URL: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let out = '';
child.stdout.on('data', (d) => (out += d));
child.stderr.on('data', (d) => (out += d));
for (let i = 0; i < 80 && !out.includes('running at'); i++) await tick(200);
const url = `http://127.0.0.1:${port}/webhooks/whatsapp`;
const body = JSON.stringify(payload(textMsg('status')));
let res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sign(Buffer.from(body)) }, body });
check(res.status === 200, 'POST /webhooks/whatsapp with a valid signature → 200', String(res.status));
res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sign(Buffer.from(body), 'nope') }, body });
check(res.status === 401, 'POST with a bad signature → 401', String(res.status));
res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
check(res.status === 401, 'POST without a signature → 401', String(res.status));
res = await fetch(`${url}?hub.mode=subscribe&hub.verify_token=verify_me&hub.challenge=12345`);
check(res.status === 200 && (await res.text()) === '12345', 'GET verification echoes the challenge with the right verify token');
res = await fetch(`${url}?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=12345`);
check(res.status === 403, 'GET verification with a wrong token → 403');
check(/WhatsApp Concierge: dry_run · webhook ready · template edit_ready/.test(out), 'start-up log shows the Concierge mode', out.split('\n').find((l) => l.includes('Concierge')) || '');
child.kill();
fake.close();

console.log(fails ? `\n${fails} check(s) failed` : '\nAll WhatsApp Concierge checks passed');
process.exit(fails ? 1 : 0);
