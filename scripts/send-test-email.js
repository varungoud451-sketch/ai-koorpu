// Sends one real "Your AI Koorpu edit is ready" test email with the settings in .env (never prints credentials).
// Run: node scripts/send-test-email.js you@gmail.com
import { emailProvider } from '../server/notify/providers/email.js';
import { readyEmail } from '../server/notify/templates.js';
import { config } from '../server/config.js';

const to = process.argv[2];
if (!to) {
  console.log('Usage: node scripts/send-test-email.js you@gmail.com');
  process.exit(2);
}
if (emailProvider.mode !== 'smtp') {
  console.log('Email is not set up (no SMTP_USER/SMTP_PASS in .env), so nothing was sent.');
  process.exit(0);
}
const base = config.publicUrl || 'http://localhost:3000';
const m = readyEmail({ watchUrl: `${base}/studio`, unsubUrl: `${base}/unsubscribe/test`, qualityScore: null });
try {
  await emailProvider.send({ to, ...m, subject: `${m.subject} (test)` });
  console.log('Sent.');
} catch (err) {
  console.log(`Could not send: ${String(err.code || err.message).slice(0, 120)}`);
  process.exit(1);
}
