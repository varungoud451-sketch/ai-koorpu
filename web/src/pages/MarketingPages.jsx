// Public pages: Showcase ("Our edited videos"), Pricing and About us, plus the shared sections used on Home.
import { useEffect, useId, useRef, useState } from 'react';
import {
  ArrowRight, Captions, Check, ChevronDown, Clapperboard, Film, Heart, Languages, Mail, MessageSquareText, Mic, Minus,
  Play, ShieldCheck, Sparkles, Wand2, X, Zap, Eye, Lock, MapPin,
} from 'lucide-react';
import { Link } from '../lib/router.jsx';
import { getShowcase, joinWaitlist } from '../lib/api.js';
import { PLANS, COMPARE, rupees } from '../data/plans.js';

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
function WaitlistModal({ plan, onClose, defaultEmail = '' }) {
  const titleId = useId();
  const inputRef = useRef(null);
  const [email, setEmail] = useState(defaultEmail);
  const [state, setState] = useState({ busy: false, done: false, error: '' });
  useEffect(() => {
    if (!plan) return;
    const prev = document.activeElement;
    inputRef.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [plan, onClose]);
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
    <div className="fixed inset-0 z-50 flex animate-fade-in items-end justify-center bg-ink/50 p-4 backdrop-blur-[2px] sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="w-full max-w-[440px] animate-fade-up rounded-[20px] bg-white p-6 shadow-[0_24px_60px_-20px_rgba(11,18,32,.45)] sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <span className="flex size-10 items-center justify-center rounded-[12px] bg-orange-tint text-orange-ink"><Sparkles size={20} strokeWidth={1.75} aria-hidden="true" /></span>
          <button type="button" onClick={onClose} aria-label="Close" className="flex size-9 items-center justify-center rounded-full text-muted hover:bg-canvas hover:text-ink">
            <X size={18} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
        {state.done ? (
          <div role="status">
            <h2 id={titleId} className="mt-4 font-display text-[22px] font-bold tracking-[-0.02em] text-ink">You’re on the list 🎉</h2>
            <p className="mt-2 text-[14px] leading-relaxed text-muted">We’ll email {email.trim()} as soon as {plan.name} opens, with an early-member price.</p>
            <button type="button" onClick={onClose} className="btn-primary mt-6 inline-flex h-12 w-full items-center justify-center rounded-[12px] text-[15px] font-medium">Done</button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate>
            <h2 id={titleId} className="mt-4 font-display text-[22px] font-bold tracking-[-0.02em] text-ink">Join the {plan.name} waitlist</h2>
            <p className="mt-2 text-[14px] leading-relaxed text-muted">{plan.name} isn’t open yet. Leave your email and we’ll tell you first. No payment now.</p>
            <label htmlFor="waitlist-email" className="mt-5 block text-[13px] font-medium text-ink">Email</label>
            <input ref={inputRef} id="waitlist-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@gmail.com"
              aria-invalid={Boolean(state.error)} aria-describedby={state.error ? 'waitlist-error' : undefined}
              className="mt-1.5 h-12 w-full rounded-[12px] border border-line bg-white px-4 text-[15px] text-ink outline-none placeholder:text-faint focus:border-blue focus:ring-2 focus:ring-blue/20" />
            {state.error && <p id="waitlist-error" role="alert" className="mt-2 text-[13px] text-danger">{state.error}</p>}
            <button type="submit" disabled={state.busy} className="btn-primary mt-5 inline-flex h-12 w-full items-center justify-center rounded-[12px] text-[15px] font-medium">
              {state.busy ? 'Joining…' : 'Join the waitlist'}
            </button>
            <p className="mt-3 text-center text-[12px] text-faint">We only use your email to tell you about AI Koorpu. See our <Link to="/privacy" className="underline hover:text-ink">Privacy Policy</Link>.</p>
          </form>
        )}
      </div>
    </div>
  );
}

function PlanCard({ plan, yearly, onChoose, onStart }) {
  const price = yearly ? plan.yearly : plan.monthly;
  const free = plan.id === 'free';
  return (
    <div className={`relative flex flex-col rounded-[22px] border bg-white p-7 sm:p-8 ${plan.popular ? 'border-orange/50 shadow-[var(--shadow-lift)] lg:-my-3 lg:py-11' : 'border-line shadow-[var(--shadow-card)]'}`}>
      {plan.popular && <span className="absolute -top-3 left-7 rounded-full bg-orange px-3 py-1 text-[12px] font-semibold text-white shadow-[var(--shadow-float)]">Most popular</span>}
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-display text-[22px] font-semibold tracking-[-0.02em] text-ink">{plan.name}</h3>
        <span className={`rounded-full px-2.5 py-1 text-[12px] font-medium ${free ? 'bg-orange-tint text-orange-ink' : 'bg-blue-tint text-blue'}`}>{plan.status}</span>
      </div>
      <p className="mt-1.5 text-[14px] text-muted">{plan.tagline}</p>
      <p className="mt-6 flex items-baseline gap-1.5">
        <span className="font-display text-[46px] leading-none font-bold tracking-[-0.04em] text-ink">{rupees(price)}</span>
        {!free && <span className="text-[14px] text-muted">/ {yearly ? 'year' : 'month'}</span>}
      </p>
      <p className="mt-1.5 h-5 text-[13px] text-faint">{free ? 'Free forever' : yearly ? `${rupees(Math.round(plan.yearly / 12))} a month, billed yearly` : 'Planned launch price'}</p>
      <ul className="mt-6 flex-1 space-y-3">
        {plan.features.map((f) => (
          <li key={f} className="flex items-start gap-2.5 text-[15px] text-ink">
            <Check size={17} strokeWidth={2} className={`mt-0.5 shrink-0 ${free ? 'text-orange' : 'text-blue'}`} aria-hidden="true" /> {f}
          </li>
        ))}
      </ul>
      {free ? (
        <button type="button" onClick={onStart} className="btn-primary mt-8 inline-flex h-12 items-center justify-center rounded-[14px] text-[15px] font-medium">Start free</button>
      ) : (
        <button type="button" onClick={() => onChoose(plan)} className={`${plan.popular ? 'btn-blue' : 'btn-secondary'} mt-8 inline-flex h-12 items-center justify-center rounded-[14px] text-[15px] font-medium`}>
          Join the waitlist
        </button>
      )}
    </div>
  );
}

