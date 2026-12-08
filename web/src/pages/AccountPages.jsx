import { useEffect, useState } from 'react';
import { Film, Plus, LogOut, Clock, Trash2, Loader2 } from 'lucide-react';
import { Card, Label } from '../components/ui.jsx';
import { Avatar } from '../components/Nav.jsx';
import { Link, navigate, queryParam, useLocation } from '../lib/router.jsx';
import { setDemoPlan, clearStyleMemory, getBilling, getNotifySettings, getStyleMemory, listJobs, saveNotifySettings, signOut, deleteAccount } from '../lib/api.js';
import { RiskLabel } from '../components/PendingCards.jsx';
import { NotifyFields, prefsErrors, prefsFromServer, prefsPayload } from '../components/NotifyCard.jsx';
import { JOB_KEY } from './StudioPage.jsx';
import { WhatsAppSettingsCard } from '../components/WhatsAppSetup.jsx';

function PageHeader({ eyebrow, title, children }) {
  return (
    <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="text-[13px] font-semibold tracking-[0.08em] text-blue uppercase">{eyebrow}</p>
        <h1 className="mt-3 font-display text-[32px] leading-[1.1] font-bold tracking-[-0.035em] text-ink sm:text-[40px]">{title}</h1>
      </div>
      {children}
    </div>
  );
}

const STATUS = {
  done: ['Ready', 'orange'],
  running: ['Editing', 'blue'],
  queued: ['Queued', 'neutral'],
  awaiting_approval: ['Needs your approval', 'blue'],
  error: ['Stopped', 'neutral'],
};

function timeAgo(ts) {
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  return `${Math.round(m / 60)} h ago`;
}

