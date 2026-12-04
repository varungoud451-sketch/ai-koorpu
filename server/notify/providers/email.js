// Email channel. Provider interface (shared with WhatsApp):
//   { channel, mode, configured: boolean, send(message) → Promise<{ id?, dryRun? }> }
// EMAIL_PROVIDER=smtp sends through SMTP (Gmail with an App Password); dry_run (or no credentials) prints instead.
// Credentials are read from the environment and never logged.
import '../../config.js'; // loads .env first
import nodemailer from 'nodemailer';

const env = process.env;
const hasCreds = Boolean(env.SMTP_USER && env.SMTP_PASS);
const wanted = (env.EMAIL_PROVIDER || (hasCreds ? 'smtp' : 'dry_run')).toLowerCase();
const mode = wanted === 'smtp' && hasCreds ? 'smtp' : 'dry_run';
const fromName = (env.EMAIL_FROM_NAME || 'AI Koorpu').replace(/["<>\r\n]/g, '');

let transport = null;
function getTransport() {
  if (!transport) {
    const port = Number(env.SMTP_PORT) || 465;
    transport = nodemailer.createTransport({
      host: env.SMTP_HOST || 'smtp.gmail.com',
      port,
      secure: port === 465, // 465 = TLS from the start; 587 = STARTTLS
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 30000,
    });
  }
  return transport;
}

export const emailProvider = {
  channel: 'email',
  mode,
  configured: true, // dry_run always "works", so the flow can be tested without credentials
  /** Why smtp is not active (shown once at start-up), or null. */
  note: wanted === 'smtp' && !hasCreds ? 'EMAIL_PROVIDER=smtp but SMTP_USER/SMTP_PASS are missing; using dry_run.' : null,

  /** message: { to, subject, html, text, headers } */
  async send({ to, subject, html, text, headers = {} }) {
    if (mode === 'dry_run') {
      console.log(`\n[email dry_run] To: ${to}\nSubject: ${subject}\n${text}\n[end email]\n`);
      return { dryRun: true };
    }
    const info = await getTransport().sendMail({
      from: { name: fromName, address: env.SMTP_USER },
      to,
      subject,
      text,
      html,
      headers,
    });
    return { id: info.messageId };
  },
};
