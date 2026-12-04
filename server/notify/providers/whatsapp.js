// WhatsApp channel, same interface as email. The WhatsApp phase plugs a real sender in here
// (e.g. the WhatsApp Cloud API); until then it is not configured and the flow records "skipped".
//   WHATSAPP_PROVIDER=dry_run prints the message instead (for testing the shared flow).

import '../../config.js'; // loads .env first

const mode = (process.env.WHATSAPP_PROVIDER || '').toLowerCase() === 'dry_run' ? 'dry_run' : 'none';

export const whatsappProvider = {
  channel: 'whatsapp',
  mode,
  configured: mode !== 'none',
  note: null,

  /** message: { to (E.164), text } */
  async send({ to, text }) {
    if (mode === 'dry_run') {
      console.log(`\n[whatsapp dry_run] To: ${to}\n${text}\n[end whatsapp]\n`);
      return { dryRun: true };
    }
    throw new Error('WhatsApp sending is not set up yet.');
  },
};
