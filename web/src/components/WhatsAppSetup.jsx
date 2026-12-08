// WhatsApp Concierge setup: the "Get updates on WhatsApp" step after the first Google sign-in, and the card in
// Settings → Notifications (status, change, remove, test messages). The number is shown masked.
import { useEffect, useState } from 'react';
import { MessageCircle, X, Check, Clock } from 'lucide-react';
import { Card } from './ui.jsx';
import { getWhatsApp, saveWhatsApp, removeWhatsApp, skipWhatsApp, testWhatsApp } from '../lib/api.js';

const E164 = /^\+[1-9]\d{7,14}$/;
const clean = (v) => String(v || '').replace(/[\s()-]/g, '');

function PhoneForm({ onSaved, submitLabel = 'Save number' }) {
  const [phone, setPhone] = useState('+91 ');
  const [consent, setConsent] = useState(false);
  const [state, setState] = useState({ busy: false, error: '' });
  const valid = E164.test(clean(phone));
  const save = async () => {
    if (!valid) return setState({ busy: false, error: 'Enter your number with country code, e.g. +91 98765 43210.' });
    if (!consent) return setState({ busy: false, error: 'Please tick the box to agree to WhatsApp messages.' });
    setState({ busy: true, error: '' });
    try {
      onSaved(await saveWhatsApp(clean(phone), true));
    } catch (e) {
      setState({ busy: false, error: e.message });
    }
  };
  return (
    <div>
      <label htmlFor="wa-phone" className="block text-[13px] font-medium text-ink">WhatsApp number</label>
      <input id="wa-phone" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)}
        className="mt-1.5 h-11 w-full rounded-[12px] border border-line bg-white px-3.5 text-[15px] text-ink outline-none focus:border-blue"
        aria-invalid={Boolean(state.error) && !valid} />
      <label className="mt-3 flex items-start gap-2.5 text-[14px] text-ink">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 size-4 accent-[#128C4A]" />
        I agree to receive WhatsApp messages about my edits
      </label>
      {state.error && <p role="alert" className="mt-2 text-[13px] text-danger">{state.error}</p>}
      <button type="button" onClick={save} disabled={state.busy} className="mt-4 inline-flex h-11 items-center rounded-[12px] bg-ink px-5 text-[14px] font-medium text-white disabled:opacity-50">
        {state.busy ? 'Saving…' : submitLabel}
      </button>
    </div>
  );
}

function WelcomeNote({ welcome }) {
  if (!welcome) return null;
  return welcome.sent ? (
    <p role="status" className="mb-3 flex items-start gap-2 rounded-[12px] bg-[#E7F7EE] px-3.5 py-2.5 text-[13px] font-medium text-[#0F6B3A]">
      <Check size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
      {welcome.dryRun ? 'Welcome message printed in the server window (dry run).' : 'Welcome message sent. Check your WhatsApp.'}
    </p>
  ) : (
    <p role="status" className="mb-3 rounded-[12px] bg-[#FFF4E5] px-3.5 py-2.5 text-[13px] text-[#9A5B00]">
      Couldn’t send the welcome message: {welcome.why}. Your number is saved.
    </p>
  );
}

