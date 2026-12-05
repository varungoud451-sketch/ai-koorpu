/**
 * AI Koorpu sign-up list: saves the email of people who sign in with Google (and pricing waitlist emails)
 * into this Google Sheet. Free: runs on Google Apps Script. Paste this whole file into Extensions → Apps Script.
 *
 * Columns: Time | Email | Name | Source | Page | Plan
 * The same email + source is saved only once.
 */

const SHEET_NAME = 'Signups';
const EMAIL_RE = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[a-z]{2,}$/i;

function doPost(e) {
  try {
    const data = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const email = String(data.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email)) return reply({ ok: false, error: 'bad email' });

    const source = clean(data.source, 40) || 'unknown';
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      const sheet = getSheet();
      const rows = sheet.getLastRow() > 1 ? sheet.getRange(2, 2, sheet.getLastRow() - 1, 3).getValues() : [];
      const exists = rows.some((r) => String(r[0]).toLowerCase() === email && r[2] === source);
      if (!exists) {
        sheet.appendRow([new Date(), email, clean(data.name, 100), source, clean(data.page, 100), clean(data.plan, 20)]);
      }
      return reply({ ok: true, saved: !exists });
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return reply({ ok: false, error: 'server error' });
  }
}

// Opening the web app URL in a browser shows this, so you can check it is live.
function doGet() {
  return reply({ ok: true, message: 'AI Koorpu sign-up list is running.' });
}

function getSheet() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = book.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = book.insertSheet(SHEET_NAME);
    sheet.appendRow(['Time', 'Email', 'Name', 'Source', 'Page', 'Plan']);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

// Plain text only, and never starting with = + - @ (stops formulas being injected into the sheet).
function clean(value, max) {
  const s = String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
