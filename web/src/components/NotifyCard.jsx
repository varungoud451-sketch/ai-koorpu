import { useId } from 'react';
import { Mail, MessageCircle, BellRing } from 'lucide-react';
import { Card } from './ui.jsx';
import { Toggle } from './EditOptions.jsx';

// Same rules as the server (server/notify/validate.js).
export const isEmail = (v) => String(v ?? '').trim().length <= 254 && /^[^\s@<>()[\]\\,;:"]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(String(v ?? '').trim());
export const normalisePhone = (v) => String(v ?? '').replace(/[\s()-]/g, '');
export const isE164 = (v) => /^\+[1-9]\d{7,14}$/.test(normalisePhone(v));

export const DEFAULT_PREFS = { email: { enabled: false, address: '' }, whatsapp: { enabled: false, phone: '+91 ', consent: false } };

/** Field errors for the current choices, or {} when they can be sent. */
export function prefsErrors(p) {
  const e = {};
  if (p.email.enabled && !isEmail(p.email.address)) e.email = 'Enter a valid email address, like name@gmail.com.';
  if (p.whatsapp.enabled) {
    if (!isE164(p.whatsapp.phone)) e.phone = 'Enter your number with country code, like +91 98765 43210.';
    if (!p.whatsapp.consent) e.consent = 'Tick this box to get WhatsApp messages.';
  }
  return e;
}

/** What goes to the server: the phone number only when WhatsApp is on with consent. */
export function prefsPayload(p) {
  const wa = p.whatsapp.enabled && p.whatsapp.consent;
  return {
    email: { enabled: p.email.enabled, address: p.email.address.trim() },
    whatsapp: wa ? { enabled: true, phone: normalisePhone(p.whatsapp.phone), consent: true, consentAt: p.whatsapp.consentAt } : { enabled: false },
  };
}

/** Server prefs → form state (empty phone shows the +91 starter). */
export function prefsFromServer(s) {
  return {
    email: { enabled: s?.email?.enabled ?? true, address: s?.email?.address || '' },
    whatsapp: { enabled: Boolean(s?.whatsapp?.enabled), phone: s?.whatsapp?.phone || '+91 ', consent: Boolean(s?.whatsapp?.consent), consentAt: s?.whatsapp?.consentAt || null },
  };
}

function Field({ id, label, error, children, hint }) {
  return (
    <div className="mt-4 animate-fade-in">
      <label htmlFor={id} className="text-[13px] font-medium text-ink">{label}</label>
      <div className="mt-1.5">{children}</div>
      {error ? (
        <p id={`${id}-err`} role="alert" className="mt-1.5 text-[12px] text-danger">{error}</p>
      ) : hint ? (
        <p className="mt-1.5 text-[12px] text-faint">{hint}</p>
      ) : null}
    </div>
  );
}

const inputCls = (bad) =>
  `h-11 w-full rounded-[12px] border bg-white px-3.5 text-[15px] text-ink outline-none transition-shadow placeholder:text-faint focus:shadow-[0_0_0_4px_rgba(35,71,255,.12)] ${
    bad ? 'border-danger focus:border-danger' : 'border-line focus:border-blue'
  }`;

/**
 * The two notification channels. showErrors: show field errors (after the user tried to continue or touched a field).
 * accountEmail: the Google address (prefilled, still editable). guest: demo guest (must type an address).
 */
export function NotifyFields({ value, onChange, showErrors, accountEmail, guest, whatsappReady }) {
  const ids = { email: useId(), emailT: useId(), emailD: useId(), wa: useId(), waT: useId(), waD: useId(), phone: useId(), consent: useId() };
  const errors = showErrors ? prefsErrors(value) : {};
  const set = (channel, patch) => onChange({ ...value, [channel]: { ...value[channel], ...patch } });

  return (
    <div className="grid gap-8 lg:grid-cols-2 lg:gap-10">
      <div>
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Mail size={16} strokeWidth={1.75} className="text-muted" aria-hidden="true" />
              <h3 id={ids.emailT} className="text-[15px] font-semibold text-ink">Email me when it’s ready</h3>
            </div>
            <p id={ids.emailD} className="mt-2 text-[13px] leading-relaxed text-muted">A private link to watch, download or request changes. It works for 48 hours.</p>
          </div>
          <Toggle checked={value.email.enabled} onChange={(v) => set('email', { enabled: v })} labelledBy={ids.emailT} describedBy={ids.emailD} />
        </div>
        {value.email.enabled && (
          <Field id={ids.email} label="Email address" error={errors.email} hint={accountEmail && !guest ? 'From your Google account. You can change it.' : null}>
            <input
              id={ids.email}
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="name@gmail.com"
              value={value.email.address}
              onChange={(e) => set('email', { address: e.target.value })}
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? `${ids.email}-err` : undefined}
              className={inputCls(errors.email)}
            />
          </Field>
        )}
      </div>

      <div className="lg:border-l lg:border-line lg:pl-10">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <MessageCircle size={16} strokeWidth={1.75} className="text-muted" aria-hidden="true" />
              <h3 id={ids.waT} className="text-[15px] font-semibold text-ink">Message me on WhatsApp</h3>
            </div>
            <p id={ids.waD} className="mt-2 text-[13px] leading-relaxed text-muted">
              The same link on WhatsApp.{whatsappReady === false ? ' Coming soon: we’ll save your choice and start sending when it’s switched on.' : ''}
            </p>
          </div>
          <Toggle checked={value.whatsapp.enabled} onChange={(v) => set('whatsapp', { enabled: v })} labelledBy={ids.waT} describedBy={ids.waD} />
        </div>
        {value.whatsapp.enabled && (
          <>
            <Field id={ids.phone} label="WhatsApp number" error={errors.phone}>
              <input
                id={ids.phone}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="+91 98765 43210"
                value={value.whatsapp.phone}
                onChange={(e) => set('whatsapp', { phone: e.target.value.replace(/[^\d+\s()-]/g, '').slice(0, 22) })}
                aria-invalid={Boolean(errors.phone)}
                aria-describedby={errors.phone ? `${ids.phone}-err` : undefined}
                className={inputCls(errors.phone)}
              />
            </Field>
            <label htmlFor={ids.consent} className="mt-4 flex animate-fade-in cursor-pointer items-start gap-3 text-[13px] leading-snug text-ink">
              <input
                id={ids.consent}
                type="checkbox"
                checked={value.whatsapp.consent}
                onChange={(e) => set('whatsapp', { consent: e.target.checked, consentAt: e.target.checked ? Date.now() : null })}
                aria-invalid={Boolean(errors.consent)}
                className="mt-0.5 size-[18px] shrink-0 accent-[#FF6A2B]"
              />
              <span>
                I agree to receive WhatsApp messages about this edit
                {errors.consent && <span role="alert" className="mt-1 block text-[12px] text-danger">{errors.consent}</span>}
              </span>
            </label>
          </>
        )}
      </div>
    </div>
  );
}

/** "Notify me" card on the upload screen. */
export default function NotifyCard({ value, onChange, showErrors, accountEmail, guest, whatsappReady, saveDefault, onSaveDefaultChange }) {
  return (
    <Card className="p-5 sm:p-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-[10px] bg-blue-tint text-blue">
            <BellRing size={16} strokeWidth={1.75} aria-hidden="true" />
          </span>
          <h2 className="text-[16px] font-semibold text-ink">Notify me</h2>
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-[13px] text-muted">
          <input type="checkbox" checked={saveDefault} onChange={(e) => onSaveDefaultChange(e.target.checked)} className="size-4 accent-[#FF6A2B]" />
          Save as my default
        </label>
      </div>
      <NotifyFields value={value} onChange={onChange} showErrors={showErrors} accountEmail={accountEmail} guest={guest} whatsappReady={whatsappReady} />
    </Card>
  );
}