function ChatStep({ wa }) {
  return (
    <div className="rounded-[14px] border border-[#BFE8CF] bg-[#F1FBF5] p-4">
      <WelcomeNote welcome={wa.welcome} />
      <p className="text-[14px] font-medium text-ink">Last step: say “Hi” to us on WhatsApp</p>
      <p className="mt-1 text-[13px] leading-relaxed text-muted">
        Tap the button, then press send on the “Hi” message. That verifies {wa.phone} and lets us message you about your edits.
      </p>
      {wa.link ? (
        <a href={wa.link} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex h-11 items-center gap-2 rounded-[12px] bg-[#128C4A] px-5 text-[14px] font-medium text-white">
          <MessageCircle size={17} aria-hidden="true" /> Start chat on WhatsApp
        </a>
      ) : (
        <p className="mt-2 text-[13px] text-faint">WhatsApp is not connected on this server yet, so the chat button is not available.</p>
      )}
    </div>
  );
}

/** Shown once after the first Google sign-in. Skippable. */
export function WhatsAppOnboarding({ me, refreshMe }) {
  const [wa, setWa] = useState(null);
  const [closed, setClosed] = useState(false);
  if (!me?.whatsappOnboarding || closed) return null;
  const close = async (skip) => {
    setClosed(true);
    if (skip) await skipWhatsApp().catch(() => {});
    refreshMe?.();
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-labelledby="wa-onb-title">
      <div className="max-h-[92vh] w-full max-w-[460px] overflow-y-auto rounded-t-[22px] bg-white p-6 shadow-[var(--shadow-lift)] sm:rounded-[22px] sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <span className="flex size-11 items-center justify-center rounded-[14px] bg-[#E7F7EE] text-[#128C4A]"><MessageCircle size={22} aria-hidden="true" /></span>
          <button type="button" onClick={() => close(!wa)} aria-label="Close" className="rounded-full p-1.5 text-muted hover:bg-canvas"><X size={18} /></button>
        </div>
        <h2 id="wa-onb-title" className="mt-4 font-display text-[24px] font-bold tracking-[-0.02em] text-ink">Get updates on WhatsApp</h2>
        <p className="mt-1.5 text-[14px] leading-relaxed text-muted">We’ll message you when your edit is ready, if it needs your OK, or if something goes wrong. Reply to ask for changes. Optional: you can do this later in Settings.</p>
        <div className="mt-6">{wa ? <ChatStep wa={wa} /> : <PhoneForm onSaved={setWa} submitLabel="Save and continue" />}</div>
        <button type="button" onClick={() => close(!wa)} className="mt-5 text-[14px] font-medium text-muted underline-offset-4 hover:underline">
          {wa ? 'Done' : 'Skip for now'}
        </button>
      </div>
    </div>
  );
}

/** Settings → Notifications: status, change or remove, and test messages. */
export function WhatsAppSettingsCard({ guest }) {
  const [wa, setWa] = useState(null);
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (guest) return;
    getWhatsApp().then(setWa).catch((e) => setError(e.message));
  }, [guest]);
  if (guest) return null;
  const test = async (kind) => {
    setNote('Sending…');
    try {
      const r = await testWhatsApp(kind);
      setNote(r.channel === 'whatsapp' ? (r.dryRun ? 'Test printed in the server window (dry run).' : 'Sent. Check WhatsApp.') : `Not sent on WhatsApp: ${r.why}.`);
    } catch (e) {
      setNote(e.message);
    }
  };
  return (
    <Card className="p-6 sm:p-8" data-testid="whatsapp-card">
      <h2 className="flex items-center gap-2 text-[13px] font-semibold tracking-[0.06em] text-muted uppercase">
        <MessageCircle size={15} className="text-[#128C4A]" aria-hidden="true" /> WhatsApp updates
      </h2>
      {error && <p className="mt-3 text-[14px] text-danger">{error}</p>}
      {!wa ? (!error && <p className="mt-3 text-[14px] text-muted">Loading…</p>) : !wa.phone || editing ? (
        <div className="mt-4 max-w-[420px]">
          <PhoneForm onSaved={(v) => { setWa(v); setEditing(false); }} />
          {editing && <button type="button" onClick={() => setEditing(false)} className="mt-3 text-[13px] text-muted hover:underline">Cancel</button>}
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-[15px] text-ink">{wa.phone}</span>
            {!wa.optIn ? (
              <span className="rounded-full bg-canvas px-2.5 py-1 text-[12px] font-medium text-muted">Turned off (STOP)</span>
            ) : wa.verified ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#E7F7EE] px-2.5 py-1 text-[12px] font-semibold text-[#0F6B3A]"><Check size={13} aria-hidden="true" /> Verified</span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF4E5] px-2.5 py-1 text-[12px] font-semibold text-[#9A5B00]"><Clock size={13} aria-hidden="true" /> Waiting for your “Hi”</span>
            )}
          </div>
          {wa.optIn && !wa.verified && <ChatStep wa={wa} />}
          {wa.verified && <WelcomeNote welcome={wa.welcome} />}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setEditing(true)} className="h-10 rounded-[11px] border border-line px-4 text-[13px] font-medium text-ink">Change number</button>
            <button type="button" onClick={async () => setWa(await removeWhatsApp())} className="h-10 rounded-[11px] border border-line px-4 text-[13px] font-medium text-danger">Remove number</button>
            <button type="button" onClick={() => test('text')} className="h-10 rounded-[11px] border border-line px-4 text-[13px] font-medium text-ink">Send test notification</button>
            <button type="button" onClick={() => test('approval')} className="h-10 rounded-[11px] border border-line px-4 text-[13px] font-medium text-ink">Send approval test</button>
          </div>
          {note && <p className="text-[13px] text-muted" aria-live="polite">{note}</p>}
          <p className="text-[12px] text-faint">Reply on WhatsApp with status, stop, approve, skip, or a change to your edit. Send STOP (capitals) to turn messages off.</p>
        </div>
      )}
    </Card>
  );
}
