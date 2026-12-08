// Public pages: Showcase ("Our edited videos"), Pricing and About us, plus the shared sections used on Home.
import { useEffect, useId, useRef, useState } from 'react';
import {
  ArrowRight, Captions, Check, ChevronDown, Clapperboard, Film, Heart, Languages, Mail, MessageSquareText, Mic, Minus,
  Play, ShieldCheck, Sparkles, Wand2, X, Zap, Eye, Lock, MapPin,
} from 'lucide-react';
import { Link, navigate } from '../lib/router.jsx';
import { getPlans, getShowcase, joinWaitlist, signOut } from '../lib/api.js';
import { buyProduct } from '../lib/payments.js';
import UpiPayModal from '../components/UpiPayModal.jsx';
import { COMPARE_COLUMNS, FALLBACK_PRODUCTS, ONE_TIME, RECURRING, compareRows, rupees } from '../data/plans.js';

const CONTACT_EMAIL = 'aikoorpuofficial@gmail.com';

// ---------- shared building blocks ----------
function Eyebrow({ tone = 'blue', children }) {
  return <p className={`text-[13px] font-semibold tracking-[0.08em] uppercase ${tone === 'orange' ? 'text-orange-ink' : 'text-blue'}`}>{children}</p>;
}

function PageIntro({ eyebrow, title, text, tone, children }) {
  return (
    <section className="relative overflow-hidden border-b border-line bg-canvas">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute -top-48 right-[-10%] size-[520px] rounded-full bg-orange opacity-[0.14] blur-[120px]" />
        <div className="absolute -bottom-56 left-[-10%] size-[480px] rounded-full bg-blue opacity-[0.10] blur-[120px]" />
      </div>
      <div className="relative mx-auto max-w-[1200px] px-5 pt-16 pb-14 sm:px-8 sm:pt-20 sm:pb-16">
        <div className="max-w-[720px] animate-fade-up">
          <Eyebrow tone={tone}>{eyebrow}</Eyebrow>
          <h1 className="mt-3 font-display text-[38px] leading-[1.05] font-bold tracking-[-0.04em] text-balance text-ink sm:text-[54px]">{title}</h1>
          {text && <p className="mt-5 max-w-[600px] text-[17px] leading-[1.65] text-muted">{text}</p>}
        </div>
        {children}
      </div>
    </section>
  );
}

function SectionHead({ eyebrow, title, text, tone, center = false }) {
  return (
    <div className={center ? 'mx-auto max-w-[680px] text-center' : 'max-w-[680px]'}>
      <Eyebrow tone={tone}>{eyebrow}</Eyebrow>
      <h2 className="mt-3 font-display text-[32px] leading-[1.08] font-bold tracking-[-0.035em] text-balance text-ink sm:text-[42px]">{title}</h2>
      {text && <p className="mt-4 text-[16px] leading-relaxed text-muted">{text}</p>}
    </div>
  );
}