export function EditsPage() {
  const [jobs, setJobs] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    listJobs().then((r) => setJobs(r.jobs)).catch((e) => setError(e.message));
  }, []);

  const open = (id) => {
    localStorage.setItem(JOB_KEY, id);
    navigate('/studio');
  };

  return (
    <main className="min-h-[calc(100vh-4rem)] bg-canvas py-14 sm:py-20">
      <div className="mx-auto max-w-[1000px] px-5 sm:px-8">
        <PageHeader eyebrow="My edits" title="Your recent edits">
          <button type="button" onClick={() => { localStorage.removeItem(JOB_KEY); navigate('/studio'); }} className="btn-primary inline-flex h-11 items-center gap-2 rounded-[12px] px-5 text-[14px] font-medium">
            <Plus size={16} strokeWidth={1.75} aria-hidden="true" /> New edit
          </button>
        </PageHeader>
        {error && <p role="alert" className="text-[14px] text-danger">{error}</p>}
        {jobs && !jobs.length && (
          <Card className="flex flex-col items-center px-6 py-16 text-center">
            <span className="flex size-12 items-center justify-center rounded-[14px] bg-orange-tint text-orange-ink"><Film size={22} strokeWidth={1.5} aria-hidden="true" /></span>
            <h2 className="mt-5 font-display text-[22px] font-semibold tracking-[-0.02em] text-ink">No edits yet</h2>
            <p className="mt-2 max-w-[380px] text-[14px] leading-relaxed text-muted">Your edits appear here for 2 hours after you make them, then they’re deleted automatically.</p>
          </Card>
        )}
        {jobs?.length > 0 && (
          <ul className="space-y-3">
            {jobs.map((j) => {
              const [label, tone] = STATUS[j.status] || [j.status, 'neutral'];
              return (
                <li key={j.id}>
                  <button type="button" onClick={() => open(j.id)} className="flex w-full items-center gap-4 rounded-[16px] border border-line bg-white p-4 text-left shadow-[var(--shadow-card)] transition-all hover:-translate-y-px hover:shadow-[var(--shadow-lift)] sm:p-5">
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-[12px] bg-canvas text-muted"><Film size={20} strokeWidth={1.5} aria-hidden="true" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium text-ink">Styled like “{j.reference?.name || 'reference'}”</span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-[13px] text-muted">
                        <Clock size={13} strokeWidth={1.75} aria-hidden="true" /> {timeAgo(j.createdAt)} · {j.footage.length} clip{j.footage.length === 1 ? '' : 's'}{j.version > 1 ? ` · v${j.version}` : ''}
                      </span>
                    </span>
                    <Label tone={tone}>{label}</Label>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </main>
  );
}

function NotificationSettings() {
  const [prefs, setPrefs] = useState(null);
  const [meta, setMeta] = useState({});
  const [state, setState] = useState({ saving: false, saved: false, error: '' });
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    getNotifySettings()
      .then((s) => {
        setPrefs(prefsFromServer(s.prefs));
        setMeta({ accountEmail: s.accountEmail, guest: s.guest, whatsappReady: s.channels?.whatsapp !== 'none' });
      })
      .catch((e) => setState((x) => ({ ...x, error: e.message })));
  }, []);
  const save = async () => {
    setTouched(true);
    if (Object.keys(prefsErrors(prefs)).length) return;
    setState({ saving: true, saved: false, error: '' });
    try {
      const r = await saveNotifySettings(prefsPayload(prefs));
      setPrefs(prefsFromServer(r.prefs));
      setState({ saving: false, saved: true, error: '' });
    } catch (e) {
      setState({ saving: false, saved: false, error: e.message });
    }
  };
  if (!prefs) return <Card className="p-6 sm:p-8"><p className="text-[14px] text-muted">{state.error || 'Loading…'}</p></Card>;
  return (
    <Card className="p-6 sm:p-8">
      <h2 className="text-[13px] font-semibold tracking-[0.06em] text-muted uppercase">When an edit is ready</h2>
      <p className="mt-2 mb-7 text-[14px] text-muted">Your defaults for new edits. You can still change them on the upload screen.</p>
      <NotifyFields
        value={prefs}
        onChange={(v) => {
          setPrefs(v);
          setState((x) => ({ ...x, saved: false }));
        }}
        showErrors={touched}
        accountEmail={meta.accountEmail}
        guest={meta.guest}
        whatsappReady={meta.whatsappReady}
      />
      <div className="mt-8 flex flex-wrap items-center gap-4">
        <button type="button" onClick={save} disabled={state.saving} className="btn-primary inline-flex h-11 items-center rounded-[12px] px-5 text-[14px] font-medium">
          {state.saving ? 'Saving…' : 'Save notification settings'}
        </button>
        <p className="text-[13px]" aria-live="polite">
          {state.saved && <span className="text-success">Saved.</span>}
          {state.error && <span className="text-danger">{state.error}</span>}
        </p>
      </div>
      {meta.guest && <p className="mt-4 text-[12px] text-faint">Guest settings last until you close the browser.</p>}
    </Card>
  );
}

/** Style preferences remembered from editing notes (fixed labels only) with a button to forget them. */
function StyleMemoryCard() {
  const [prefs, setPrefs] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    getStyleMemory().then((r) => setPrefs(r.prefs)).catch(() => setPrefs([]));
  }, []);
  return (
    <Card className="p-6 sm:p-8">
      <h2 className="text-[13px] font-semibold tracking-[0.06em] text-muted uppercase">Style memory</h2>
      <p className="mt-3 text-[14px] leading-relaxed text-muted">
        Lasting style wishes from your notes for the editor, used as gentle hints in your next edits. Only general style
        choices are saved, never what your videos are about or anything personal.
      </p>
      {prefs === null ? null : prefs.length ? (
        <>
          <ul className="mt-4 flex flex-wrap gap-2">
            {prefs.map((p) => (
              <li key={p.key} className="rounded-full border border-line bg-canvas px-3 py-1.5 text-[13px] text-ink">{p.label}</li>
            ))}
          </ul>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await clearStyleMemory().catch(() => {});
              setPrefs([]);
              setBusy(false);
            }}
            className="mt-4 text-[14px] font-medium text-blue underline-offset-4 hover:underline disabled:opacity-50"
          >
            Forget all
          </button>
        </>
      ) : (
        <p className="mt-4 text-[14px] text-faint">Nothing saved yet.</p>
      )}
    </Card>
  );
}

const SETTINGS_TABS = [
  { key: 'account', label: 'Account' },
  { key: 'notifications', label: 'Notifications' },
];

