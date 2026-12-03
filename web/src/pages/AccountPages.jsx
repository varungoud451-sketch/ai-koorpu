import { useEffect, useState } from 'react';
import { Film, Plus, LogOut, Clock } from 'lucide-react';
import { Card, Label } from '../components/ui.jsx';
import { Avatar } from '../components/Nav.jsx';
import { navigate } from '../lib/router.jsx';
import { listJobs, signOut } from '../lib/api.js';
import { JOB_KEY } from './StudioPage.jsx';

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

export function SettingsPage({ me }) {
  const user = me?.user;
  const guest = user?.kind === 'guest';
  return (
    <main className="min-h-[calc(100vh-4rem)] bg-canvas py-14 sm:py-20">
      <div className="mx-auto max-w-[760px] px-5 sm:px-8">
        <PageHeader eyebrow="Settings" title="Your account" />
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
          <Card className="p-6 sm:p-8">
            <h2 className="text-[13px] font-semibold tracking-[0.06em] text-muted uppercase">Plan and usage</h2>
            <div className="mt-5 flex items-center justify-between">
              <p className="text-[17px] font-semibold text-ink">{guest ? 'Demo' : 'Free plan'}</p>
              <span className="rounded-full bg-blue-tint px-2.5 py-1 text-[12px] font-medium text-blue">Pro coming soon</span>
            </div>
            {me?.quota?.limited ? (
              <>
                <p className="mt-2 text-[14px] text-muted">{me.quota.left} of {me.quota.limit} free edits left. Each edit includes up to 5 revisions.</p>
                <div className="mt-4 h-2 overflow-hidden rounded-full bg-[#ece7e1]">
                  <div className="h-full rounded-full bg-orange" style={{ width: `${(me.quota.left / me.quota.limit) * 100}%` }} />
                </div>
              </>
            ) : (
              <p className="mt-2 text-[14px] text-muted">No limit while running locally without sign-in.</p>
            )}
          </Card>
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
        </div>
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
      ['Your videos', 'Uploaded videos and finished edits are stored only to make your edit and are deleted automatically within 2 hours.'],
      ['Processing', 'Your video is analysed by AI on our server to plan the edit. We don’t sell your data or use your videos for advertising.'],
      ['Cookies', 'We use one sign-in cookie to keep you logged in. No tracking or advertising cookies.'],
      ['Contact', 'Questions or deletion requests: contact the AI Koorpu team.'],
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