export function CtaBand({ onStart, title = 'Your next reel is one upload away.', text = 'Three free edits. No card, no editing skills.' }) {
  return (
    <section className="bg-white py-20 sm:py-24">
      <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
        <div className="relative overflow-hidden rounded-[28px] bg-navy px-6 py-14 text-center sm:px-12 sm:py-16">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            <div className="absolute -top-32 -right-24 size-[420px] rounded-full bg-orange opacity-40 blur-[110px]" />
            <div className="absolute -bottom-40 -left-24 size-[420px] rounded-full bg-blue opacity-50 blur-[110px]" />
          </div>
          <div className="relative">
            <h2 className="mx-auto max-w-[640px] font-display text-[32px] leading-[1.08] font-bold tracking-[-0.035em] text-balance text-white sm:text-[44px]">{title}</h2>
            <p className="mx-auto mt-4 max-w-[480px] text-[16px] leading-relaxed text-white/75">{text}</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <button type="button" onClick={onStart} className="btn-primary inline-flex h-12 items-center gap-2 rounded-[14px] px-6 text-[15px] font-medium">
                Start editing free <ArrowRight size={17} strokeWidth={1.75} aria-hidden="true" />
              </button>
              <Link to="/showcase" className="inline-flex h-12 items-center rounded-[14px] border border-white/25 px-5 text-[15px] font-medium text-white transition-colors hover:bg-white/10">
                See our edits
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Faq({ items, eyebrow = 'FAQ', title = 'Questions, answered.' }) {
  return (
    <section className="border-t border-line bg-canvas py-20 sm:py-24">
      <div className="mx-auto grid max-w-[1200px] gap-10 px-5 sm:px-8 lg:grid-cols-[1fr_1.4fr] lg:gap-16">
        <SectionHead eyebrow={eyebrow} title={title} text={<>Still unsure? Email us at <a className="font-medium text-blue hover:underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</>} />
        <div className="divide-y divide-line rounded-[20px] border border-line bg-white shadow-[var(--shadow-card)]">
          {items.map(([q, a]) => (
            <details key={q} className="group px-5 sm:px-6">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-[16px] font-semibold text-ink [&::-webkit-details-marker]:hidden">
                {q}
                <ChevronDown size={18} strokeWidth={1.75} className="shrink-0 text-muted transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
              </summary>
              <p className="-mt-1 pb-5 text-[15px] leading-relaxed text-muted">{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

// ---------- Home sections ----------
const FEATURES = [
  { icon: Wand2, tone: 'blue', title: 'Copies the style you love', text: 'Pace, cuts, zoom punch-ins, caption look, colour and music energy, learned from one reference video.' },
  { icon: Languages, tone: 'orange', title: 'Speaks your language', text: 'Captions for Telugu, Hindi, Tamil, Kannada, English and mixed “Tenglish” speech.' },
  { icon: MessageSquareText, tone: 'blue', title: 'Change it by chatting', text: '“Bigger captions”, “cut the intro”. Ask in plain words and get a new version, up to five.' },
  { icon: Mic, tone: 'orange', title: 'Notes by voice or text', text: 'Tell the editor what matters before it starts. We check every request in the Quality report.' },
  { icon: Film, tone: 'blue', title: 'Free licensed B-roll', text: 'Photos and clips from open libraries, only with your approval, with credits included.' },
  { icon: Mail, tone: 'orange', title: 'Tells you when it’s done', text: 'Close the tab. We email you, and your browser can ping you, when your edit is ready.' },
];

export function Features() {
  return (
    <section className="border-t border-line bg-canvas py-24 sm:py-28">
      <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
        <SectionHead eyebrow="Why AI Koorpu" tone="orange" title="An editor that gets your style, and your language." />
        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, tone, title, text }) => (
            <div key={title} className="rounded-[20px] border border-line bg-white p-7 shadow-[var(--shadow-card)] transition-all duration-300 ease-out hover:-translate-y-1 hover:shadow-[var(--shadow-lift)]">
              <span className={`flex size-11 items-center justify-center rounded-[13px] ${tone === 'blue' ? 'bg-blue-tint text-blue' : 'bg-orange-tint text-orange-ink'}`}>
                <Icon size={21} strokeWidth={1.6} aria-hidden="true" />
              </span>
              <h3 className="mt-6 font-display text-[19px] font-semibold tracking-[-0.02em] text-ink">{title}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-muted">{text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function ShowcasePreview() {
  const videos = useShowcase();
  return (
    <section className="bg-white py-24 sm:py-28">
      <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
        <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
          <SectionHead eyebrow="Showcase" title="Edited by AI Koorpu." text="Real footage, cut in the style of a reference. Flip any card to see the raw clip." />
          <Link to="/showcase" className="btn-secondary inline-flex h-11 shrink-0 items-center gap-2 self-start rounded-[12px] px-5 text-[14px] font-medium sm:self-auto">
            See all edits <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" />
          </Link>
        </div>
        <ShowcaseGrid videos={videos === null ? null : videos.slice(0, 4)} compact />
      </div>
    </section>
  );
}

export const HOME_FAQ = [
  ['What is a reference video?', 'Any edited video whose style you like: a reel, an ad or a vlog. AI Koorpu studies how it is cut, captioned and coloured, then edits your footage the same way. It never copies the reference’s content.'],
  ['Do I need editing skills?', 'No. Upload two things, press Start and wait a few minutes. To change something, type it in the chat in plain words.'],
  ['Which languages work?', 'Telugu, Hindi, Tamil, Kannada, Malayalam, Marathi, Bengali, Gujarati and English, including mixed speech like Tenglish.'],
  ['How long does an edit take?', 'Usually a few minutes, depending on how much footage you upload. We can email you when it is ready, so you can close the tab.'],
  ['What happens to my videos?', 'They are used only to make your edit and are deleted automatically within 2 hours. We never use them to train AI.'],
  ['Is it really free?', 'Yes. Every account gets 3 free edits with up to 5 revisions each. No card needed.'],
];

export function HomeFaq() {
  return <Faq items={HOME_FAQ} />;
}

// ---------- Showcase ----------
function useShowcase() {
  const [videos, setVideos] = useState(null);
  useEffect(() => {
    let live = true;
    getShowcase()
      .then((d) => live && setVideos(d.videos || []))
      .catch(() => live && setVideos([]));
    return () => {
      live = false;
    };
  }, []);
  return videos;
}

const fmtLen = (s) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '');

function VideoCard({ video, onOpen }) {
  const [showBefore, setShowBefore] = useState(false);
  const src = showBefore && video.beforeUrl ? video.beforeUrl : video.afterUrl;
  return (
    <article className="group flex flex-col">
      <button type="button" onClick={() => onOpen(video, showBefore)} aria-label={`Play ${video.title}`}
        className="relative aspect-[9/16] overflow-hidden rounded-[22px] bg-ink shadow-[var(--shadow-card)] transition-all duration-300 ease-out group-hover:-translate-y-1 group-hover:shadow-[var(--shadow-lift)]">
        <video key={src} src={`${src}#t=0.5`} poster={showBefore ? undefined : video.posterUrl || undefined} muted playsInline preload="metadata"
          className="absolute inset-0 size-full object-cover" />
        <span aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-ink/70 via-transparent to-transparent" />
        <span aria-hidden="true" className="absolute top-1/2 left-1/2 flex size-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-ink shadow-[var(--shadow-float)] transition-transform duration-300 group-hover:scale-110">
          <Play size={22} strokeWidth={2} className="translate-x-[1px]" fill="currentColor" />
        </span>
        <span className={`absolute top-3 left-3 rounded-full px-2.5 py-1 text-[11px] font-semibold tracking-[0.04em] uppercase ${showBefore ? 'bg-white text-ink' : 'bg-orange text-white'}`}>
          {showBefore ? 'Raw clip' : 'AI edit'}
        </span>
        {video.durationSec && !showBefore && <span className="absolute right-3 bottom-3 rounded-full bg-ink/70 px-2 py-0.5 text-[12px] font-medium text-white">{fmtLen(video.durationSec)}</span>}
      </button>
      <div className="mt-3.5 flex flex-col items-start gap-2.5">
        <div className="w-full min-w-0">
          <h3 className="truncate font-display text-[17px] font-semibold tracking-[-0.02em] text-ink">{video.title}</h3>
          <p className="mt-0.5 text-[13px] text-muted">{video.categoryLabel}{video.language ? ` · ${video.language}` : ''}</p>
        </div>
        {video.beforeUrl && (
          <div className="flex shrink-0 rounded-full border border-line bg-white p-0.5 text-[12px] font-medium" role="group" aria-label="Show raw clip or AI edit">
            <button type="button" aria-pressed={showBefore} onClick={() => setShowBefore(true)} className={`rounded-full px-2.5 py-1 transition-colors ${showBefore ? 'bg-ink text-white' : 'text-muted hover:text-ink'}`}>Before</button>
            <button type="button" aria-pressed={!showBefore} onClick={() => setShowBefore(false)} className={`rounded-full px-2.5 py-1 transition-colors ${!showBefore ? 'bg-orange text-white' : 'text-muted hover:text-ink'}`}>After</button>
          </div>
        )}
      </div>
    </article>
  );
}

function PlayerModal({ open, onClose }) {
  const titleId = useId();
  const closeRef = useRef(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement;
    closeRef.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  const { video, before } = open;
  const src = before && video.beforeUrl ? video.beforeUrl : video.afterUrl;
  return (
    <div className="fixed inset-0 z-50 flex animate-fade-in items-center justify-center bg-ink/80 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="relative flex max-h-full w-full max-w-[420px] animate-fade-up flex-col">
        <div className="mb-3 flex items-center justify-between gap-3 text-white">
          <h2 id={titleId} className="truncate font-display text-[17px] font-semibold">{video.title}{before ? ' · raw clip' : ''}</h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/10 hover:bg-white/20">
            <X size={20} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
        <video src={src} poster={before ? undefined : video.posterUrl || undefined} controls autoPlay playsInline className="max-h-[80vh] w-full rounded-[20px] bg-black object-contain" />
      </div>
    </div>
  );
}

function EmptyShowcase({ compact }) {
  return (
    <div className={`${compact ? 'mt-12' : ''} grid items-center gap-8 rounded-[24px] border border-dashed border-[#ddd5cc] bg-white p-8 sm:p-10 md:grid-cols-[1fr_auto]`}>
      <div>
        <span className="flex size-11 items-center justify-center rounded-[13px] bg-orange-tint text-orange-ink"><Clapperboard size={21} strokeWidth={1.6} aria-hidden="true" /></span>
        <h3 className="mt-5 font-display text-[22px] font-semibold tracking-[-0.02em] text-ink">Our first edits are on their way.</h3>
        <p className="mt-2 max-w-[460px] text-[15px] leading-relaxed text-muted">We are picking the best edits, with permission from the people in them. Meanwhile, the quickest way to see AI Koorpu work is on your own footage.</p>
        <Link to="/studio" className="btn-primary mt-6 inline-flex h-11 items-center gap-2 rounded-[12px] px-5 text-[14px] font-medium">
          Try it free <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" />
        </Link>
      </div>
      <div className="hidden gap-3 md:flex" aria-hidden="true">
        {['from-blue to-navy', 'from-orange to-[#c2410c]', 'from-navy to-blue'].map((g, i) => (
          <div key={g} className={`relative aspect-[9/16] w-[92px] overflow-hidden rounded-[16px] bg-gradient-to-br ${g} shadow-[var(--shadow-card)] ${i === 1 ? '-translate-y-3' : ''}`}>
            <div className="absolute inset-x-2 bottom-3 space-y-1.5">
              <div className="h-1.5 w-3/4 rounded-full bg-white/80" />
              <div className="h-1.5 w-1/2 rounded-full bg-[#d4ff3a]" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ShowcaseGrid({ videos, compact = false }) {
  const [open, setOpen] = useState(null);
  if (videos === null) {
    return (
      <div className={`${compact ? 'mt-12' : ''} grid grid-cols-2 gap-x-4 gap-y-8 sm:gap-x-6 md:grid-cols-3 xl:grid-cols-4`} aria-busy="true" aria-label="Loading videos">
        {[0, 1, 2, 3].map((i) => <div key={i} className={`aspect-[9/16] animate-pulse rounded-[22px] bg-[#f1ede8] ${i === 3 ? 'md:max-xl:hidden' : ''}`} />)}
      </div>
    );
  }
  if (!videos.length) return <EmptyShowcase compact={compact} />;
  return (
    <>
      <div className={`${compact ? 'mt-12' : ''} grid grid-cols-2 gap-x-4 gap-y-8 sm:gap-x-6 md:grid-cols-3 xl:grid-cols-4`}>
        {videos.map((v, i) => (
          <div key={v.id} className={compact && i === 3 ? 'md:max-xl:hidden' : ''}>
            <VideoCard video={v} onOpen={(video, before) => setOpen({ video, before })} />
          </div>
        ))}
      </div>
      <PlayerModal open={open} onClose={() => setOpen(null)} />
    </>
  );
}

export function ShowcasePage({ onStart }) {
  const videos = useShowcase();
  const [filter, setFilter] = useState('all');
  const cats = videos ? [...new Map(videos.map((v) => [v.category, v.categoryLabel])).entries()] : [];
  const shown = videos && filter !== 'all' ? videos.filter((v) => v.category === filter) : videos;
  return (
    <main>
      <PageIntro eyebrow="Showcase" tone="orange" title="Our edited videos." text="Every video here was cut by AI Koorpu from raw footage, in the style of a reference the creator chose. Flip a card to Before to see what we started with." />
      <section className="bg-white py-14 sm:py-16">
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
          {cats.length > 1 && (
            <div className="mb-8 flex flex-wrap gap-2" role="group" aria-label="Filter by category">
              {[['all', 'All'], ...cats].map(([id, label]) => (
                <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}
                  className={`h-9 rounded-full border px-4 text-[13px] font-medium transition-colors ${filter === id ? 'border-ink bg-ink text-white' : 'border-line bg-white text-muted hover:border-[#ddd5cc] hover:text-ink'}`}>
                  {label}
                </button>
              ))}
            </div>
          )}
          <ShowcaseGrid videos={shown} />
        </div>
      </section>
      <CtaBand onStart={onStart} title="Want yours to look like this?" />
    </main>
  );
}

// ---------- Pricing ----------
function PlanModal({ titleId, onClose, children, icon: Icon = Sparkles, tone = 'orange' }) {
  const closeRef = useRef(null);
  useEffect(() => {
    const prev = document.activeElement;
    closeRef.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex animate-fade-in items-end justify-center bg-ink/50 p-4 backdrop-blur-[2px] sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="w-full max-w-[440px] animate-fade-up rounded-[20px] bg-white p-6 shadow-[0_24px_60px_-20px_rgba(11,18,32,.45)] sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <span className={`flex size-10 items-center justify-center rounded-[12px] ${tone === 'green' ? 'bg-[#e7f6ee] text-success' : 'bg-orange-tint text-orange-ink'}`}><Icon size={20} strokeWidth={1.75} aria-hidden="true" /></span>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="flex size-9 items-center justify-center rounded-full text-muted hover:bg-canvas hover:text-ink">
            <X size={18} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function WaitlistModal({ plan, onClose, defaultEmail = '' }) {
  const titleId = useId();
  const [email, setEmail] = useState(defaultEmail);
  const [state, setState] = useState({ busy: false, done: false, error: '' });
  if (!plan) return null;
  const submit = async (e) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email.trim())) return setState({ busy: false, done: false, error: 'Enter a valid email address, like name@gmail.com.' });
    setState({ busy: true, done: false, error: '' });
    try {
      await joinWaitlist(email.trim(), plan.id);
      setState({ busy: false, done: true, error: '' });
    } catch (err) {
      setState({ busy: false, done: false, error: err.message });
    }
  };
  return (
    <PlanModal titleId={titleId} onClose={onClose}>
      {state.done ? (
        <div role="status">
          <h2 id={titleId} className="mt-4 font-display text-[22px] font-bold tracking-[-0.02em] text-ink">You’re on the list 🎉</h2>
          <p className="mt-2 text-[14px] leading-relaxed text-muted">We’ll email {email.trim()} as soon as payments open for {plan.name}.</p>
          <button type="button" onClick={onClose} className="btn-primary mt-6 inline-flex h-12 w-full items-center justify-center rounded-[12px] text-[15px] font-medium">Done</button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate>
          <h2 id={titleId} className="mt-4 font-display text-[22px] font-bold tracking-[-0.02em] text-ink">{plan.name} opens soon</h2>
          <p className="mt-2 text-[14px] leading-relaxed text-muted">Payments aren’t switched on yet. Leave your email and we’ll tell you first.</p>
          <label htmlFor="waitlist-email" className="mt-5 block text-[13px] font-medium text-ink">Email</label>
          <input autoFocus id="waitlist-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@gmail.com"
            aria-invalid={Boolean(state.error)} aria-describedby={state.error ? 'waitlist-error' : undefined}
            className="mt-1.5 h-12 w-full rounded-[12px] border border-line bg-white px-4 text-[15px] text-ink outline-none placeholder:text-faint focus:border-blue focus:ring-2 focus:ring-blue/20" />
          {state.error && <p id="waitlist-error" role="alert" className="mt-2 text-[13px] text-danger">{state.error}</p>}
          <button type="submit" disabled={state.busy} className="btn-primary mt-5 inline-flex h-12 w-full items-center justify-center rounded-[12px] text-[15px] font-medium">
            {state.busy ? 'Joining…' : 'Join the waitlist'}
          </button>
          <p className="mt-3 text-center text-[12px] text-faint">We only use your email to tell you about AI Koorpu. See our <Link to="/privacy" className="underline hover:text-ink">Privacy Policy</Link>.</p>
        </form>
      )}
    </PlanModal>
  );
}

/** After a payment, or when a guest/problem needs explaining. */
function PurchaseNotice({ notice, onClose }) {
  const titleId = useId();
  if (!notice) return null;
  if (notice.kind === 'paid') {
    const q = notice.billing?.quota;
    return (
      <PlanModal titleId={titleId} onClose={onClose} icon={Check} tone="green">
        <div role="status">
          <h2 id={titleId} className="mt-4 font-display text-[22px] font-bold tracking-[-0.02em] text-ink">Payment received 🎉</h2>
          <p className="mt-2 text-[14px] leading-relaxed text-muted">
            {notice.label} is active. {q?.left != null ? `You have ${q.left} edit${q.left === 1 ? '' : 's'} left, ` : ''}and your next edits have no watermark.
          </p>
          <Link to="/studio" onClick={onClose} className="btn-primary mt-6 inline-flex h-12 w-full items-center justify-center gap-2 rounded-[12px] text-[15px] font-medium">
            Start editing <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" />
          </Link>
        </div>
      </PlanModal>
    );
  }
  if (notice.kind === 'guest') {
    return (
      <PlanModal titleId={titleId} onClose={onClose} icon={Lock}>
        <h2 id={titleId} className="mt-4 font-display text-[22px] font-bold tracking-[-0.02em] text-ink">Sign in with Google to buy</h2>
        <p className="mt-2 text-[14px] leading-relaxed text-muted">Guest accounts end when you close the browser, so a purchase could be lost. Sign in with Google and it stays with your account.</p>
        <button type="button" onClick={notice.onSwitch} className="btn-primary mt-6 inline-flex h-12 w-full items-center justify-center rounded-[12px] text-[15px] font-medium">Sign in with Google</button>
      </PlanModal>
    );
  }
  return (
    <PlanModal titleId={titleId} onClose={onClose} icon={Sparkles}>
      <h2 id={titleId} className="mt-4 font-display text-[22px] font-bold tracking-[-0.02em] text-ink">{notice.title || 'Payment not completed'}</h2>
      <p role="alert" className="mt-2 text-[14px] leading-relaxed text-muted">{notice.text}</p>
      <button type="button" onClick={onClose} className="btn-secondary mt-6 inline-flex h-12 w-full items-center justify-center rounded-[12px] text-[15px] font-medium">OK</button>
    </PlanModal>
  );
}

function usePlans() {
  const [data, setData] = useState({ products: FALLBACK_PRODUCTS, freeEdits: 3, payments: 'off', loaded: false });
  useEffect(() => {
    let live = true;
    getPlans().then((d) => live && setData({ ...d, loaded: true })).catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  const byId = Object.fromEntries(data.products.map((p) => [p.id, p]));
  return { ...data, byId };
}

const PRODUCT_LABEL = { feel_it: 'Feel It', pro_month: 'Pro for 1 month', pro_year: 'Pro for 1 year', creator_month: 'Creator for 1 month', creator_year: 'Creator for 1 year' };

/** Buying: sign-in checks, the Razorpay window, and what to show afterwards. */
function usePurchase({ me, refreshMe, payments, byId = {} }) {
  const [buying, setBuying] = useState(null);
  const [notice, setNotice] = useState(null);
  const [waitlist, setWaitlist] = useState(null);
  const [upi, setUpi] = useState(null);
  const buy = async (productId, planName) => {
    if (buying) return;
    // Payments off, or the plan has no price yet ("₹ --" in src/config/plans.js): join the waitlist instead.
    if (payments === 'off' || byId[productId]?.forSale === false) return setWaitlist({ id: productId.startsWith('creator') ? 'creator' : productId.startsWith('pro') ? 'pro' : 'feel_it', name: planName });
    if (!me?.user) return navigate(`/signin?next=${encodeURIComponent(`/pricing?buy=${productId}`)}`);
    const toGoogle = async () => {
      await signOut().catch(() => {});
      window.location.href = `/signin?next=${encodeURIComponent(`/pricing?buy=${productId}`)}`;
    };
    if (me.user.kind === 'guest') return setNotice({ kind: 'guest', onSwitch: toGoogle });
    if (payments === 'upi') return setUpi(productId);
    setBuying(productId);
    try {
      const r = await buyProduct(productId);
      if (r.status === 'paid') {
        setNotice({ kind: 'paid', label: PRODUCT_LABEL[productId] || 'Your plan', billing: r.billing });
        refreshMe?.();
      }
    } catch (err) {
      if (err.code === 'google_required') setNotice({ kind: 'guest', onSwitch: toGoogle });
      else setNotice({ kind: 'error', title: err.code === 'already_bought' ? 'Already bought' : undefined, text: err.message });
    } finally {
      setBuying(null);
    }
  };
  const modals = (
    <>
      <PurchaseNotice notice={notice} onClose={() => setNotice(null)} />
      {upi && (
        <UpiPayModal productId={upi} onClose={() => setUpi(null)}
          onPaid={(billing) => {
            setNotice({ kind: 'paid', label: PRODUCT_LABEL[upi] || 'Your plan', billing });
            setUpi(null);
            refreshMe?.();
          }} />
      )}
      <WaitlistModal plan={waitlist} onClose={() => setWaitlist(null)} defaultEmail={me?.user?.kind === 'google' ? me.user.email : ''} />
    </>
  );
  return { buy, buying, modals };
}

function Chip({ children, off }) {
  return (
    <li className="flex items-center gap-1.5 text-[13px] text-ink">
      <span className={`flex size-4 shrink-0 items-center justify-center rounded-full ${off ? 'bg-[#f1ede8] text-muted' : 'bg-success text-white'}`} aria-hidden="true">
        <Check size={10} strokeWidth={3} />
      </span>
      {children}
    </li>
  );
}

function OneTimeRow({ item, price, edits, onAction, busy, highlight, owned }) {
  return (
    <div className={`grid gap-5 rounded-[22px] border p-6 sm:p-7 md:grid-cols-[1fr_auto] md:items-center ${highlight ? 'border-orange/40 bg-orange-tint/60 shadow-[var(--shadow-card)]' : 'border-line bg-white shadow-[var(--shadow-card)]'}`}>
      <div>
        <h3 className="font-display text-[20px] font-semibold tracking-[-0.02em] text-ink">
          {item.name} <span className={`font-normal italic ${highlight ? 'text-orange-ink' : 'text-success'}`}>· {item.tagline}</span>
        </h3>
        <p className="mt-1 text-[14px] text-muted">{item.text}</p>
        <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2">
          {item.chips(edits).map((c) => <Chip key={c} off={c.includes('watermark') && !c.startsWith('No')}>{c}</Chip>)}
        </ul>
      </div>
      <div className="flex items-center justify-between gap-5 md:justify-end">
        <p className="flex items-baseline gap-1.5">
          <span className="font-display text-[34px] leading-none font-bold tracking-[-0.04em] text-ink">{rupees(price)}</span>
          <span className="text-[13px] text-muted">{item.unit}</span>
        </p>
        <button type="button" onClick={onAction} disabled={busy || owned}
          className={`${highlight ? 'btn-primary' : 'btn-secondary'} inline-flex h-12 min-w-[140px] items-center justify-center rounded-[14px] px-6 text-[15px] font-medium`}>
          {owned ? 'Bought ✓' : busy ? 'Opening…' : item.id === 'free' ? 'Start free' : `Get ${item.name}`}
        </button>
      </div>
    </div>
  );
}

function RecurringCard({ item, product, period, onBuy, busy }) {
  if (!product) return null;
  return (
    <div className={`relative flex flex-col rounded-[22px] border bg-white p-7 sm:p-8 ${item.popular ? 'border-orange/50 shadow-[var(--shadow-lift)]' : 'border-line shadow-[var(--shadow-card)]'}`}>
      {item.popular && <span className="absolute -top-3 left-7 rounded-full bg-orange px-3 py-1 text-[12px] font-semibold text-white shadow-[var(--shadow-float)]">Most popular</span>}
      <h3 className="font-display text-[22px] font-semibold tracking-[-0.02em] text-ink">{item.name}</h3>
      <p className="mt-1 text-[14px] text-muted">{item.tagline}</p>
      <p className="mt-6 flex items-baseline gap-1.5">
        <span className="font-display text-[46px] leading-none font-bold tracking-[-0.04em] text-ink">{rupees(product.amount)}</span>
        <span className="text-[14px] text-muted">/ {period}</span>
      </p>
      <p className="mt-1.5 text-[13px] text-faint">{!product.forSale ? 'Price coming soon' : period === 'year' ? `${rupees(Math.round(product.amount / 12))} a month, paid once for the year` : 'Paid once for 30 days'}</p>
      <ul className="mt-6 flex-1 space-y-3 border-t border-line pt-6">
        {item.features(product.edits, period).map((f) => (
          <li key={f} className="flex items-start gap-2.5 text-[15px] text-ink">
            <Check size={17} strokeWidth={2} className="mt-0.5 shrink-0 text-blue" aria-hidden="true" /> {f}
          </li>
        ))}
      </ul>
      <button type="button" onClick={onBuy} disabled={busy}
        className={`${item.popular ? 'btn-primary' : 'btn-blue'} mt-8 inline-flex h-12 items-center justify-center rounded-[14px] text-[15px] font-medium`}>
        {busy ? 'Opening…' : product.forSale ? `Get Koorpu Ai ${item.id}` : 'Join the waitlist'}
      </button>
      <p className="mt-2 text-center text-[12px] text-faint">One-time payment · no auto-renew · no mandate</p>
    </div>
  );
}

const PRICING_FAQ = [
  ['Is there a free plan?', 'Yes. Every account gets 3 free edits with up to 5 chat revisions each. Free edits have a small “AI Koorpu” watermark in the corner.'],
  ['What is Feel It?', 'A one-time ₹25 pack of 3 edits without the watermark. It never expires and can be bought once per account.'],
  ['How do I pay?', 'Click “Get Koorpu Ai pro” or “Get Koorpu Ai creator” and the Razorpay payment window opens for the exact amount: UPI, cards, netbanking or wallets. Your edits are added as soon as the payment is confirmed. Right now payments run in Razorpay test mode, so no real money is taken.'],
  ['Will I be charged again automatically?', 'No. Every payment is one-time: no auto-renew and no mandate. Buy again only when you want more.'],
  ['What happens to unused edits?', 'Free and Feel It edits never expire. Pro and Creator edits can be used within 30 days (or a year, for yearly plans).'],
  ['Does buying remove the watermark from old edits?', 'Edits you make after buying have no watermark. Edits already made with free credits keep it.'],
];

export function PricingSection({ onStart, me, refreshMe, standalone = false, autoBuy = null }) {
  const plans = usePlans();
  const [yearly, setYearly] = useState(false);
  const { buy, buying, modals } = usePurchase({ me, refreshMe, payments: plans.payments, byId: plans.byId });
  const period = yearly ? 'year' : 'month';
  const ownsFeelIt = me?.quota?.credits?.some((c) => c.plan === 'feel_it');

  // Back from sign-in with ?buy=<product>: open the payment window once.
  const autoDone = useRef(false);
  useEffect(() => {
    if (!autoBuy || autoDone.current || !plans.loaded || !me) return;
    autoDone.current = true;
    window.history.replaceState(null, '', '/pricing');
    if (me.user?.kind === 'google') buy(autoBuy, PRODUCT_LABEL[autoBuy]);
  }, [autoBuy, plans.loaded, me]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section id="pricing" className={`scroll-mt-16 ${standalone ? 'bg-white py-14 sm:py-16' : 'border-t border-line bg-canvas py-24 sm:py-28'}`}>
      <div className="mx-auto max-w-[1100px] px-5 sm:px-8">
        {!standalone && <SectionHead eyebrow="Pricing" title="Start free. Pay only when you want more." />}
        {plans.payments === 'test' && (
          <p className="mt-6 inline-flex items-center gap-2 rounded-full bg-blue-tint px-3 py-1 text-[12px] font-medium text-blue">Test mode: payments use Razorpay test keys, no real money is taken.</p>
        )}

        <h3 className={`${standalone ? '' : 'mt-12'} font-display text-[18px] font-semibold text-ink`}>Pay once</h3>
        <div className="mt-4 space-y-4">
          <OneTimeRow item={ONE_TIME[0]} price={0} edits={plans.freeEdits} onAction={onStart} />
          <OneTimeRow item={ONE_TIME[1]} price={plans.byId.feel_it?.amount ?? 25} edits={plans.byId.feel_it?.edits ?? 3} highlight
            onAction={() => buy('feel_it', 'Feel It')} busy={buying === 'feel_it'} owned={ownsFeelIt} />
        </div>

        <div className="mt-14 flex flex-wrap items-center justify-between gap-4">
          <h3 className="font-display text-[18px] font-semibold text-ink">Monthly plans</h3>
          <div className="flex items-center gap-1 rounded-full border border-line bg-white p-1 text-[14px] font-medium shadow-[0_1px_2px_rgba(11,18,32,.05)]" role="group" aria-label="Billing period">
            <button type="button" aria-pressed={!yearly} onClick={() => setYearly(false)} className={`h-9 rounded-full px-4 transition-colors ${!yearly ? 'bg-ink text-white' : 'text-muted hover:text-ink'}`}>Monthly</button>
            <button type="button" aria-pressed={yearly} onClick={() => setYearly(true)} className={`flex h-9 items-center gap-2 rounded-full px-4 transition-colors ${yearly ? 'bg-ink text-white' : 'text-muted hover:text-ink'}`}>
              Yearly <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${yearly ? 'bg-white/15 text-white' : 'bg-orange-tint text-orange-ink'}`}>2 months free</span>
            </button>
          </div>
        </div>
        <div className="mt-6 grid gap-6 md:grid-cols-2">
          {RECURRING.map((item) => {
            const id = `${item.id}_${period}`;
            return <RecurringCard key={item.id} item={item} period={period} product={plans.byId[id]} onBuy={() => buy(id, item.name)} busy={buying === id} />;
          })}
        </div>
        <p className="mt-8 flex items-center justify-center gap-2 text-center text-[13px] text-muted">
          <ShieldCheck size={15} strokeWidth={1.75} className="shrink-0 text-blue" aria-hidden="true" />
          {plans.payments === 'off' ? 'Payments open soon. Join the waitlist from any paid plan.'
            : plans.payments === 'upi' ? 'Pay by UPI with Google Pay, PhonePe, Paytm or any UPI app. Edits unlock once we confirm your payment.'
              : 'Secure payments by Razorpay: UPI QR, UPI apps, cards, netbanking and wallets.'}
        </p>
      </div>
      {modals}
    </section>
  );
}

function CompareTable() {
  const plans = usePlans();
  const cell = (v) => (v === true
    ? <Check size={18} strokeWidth={2} className="mx-auto text-success" aria-label="Yes" />
    : v === false ? <Minus size={18} strokeWidth={1.75} className="mx-auto text-[#cfc7be]" aria-label="No" /> : <span className="text-[14px] text-ink">{v}</span>);
  return (
    <section className="bg-white pb-20 sm:pb-24">
      <div className="mx-auto max-w-[1000px] px-5 sm:px-8">
        <h2 className="font-display text-[26px] font-bold tracking-[-0.03em] text-ink">Compare plans</h2>
        <div className="mt-6 overflow-x-auto rounded-[20px] border border-line shadow-[var(--shadow-card)]">
          <table className="w-full min-w-[560px] border-collapse bg-white text-left">
            <thead>
              <tr className="border-b border-line bg-canvas text-[13px] font-semibold text-ink">
                <th scope="col" className="px-5 py-4">Feature</th>
                {COMPARE_COLUMNS.map((c) => <th key={c} scope="col" className="px-4 py-4 text-center">{c}</th>)}
              </tr>
            </thead>
            <tbody>
              {compareRows(plans.freeEdits, plans.byId).map((row) => (
                <tr key={row.label} className="border-b border-line last:border-0">
                  <th scope="row" className="px-5 py-3.5 text-[14px] font-normal text-muted">{row.label}</th>
                  {row.values.map((v, i) => <td key={i} className="px-4 py-3.5 text-center">{cell(v)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

export function PricingPage({ onStart, me, refreshMe, search = '' }) {
  const autoBuy = new URLSearchParams(search).get('buy');
  return (
    <main>
      <PageIntro eyebrow="Pricing" title="Simple plans for every creator." text="Start with 3 free edits. Remove the watermark for ₹25, or pick Pro or Creator for HD exports, your own music and Style Skills. Every payment is one-time." />
      <PricingSection onStart={onStart} me={me} refreshMe={refreshMe} standalone autoBuy={autoBuy && /^[a-z_]{3,20}$/.test(autoBuy) ? autoBuy : null} />
      <CompareTable />
      <Faq items={PRICING_FAQ} eyebrow="Pricing FAQ" title="About plans and payments." />
    </main>
  );
}

// ---------- About ----------
const VALUES = [
  { icon: Heart, title: 'Made for local creators', text: 'Doctors, teachers, shop owners and creators deserve reels that look professional, in their own language.' },
  { icon: Eye, title: 'You stay in control', text: 'You choose the style, approve every online clip and ask for changes until it feels right.' },
  { icon: ShieldCheck, title: 'Private by default', text: 'Your footage is used only for your edit, deleted within 2 hours, and never used to train AI.' },
];

const HOW_AI = [
  { icon: Clapperboard, title: 'Studies the reference', text: 'Measures cut rhythm, zooms, caption style, colour and music energy, as rules, not copies.' },
  { icon: Captions, title: 'Reads your footage', text: 'Transcribes every clip in your language and finds the strongest moments and the dead air.' },
  { icon: Wand2, title: 'Plans and renders', text: 'Writes a full edit plan over your whole footage, then renders it with captions, B-roll and grade.' },
  { icon: Zap, title: 'Checks its work', text: 'A second AI pass reviews the result against your notes, and you can refine it by chat.' },
];

export function AboutPage({ onStart }) {
  return (
    <main>
      <PageIntro eyebrow="About us" tone="orange" title="A professional editor for everyone who has something to say."
        text="AI Koorpu started in Hyderabad with a simple idea: if you can show us an edit you love, we can cut your footage the same way. “Koorpu” (కూర్పు) is the Telugu word for film editing." />

      <section className="bg-white py-20 sm:py-24">
        <div className="mx-auto grid max-w-[1200px] gap-12 px-5 sm:px-8 lg:grid-cols-2 lg:gap-16">
          <div>
            <Eyebrow>Our story</Eyebrow>
            <h2 className="mt-3 font-display text-[30px] leading-[1.1] font-bold tracking-[-0.035em] text-ink sm:text-[38px]">Great reels shouldn’t need a full-time editor.</h2>
          </div>
          <div className="space-y-4 text-[16px] leading-[1.75] text-muted">
            <p>Clinics, coaches and small businesses record good videos every day, then wait days for an editor, or never post at all. Editing tools assume you already know how to edit, and most AI tools only understand English.</p>
            <p>So we built an editor that learns from an example instead of a manual. You bring a reference you like and your raw clips. AI Koorpu handles the cutting, captions in your language, B-roll and colour, and you fine-tune it by simply asking.</p>
            <p className="font-medium text-ink">Our mission: help every voice in India post like a pro, in minutes, in their own language.</p>
          </div>
        </div>
      </section>

      <section className="border-t border-line bg-canvas py-20 sm:py-24">
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
          <SectionHead eyebrow="What we believe" tone="orange" title="Three promises we build around." />
          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {VALUES.map(({ icon: Icon, title, text }) => (
              <div key={title} className="rounded-[20px] border border-line bg-white p-7 shadow-[var(--shadow-card)]">
                <span className="flex size-11 items-center justify-center rounded-[13px] bg-orange-tint text-orange-ink"><Icon size={21} strokeWidth={1.6} aria-hidden="true" /></span>
                <h3 className="mt-6 font-display text-[19px] font-semibold tracking-[-0.02em] text-ink">{title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-muted">{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="bg-white py-20 sm:py-24">
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
          <SectionHead eyebrow="How the AI works" title="From raw clips to a finished reel." />
          <ol className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {HOW_AI.map(({ icon: Icon, title, text }, i) => (
              <li key={title} className="relative rounded-[20px] border border-line bg-white p-7 shadow-[var(--shadow-card)]">
                <div className="flex items-center justify-between">
                  <span className="flex size-11 items-center justify-center rounded-[13px] bg-blue-tint text-blue"><Icon size={21} strokeWidth={1.6} aria-hidden="true" /></span>
                  <span className="font-display text-[14px] font-semibold text-faint">0{i + 1}</span>
                </div>
                <h3 className="mt-6 font-display text-[18px] font-semibold tracking-[-0.02em] text-ink">{title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-muted">{text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="border-t border-line bg-canvas py-20 sm:py-24">
        <div className="mx-auto grid max-w-[1200px] gap-6 px-5 sm:px-8 md:grid-cols-2">
          <div className="rounded-[22px] bg-navy p-8 text-white sm:p-10">
            <ShieldCheck size={26} strokeWidth={1.5} className="text-[#9db0ff]" aria-hidden="true" />
            <h2 className="mt-5 font-display text-[26px] leading-[1.15] font-bold tracking-[-0.03em]">Our privacy promise</h2>
            <ul className="mt-5 space-y-3 text-[15px] text-white/80">
              {['Your videos are deleted automatically within 2 hours.', 'We never use your footage to train AI.', 'The AI that edits has no internet access while it works.', 'Online clips are added only after you approve them.'].map((t) => (
                <li key={t} className="flex items-start gap-2.5"><Check size={17} strokeWidth={2} className="mt-0.5 shrink-0 text-[#d4ff3a]" aria-hidden="true" />{t}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-[22px] border border-line bg-white p-8 shadow-[var(--shadow-card)] sm:p-10">
            <Mail size={26} strokeWidth={1.5} className="text-orange" aria-hidden="true" />
            <h2 className="mt-5 font-display text-[26px] leading-[1.15] font-bold tracking-[-0.03em] text-ink">Talk to us</h2>
            <p className="mt-3 text-[15px] leading-relaxed text-muted">Questions, partnerships, or a clinic that wants a demo? We read every message.</p>
            <a href={`mailto:${CONTACT_EMAIL}`} className="btn-secondary mt-6 inline-flex h-11 max-w-full items-center gap-2 rounded-[12px] px-5 text-[14px] font-medium">
              <Mail size={16} strokeWidth={1.75} aria-hidden="true" /> <span className="truncate">{CONTACT_EMAIL}</span>
            </a>
            <p className="mt-6 flex items-center gap-2 text-[14px] text-muted"><MapPin size={16} strokeWidth={1.75} className="text-blue" aria-hidden="true" /> Hyderabad, India</p>
          </div>
        </div>
      </section>

      <CtaBand onStart={onStart} />
    </main>
  );
}

export function NotFoundPage() {
  return (
    <main className="flex min-h-[60vh] items-center justify-center bg-canvas px-5 py-24">
      <div className="max-w-[440px] text-center">
        <p className="font-display text-[64px] leading-none font-bold tracking-[-0.04em] text-orange">404</p>
        <h1 className="mt-4 font-display text-[26px] font-bold tracking-[-0.03em] text-ink">This page isn’t in the edit.</h1>
        <p className="mt-2 text-[15px] text-muted">The link may be old or mistyped.</p>
        <Link to="/" className="btn-primary mt-6 inline-flex h-11 items-center rounded-[12px] px-5 text-[14px] font-medium">Go to Home</Link>
      </div>
    </main>
  );
}