const fmtDate = (t) => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** Settings → Account: plan, edits left per credit (free = watermarked), and past payments. */
function PlanCard({ me, guest, user }) {
  const [billing, setBilling] = useState(null);
  useEffect(() => {
    if (!user || guest) return;
    getBilling().then(setBilling).catch(() => {});
  }, [user, guest]);
  const q = me?.quota;
  const credits = (q?.credits || []).filter((c) => c.plan !== 'free' || c.total > 0);
  return (
    <Card className="p-6 sm:p-8">
      <h2 className="text-[13px] font-semibold tracking-[0.06em] text-muted uppercase">Plan and usage</h2>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[17px] font-semibold text-ink">{guest ? 'Demo' : !user ? 'Local (all features)' : `${me?.planLabel || 'Free'} plan`}</p>
        {user && <Link to="/pricing" className="rounded-full bg-orange-tint px-3 py-1 text-[12px] font-semibold text-orange-ink hover:bg-orange hover:text-white">Get more edits</Link>}
      </div>
      {q?.limited ? (
        <>
          <p className="mt-2 text-[14px] text-muted">{q.left} of {q.limit} edits left. Each edit includes up to 5 revisions. {q.left > 0 ? (q.watermark ? 'Your next edit will have the “AI Koorpu” watermark.' : 'Your next edit has no watermark.') : ''}</p>
          <ul className="mt-4 divide-y divide-line rounded-[14px] border border-line">
            {credits.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[14px]">
                <span className="font-medium text-ink">{c.label}{c.expiresAt ? <span className="font-normal text-muted"> · until {fmtDate(c.expiresAt)}</span> : null}</span>
                <span className="flex items-center gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${c.watermark ? 'bg-[#f1ede8] text-muted' : 'bg-[#e7f6ee] text-success'}`}>{c.watermark ? 'Watermark' : 'No watermark'}</span>
                  <span className="text-muted">{c.left} / {c.total} left</span>
                </span>
              </li>
            ))}
          </ul>
          {billing?.upiClaims?.some((c) => c.status !== 'approved') && (
            <ul className="mt-4 space-y-2">
              {billing.upiClaims.filter((c) => c.status !== 'approved').slice(0, 3).map((c) => (
                <li key={c.id} className={`rounded-[12px] px-4 py-3 text-[13px] ${c.status === 'pending' ? 'bg-orange-tint text-orange-ink' : 'bg-[#f1ede8] text-muted'}`}>
                  <b>{c.label} · ₹{c.amount}</b> (UPI …{c.utrEnd}): {c.status === 'pending' ? 'waiting for confirmation. Your edits unlock as soon as it’s checked.' : `not confirmed. ${c.reason || ''} Email aikoorpuofficial@gmail.com if money left your account.`}
                </li>
              ))}
            </ul>
          )}
          {billing?.isAdmin && (
            <Link to="/admin/payments" className="mt-4 inline-flex text-[13px] font-semibold text-blue hover:underline">Check UPI payments (owner) →</Link>
          )}
          {billing?.purchases?.length > 0 && (
            <div className="mt-5">
              <h3 className="text-[13px] font-semibold text-ink">Payments</h3>
              <ul className="mt-2 space-y-1.5 text-[13px] text-muted">
                {billing.purchases.map((p) => (
                  <li key={p.ref + p.startsAt} className="flex justify-between gap-3"><span>{fmtDate(p.startsAt)} · {p.planLabel} ({p.edits} edits)</span><span>₹{p.amount} · {p.ref}</span></li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <p className="mt-2 text-[14px] text-muted">No limit while running locally without sign-in.</p>
      )}
    </Card>
  );
}

/** Demo mode only: try Free, Pro or Creator without paying (judges). The server applies the chosen plan everywhere. */
function DemoPlanCard({ me, refreshMe }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const current = me?.viewAs || null;
  const choose = async (plan) => {
    setBusy(true);
    setError('');
    try {
      await setDemoPlan(plan);
      await refreshMe?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const options = [[null, `My plan (${PLAN_NAMES[me?.realPlan] || 'Free'})`], ['free', 'Free'], ['pro', 'Pro'], ['creator', 'Creator']];
  return (
    <Card className="border-blue/25 p-6 sm:p-8">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-[13px] font-semibold tracking-[0.06em] text-muted uppercase">View as plan</h2>
        <span className="rounded-full bg-blue px-2 py-0.5 text-[11px] font-bold tracking-[0.04em] text-white uppercase">Demo</span>
      </div>
      <p className="mt-2 text-[14px] text-muted">For the demo only: try each plan’s exports and features without paying. Edits left don’t change.</p>
      <div role="radiogroup" aria-label="View as plan" className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {options.map(([id, label]) => {
          const on = current === id;
          return (
            <button key={label} type="button" role="radio" aria-checked={on} disabled={busy} onClick={() => choose(id)}
              className={`h-11 rounded-[12px] border px-3 text-[14px] font-medium transition-colors disabled:opacity-60 ${on ? 'border-blue bg-blue-tint text-blue' : 'border-line text-ink hover:border-ink/30'}`}>
              {label}
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-[13px] text-muted">Now using: <b className="text-ink">{PLAN_NAMES[me?.plan] || 'Free'}</b>{current ? ' (demo)' : ''}</p>
      {error && <p role="alert" className="mt-2 text-[13px] text-[#c2410c]">{error}</p>}
    </Card>
  );
}
const PLAN_NAMES = { free: 'Free', pro: 'Pro', creator: 'Creator' };

/** Delete my account: a HIGH-risk action, so it needs the word DELETE typed out. Logged on the server. */
function DeleteAccountCard({ guest }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true);
    setError('');
    try {
      await deleteAccount(typed.trim());
      localStorage.removeItem(JOB_KEY);
      window.location.href = '/';
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <Card className="border-[#F2C4BE] p-6 sm:p-8" data-testid="delete-account">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-[13px] font-semibold tracking-[0.06em] text-danger uppercase">Delete my account</h2>
        <RiskLabel risk="high" />
      </div>
      <p className="mt-3 text-[14px] leading-relaxed text-muted">
        Removes your account{guest ? '' : ', your edit history, uploads and results, your music library and your Style Skills'} straight away. This cannot be undone.
        {!guest && ' Your row in our sign-up list is removed when you email us.'}
      </p>
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="mt-4 inline-flex h-11 items-center gap-2 rounded-[12px] border border-[#F2C4BE] px-5 text-[14px] font-medium text-danger hover:bg-[#FDECEA]">
          <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" /> Delete my account…
        </button>
      ) : (
        <div className="mt-4 rounded-[14px] bg-[#FDECEA]/60 p-4">
          <label htmlFor="confirm-delete" className="block text-[14px] font-medium text-ink">Type <b className="font-mono">DELETE</b> to confirm</label>
          <input id="confirm-delete" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false}
            className="mt-2 w-full max-w-[260px] rounded-[10px] border border-line bg-white px-3 py-2 font-mono text-[14px] text-ink outline-none focus:border-danger" />
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={go} disabled={busy || typed.trim() !== 'DELETE'}
              className="inline-flex h-11 items-center gap-2 rounded-[12px] bg-danger px-5 text-[14px] font-medium text-white disabled:opacity-40">
              {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />} Delete forever
            </button>
            <button type="button" onClick={() => { setOpen(false); setTyped(''); setError(''); }} disabled={busy} className="btn-secondary inline-flex h-11 items-center rounded-[12px] px-5 text-[14px] font-medium">Keep my account</button>
          </div>
          {error && <p role="alert" className="mt-2 text-[13px] text-danger">{error}</p>}
        </div>
      )}
    </Card>
  );
}

export function SettingsPage({ me, refreshMe }) {
  const user = me?.user;
  const guest = user?.kind === 'guest';
  const { search } = useLocation();
  const tab = queryParam(search, 'tab') === 'notifications' ? 'notifications' : 'account';
  return (
    <main className="min-h-[calc(100vh-4rem)] bg-canvas py-14 sm:py-20">
      <div className="mx-auto max-w-[760px] px-5 sm:px-8">
        <PageHeader eyebrow="Settings" title="Your account" />
        <div role="tablist" aria-label="Settings" className="mb-6 inline-flex gap-1 rounded-[14px] border border-line bg-white p-1">
          {SETTINGS_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => navigate(t.key === 'account' ? '/settings' : '/settings?tab=notifications', { replace: true })}
              className={`h-10 rounded-[10px] px-4 text-[14px] font-medium transition-colors ${tab === t.key ? 'bg-ink text-white' : 'text-muted hover:text-ink'}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {tab === 'notifications' ? (
          <div className="space-y-6">
            <WhatsAppSettingsCard guest={!me?.user || me.user.kind !== 'google'} />
            <NotificationSettings />
          </div>
        ) : (
        <div className="space-y-6">
          <Card className="p-6 sm:p-8">
            <h2 className="text-[13px] font-semibold tracking-[0.06em] text-muted uppercase">Profile</h2>
            {user ? (
              <div className="mt-5 flex items-center gap-4">
                <Avatar user={user} size={52} />
                <div className="min-w-0">
                  <p className="truncate text-[17px] font-semibold text-ink">{user.name}</p>
                  <p className="truncate text-[14px] text-muted">{guest ? 'Demo guest. This account ends when you close the browser.' : user.email}</p>
                </div>
              </div>
            ) : (
              <p className="mt-4 text-[14px] text-muted">Sign-in is switched off on this server, so you’re using AI Koorpu as the local user.</p>
            )}
          </Card>
          <PlanCard me={me} guest={guest} user={user} />
          {me?.demoMode && user && <DemoPlanCard me={me} refreshMe={refreshMe} />}
          <StyleMemoryCard />
          {user && (
            <button
              type="button"
              onClick={async () => {
                await signOut().catch(() => {});
                localStorage.removeItem(JOB_KEY);
                window.location.href = '/';
              }}
              className="btn-secondary inline-flex h-11 items-center gap-2 rounded-[12px] px-5 text-[14px] font-medium"
            >
              <LogOut size={16} strokeWidth={1.75} aria-hidden="true" /> Sign out
            </button>
          )}
          {user && <DeleteAccountCard guest={guest} />}
        </div>
        )}
      </div>
    </main>
  );
}

const LEGAL = {
  terms: {
    title: 'Terms of use',
    body: [
      ['Using AI Koorpu', 'AI Koorpu edits videos you upload, in the style of a reference video you choose. Only upload videos you own or have permission to use.'],
      ['Free edits', 'Each account gets a limited number of free edits. We may change limits or features while the product is in development.'],
      ['Your content', 'You keep all rights to your videos. You give us permission to process them only to create your edit.'],
      ['Online media', 'If you turn on online photos and videos, only openly licensed media is used, and you are responsible for keeping the credits we provide with your edit.'],
      ['No warranty', 'AI Koorpu is provided as is, without guarantees. Always check your edit before publishing it.'],
    ],
  },
  privacy: {
    title: 'Privacy policy',
    body: [
      ['What we collect', 'If you sign in with Google, we store your name, email address and profile picture. Guest accounts store nothing personal.'],
      ['Your videos', 'Uploaded videos and finished edits are stored only to make your edit and are deleted automatically within 2 hours. If we email or WhatsApp you a link to your edit, the finished edit is kept until that link expires, 48 hours after it was sent, and then deleted.'],
      ['Notes for the editor', 'Notes you write for the editor are used only to make that edit and its revisions. They are stored as plain text with the job and deleted together with its files. General style wishes from them (for example "prefers bigger captions") may be remembered to guide your next edits; you can see and clear them in Settings, and we never save personal details from your notes.'],
      ['Notifications', 'If you ask to be notified, we store the email address (and, only if you agree, the WhatsApp number) you give us and use it only to tell you when your edit is ready or did not finish. Every email has an unsubscribe link, and you can turn notifications off in Settings at any time. Watch links are private, random and expire after 48 hours.'],
      ['WhatsApp', 'If you add your WhatsApp number, we store the number, your consent and its time, whether the number is verified (after your first "Hi") and when you last messaged us, to send updates about your edits and read your replies (status, stop, approve, skip, changes, voice notes). Voice notes are turned into text on our server and deleted right away. Send STOP to turn messages off, or change or remove the number in Settings. Deleting your account deletes all of this.'],
      ['Sign-up list', 'When you sign in with Google, or join the waitlist for a paid plan, we add your email address (and, for Google sign-in, your name) to our sign-up list, kept in a private Google Sheet. We use it only to tell you about AI Koorpu, such as when paid plans open. Ask us and we will remove you.'],
      ['Payments', 'You pay by UPI straight to AI Koorpu (or through Razorpay when it is turned on). We never see your UPI PIN, card or bank details. We keep the plan, the amount and the 12-digit UPI transaction ID you enter, only to check the payment and give you your edits.'],
      ['Showcase', 'Videos on the Showcase page are added only with permission from the people in them.'],
      ['Processing', 'Your video is analysed by AI on our server to plan the edit. We don’t sell your data or use your videos for advertising.'],
      ['Cookies', 'We use one sign-in cookie to keep you logged in. No tracking or advertising cookies.'],
      ['Contact', 'Questions or deletion requests: email aikoorpuofficial@gmail.com.'],
    ],
  },
};

export function LegalPage({ kind }) {
  const page = LEGAL[kind];
  return (
    <main className="min-h-[calc(100vh-4rem)] bg-white py-14 sm:py-20">
      <article className="mx-auto max-w-[720px] px-5 sm:px-8">
        <p className="text-[13px] font-semibold tracking-[0.08em] text-blue uppercase">AI Koorpu</p>
        <h1 className="mt-3 font-display text-[36px] leading-[1.1] font-bold tracking-[-0.035em] text-ink">{page.title}</h1>
        <p className="mt-3 text-[14px] text-muted">A plain-language summary for this early version of AI Koorpu.</p>
        <div className="mt-10 space-y-8">
          {page.body.map(([h, t]) => (
            <section key={h}>
              <h2 className="font-display text-[19px] font-semibold tracking-[-0.01em] text-ink">{h}</h2>
              <p className="mt-2 text-[15px] leading-relaxed text-muted">{t}</p>
            </section>
          ))}
        </div>
      </article>
    </main>
  );
}
