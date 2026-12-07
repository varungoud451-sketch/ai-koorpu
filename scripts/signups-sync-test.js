// Checks that every Google account is sent to the Google Sheet sign-up list (server/signups.js syncSignups):
// people who signed in before the Sheet was connected, rows the Sheet refused earlier, and no duplicates.
// Uses a fake Google Apps Script (fetch is replaced), no network.  Run: node scripts/signups-sync-test.js
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let fails = 0;
const check = (ok, name) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) fails++;
};

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'koorpu-signup-sync-'));
process.env.DATA_DIR = data;
process.env.SHEETS_WEBHOOK_URL = 'https://script.google.com/macros/s/AKfake_test-123/exec';

const received = [];
let accept = true;
globalThis.fetch = async (url, opts) => {
  if (!String(url).startsWith('https://script.google.com/')) throw new Error(`unexpected request to ${url}`);
  const row = JSON.parse(opts.body);
  if (accept) received.push(row);
  return new Response(JSON.stringify({ ok: accept }), { status: 200, headers: { 'Content-Type': 'application/json' } });
};

// One row was saved earlier while the Sheet was down.
fs.writeFileSync(path.join(data, 'signups.json'), JSON.stringify([
  { email: 'waiting@gmail.com', name: 'Waiting', source: 'pricing-waitlist', plan: 'pro', page: '/pricing', at: '2026-12-01T00:00:00Z', sheet: false },
  { email: 'old@gmail.com', name: 'Old', source: 'google-signin', plan: '', page: '/studio', at: '2026-12-01T00:00:00Z', sheet: true },
]));

const { syncSignups, sheetsMode, recordSignup } = await import('../server/signups.js');
check(sheetsMode() === 'Google Sheets', 'a Google Apps Script URL turns the Sheet on');

const people = [
  { email: 'Old@Gmail.com', name: 'Old' }, // already in the Sheet
  { email: 'new.person@gmail.com', name: 'New Person' }, // signed in before the Sheet was connected
  { email: 'not-an-email', name: 'Bad' },
];
const sent = await syncSignups(people);
const list = JSON.parse(fs.readFileSync(path.join(data, 'signups.json'), 'utf8'));
check(sent === 2, `2 rows sent (got ${sent})`);
check(received.some((r) => r.email === 'new.person@gmail.com' && r.source === 'google-signin' && r.name === 'New Person'), 'earlier Google sign-in sent to the Sheet');
check(received.some((r) => r.email === 'waiting@gmail.com' && r.plan === 'pro'), 'row the Sheet missed earlier is sent again');
check(!received.some((r) => r.email === 'old@gmail.com'), 'a row already in the Sheet is not sent twice');
check(!list.some((r) => r.email === 'not-an-email'), 'bad email ignored');
check(list.every((r) => r.sheet), 'every row is marked as in the Sheet');

received.length = 0;
check((await syncSignups(people)) === 0 && received.length === 0, 'running again sends nothing');

// The Sheet refuses: the row stays waiting and goes next time.
accept = false;
await syncSignups([{ email: 'later@gmail.com', name: 'Later' }]);
check(JSON.parse(fs.readFileSync(path.join(data, 'signups.json'), 'utf8')).find((r) => r.email === 'later@gmail.com')?.sheet === false, 'refused row is kept for later');
accept = true;
await syncSignups([]);
check(received.some((r) => r.email === 'later@gmail.com'), 'refused row is sent on the next start');

// A new Google sign-in goes to the Sheet straight away.
received.length = 0;
recordSignup({ email: 'fresh@gmail.com', name: 'Fresh', source: 'google-signin', page: '/studio' });
await new Promise((r) => setTimeout(r, 50));
check(received.some((r) => r.email === 'fresh@gmail.com'), 'a new Google sign-in is sent to the Sheet right away');

fs.rmSync(data, { recursive: true, force: true });
console.log(fails ? `\n${fails} check(s) failed` : '\nAll sign-up sync checks passed');
process.exit(fails ? 1 : 0);