const PRICING_FAQ = [
  ['Can I really use it for free?', 'Yes. Every account gets 3 free edits with up to 5 chat revisions each, without a card.'],
  ['When do Pro and Max open?', 'Soon. Join the waitlist and we’ll email you first, with an early-member price.'],
  ['Are notes for the editor free right now?', 'Yes. During the beta everyone can use notes. Later they will be part of Pro and Max.'],
  ['Do unused edits roll over?', 'Monthly edits reset each month. Free edits never expire.'],
  ['Can I cancel anytime?', 'Yes. When paid plans open, you can cancel from Settings and keep access until the end of the period.'],
];

export function PricingSection({ onStart, me, standalone = false }) {
  const [yearly, setYearly] = useState(false);
  const [choice, setChoice] = useState(null);
  const close = () => setChoice(null);
  return (
    <section id="pricing" className={`scroll-mt-16 ${standalone ? 'bg-white py-14 sm:py-16' : 'border-t border-line bg-canvas py-24 sm:py-28'}`}>
      <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
        <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
          {standalone ? <span /> : <SectionHead eyebrow="Pricing" title="Start free. Upgrade when you’re hooked." />}
          <div className="flex items-center gap-1 self-start rounded-full border border-line bg-white p-1 text-[14px] font-medium shadow-[0_1px_2px_rgba(11,18,32,.05)]" role="group" aria-label="Billing period">
            <button type="button" aria-pressed={!yearly} onClick={() => setYearly(false)} className={`h-9 rounded-full px-4 transition-colors ${!yearly ? 'bg-ink text-white' : 'text-muted hover:text-ink'}`}>Monthly</button>
            <button type="button" aria-pressed={yearly} onClick={() => setYearly(true)} className={`flex h-9 items-center gap-2 rounded-full px-4 transition-colors ${yearly ? 'bg-ink text-white' : 'text-muted hover:text-ink'}`}>
              Yearly <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${yearly ? 'bg-white/15 text-white' : 'bg-orange-tint text-orange-ink'}`}>2 months free</span>
            </button>
          </div>
        </div>
        <div className="mt-12 grid gap-6 lg:grid-cols-3 lg:items-center">
          {PLANS.map((p) => <PlanCard key={p.id} plan={p} yearly={yearly} onChoose={setChoice} onStart={onStart} />)}
        </div>
        <p className="mt-8 flex items-center justify-center gap-2 text-center text-[13px] text-muted">
          <Lock size={14} strokeWidth={1.75} className="shrink-0 text-blue" aria-hidden="true" /> No payment is taken today. Paid plans aren’t open yet.
        </p>
      </div>
      <WaitlistModal plan={choice} onClose={close} defaultEmail={me?.user?.kind === 'google' ? me.user.email : ''} />
    </section>
  );
}

function CompareTable() {
  const cell = (v) => (v === true
    ? <Check size={18} strokeWidth={2} className="mx-auto text-success" aria-label="Included" />
    : v === false ? <Minus size={18} strokeWidth={1.75} className="mx-auto text-[#cfc7be]" aria-label="Not included" /> : <span className="text-[14px] text-ink">{v}</span>);
  return (
    <section className="bg-white pb-20 sm:pb-24">
      <div className="mx-auto max-w-[1000px] px-5 sm:px-8">
        <h2 className="font-display text-[26px] font-bold tracking-[-0.03em] text-ink">Compare plans</h2>
        <div className="mt-6 overflow-x-auto rounded-[20px] border border-line shadow-[var(--shadow-card)]">
          <table className="w-full min-w-[520px] border-collapse bg-white text-left">
            <thead>
              <tr className="border-b border-line bg-canvas text-[13px] font-semibold text-ink">
                <th scope="col" className="px-5 py-4">Feature</th>
                {PLANS.map((p) => <th key={p.id} scope="col" className="px-4 py-4 text-center">{p.name}</th>)}
              </tr>
            </thead>
            <tbody>
              {COMPARE.map((row) => (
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

export function PricingPage({ onStart, me }) {
  return (
    <main>
      <PageIntro eyebrow="Pricing" title="Simple plans for every creator." text="Start with 3 free edits. When you’re posting every week, Pro and Max give you more edits and more control." />
      <PricingSection onStart={onStart} me={me} standalone />
      <CompareTable />
      <Faq items={PRICING_FAQ} eyebrow="Pricing FAQ" title="About plans and billing." />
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
