// Notification messages. Email: table layout + inline CSS (renders in Gmail, Outlook and phones) and a plain-text twin.
const C = { orange: '#FF6A2B', blue: '#2347FF', ink: '#0B1220', muted: '#5B6475', faint: '#8A93A3', line: '#ECE7E1', bg: '#F7F4F0' };
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function layout({ preheader, title, bodyHtml, footerHtml }) {
  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<title>${esc(title)}</title>
<!--[if mso]><style>table,td,a{font-family:Arial,sans-serif !important;}</style><![endif]-->
</head>
<body style="margin:0;padding:0;background:${C.bg};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.bg};">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.bg};">
<tr><td align="center" style="padding:32px 16px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
    <tr><td style="padding:0 4px 18px 4px;font-family:${FONT};font-size:18px;font-weight:700;color:${C.ink};letter-spacing:-0.3px;">
      <span style="display:inline-block;width:22px;height:22px;border-radius:6px;background:${C.blue};vertical-align:-5px;margin-right:8px;border-right:7px solid ${C.orange};"></span>AI&nbsp;<span style="color:${C.ink};">Koorpu</span>
    </td></tr>
    <tr><td style="background:#FFFFFF;border:1px solid ${C.line};border-radius:16px;padding:36px 32px;font-family:${FONT};">
      ${bodyHtml}
    </td></tr>
    <tr><td style="padding:20px 8px 0 8px;font-family:${FONT};font-size:12px;line-height:18px;color:${C.faint};text-align:center;">
      ${footerHtml}
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
}

function button(href, label) {
  // Bulletproof button: a padded table cell, plus VML for Outlook on Windows.
  return `<!--[if mso]>
<v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" href="${esc(href)}" style="height:48px;v-text-anchor:middle;width:240px;" arcsize="25%" stroke="f" fillcolor="${C.orange}">
<center style="color:#ffffff;font-family:Arial,sans-serif;font-size:16px;font-weight:bold;">${esc(label)}</center>
</v:roundrect>
<![endif]--><!--[if !mso]><!-- -->
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="border-radius:12px;background:${C.orange};">
<a href="${esc(href)}" style="display:inline-block;padding:14px 30px;font-family:${FONT};font-size:16px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:12px;">${esc(label)}</a>
</td></tr></table>
<!--<![endif]-->`;
}

const footer = (unsubUrl) => `You get this email because you asked AI Koorpu to tell you when your edit is ready.<br>
<a href="${esc(unsubUrl)}" style="color:${C.faint};text-decoration:underline;">Unsubscribe</a> from these emails.`;

/** "Your edit is ready" email. */
export function readyEmail({ watchUrl, unsubUrl, qualityScore, expiresHours = 48 }) {
  const quality = Number.isFinite(qualityScore) ? `Quality report score: <strong style="color:${C.ink};">${Math.round(qualityScore)}/100</strong>` : '';
  const bodyHtml = `
<p style="margin:0 0 6px 0;font-size:13px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:${C.blue};">Edit ready</p>
<h1 style="margin:0 0 14px 0;font-size:26px;line-height:32px;font-weight:700;letter-spacing:-0.5px;color:${C.ink};">Your edit is ready</h1>
<p style="margin:0 0 26px 0;font-size:16px;line-height:24px;color:${C.muted};">Your raw footage has been edited in the style of your reference video.</p>
${button(watchUrl, 'Watch your edit')}
<p style="margin:22px 0 0 0;font-size:15px;line-height:22px;color:${C.muted};">Want something different? <a href="${esc(watchUrl)}" style="color:${C.blue};font-weight:600;text-decoration:none;">Request changes</a></p>
${quality ? `<p style="margin:18px 0 0 0;font-size:14px;line-height:20px;color:${C.muted};">${quality}</p>` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:26px;"><tr>
<td style="border-top:1px solid ${C.line};padding-top:16px;font-size:13px;line-height:19px;color:${C.faint};">This private link expires in ${expiresHours} hours. Download your video before then.</td>
</tr></table>`;
  const text = [
    'Your AI Koorpu edit is ready',
    '',
    'Your raw footage has been edited in the style of your reference video.',
    '',
    `Watch your edit: ${watchUrl}`,
    `Request changes: ${watchUrl}`,
    Number.isFinite(qualityScore) ? `Quality report score: ${Math.round(qualityScore)}/100` : null,
    '',
    `This private link expires in ${expiresHours} hours. Download your video before then.`,
    '',
    `Unsubscribe: ${unsubUrl}`,
  ].filter((l) => l !== null).join('\n');
  return {
    subject: 'Your AI Koorpu edit is ready',
    html: layout({ preheader: 'Your raw footage has been edited. Watch it now.', title: 'Your AI Koorpu edit is ready', bodyHtml, footerHtml: footer(unsubUrl) }),
    text,
  };
}

/** Short "it didn't work" email. */
export function failedEmail({ studioUrl, unsubUrl, reason }) {
  const bodyHtml = `
<h1 style="margin:0 0 14px 0;font-size:24px;line-height:30px;font-weight:700;letter-spacing:-0.4px;color:${C.ink};">Your edit didn't finish</h1>
<p style="margin:0 0 14px 0;font-size:16px;line-height:24px;color:${C.muted};">Something went wrong while editing your footage${reason ? `: ${esc(reason)}` : '.'}</p>
<p style="margin:0 0 26px 0;font-size:16px;line-height:24px;color:${C.muted};">Don't worry: <strong style="color:${C.ink};">this edit was refunded automatically</strong> and does not count against your free edits.</p>
${button(studioUrl, 'Try again')}`;
  const text = [
    "Your AI Koorpu edit didn't finish",
    '',
    `Something went wrong while editing your footage${reason ? `: ${reason}` : '.'}`,
    "Don't worry: this edit was refunded automatically and does not count against your free edits.",
    '',
    `Try again: ${studioUrl}`,
    '',
    `Unsubscribe: ${unsubUrl}`,
  ].join('\n');
  return {
    subject: "Your AI Koorpu edit didn't finish",
    html: layout({ preheader: 'This edit was refunded automatically.', title: "Your AI Koorpu edit didn't finish", bodyHtml, footerHtml: footer(unsubUrl) }),
    text,
  };
}

/** WhatsApp texts (plain, short). */
export const readyWhatsApp = ({ watchUrl }) => `Your AI Koorpu edit is ready. Watch it or request changes here (link expires in 48 hours): ${watchUrl}`;
export const failedWhatsApp = ({ studioUrl }) => `Your AI Koorpu edit didn't finish. It was refunded automatically and doesn't count against your free edits. Try again: ${studioUrl}`;
