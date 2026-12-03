import { Clapperboard, FolderOpen, Download, ShieldCheck } from 'lucide-react';
import { Check } from 'lucide-react';
import { Wordmark } from './Logo.jsx';
import { Link } from '../lib/router.jsx';

const STEPS = [
  {
    icon: Clapperboard,
    disc: 'bg-blue-tint text-blue',
    title: 'Upload the reference',
    text: 'Any edit you love: a reel, an ad, a vlog. We read its pace, captions, colour and music energy.',
  },
  {
    icon: FolderOpen,
    disc: 'bg-orange-tint text-orange-ink',
    title: 'Drop your raw folder',
    text: 'Pick the whole folder. Only the video files are used, and your clips stay in order.',
  },
  {
    icon: Download,
    disc: 'text-ink bg-[linear-gradient(135deg,#EAF0FF_50%,#FFF1E8_50%)]',
    title: 'Get your edit',
    text: 'Watch it next to the reference, download the MP4, or ask the assistant for changes.',
  },
];

export function HowItWorks() {
  return (
    <section id="how" className="scroll-mt-16 bg-white py-24 sm:py-32">
      <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div className="max-w-[640px]">
            <p className="text-[13px] font-semibold tracking-[0.08em] text-orange-ink uppercase">How it works</p>
            <h2 className="mt-3 font-display text-[36px] leading-[1.08] font-bold tracking-[-0.035em] text-balance text-ink sm:text-[44px]">
              Three steps. No timeline skills.
            </h2>
          </div>
          <p className="max-w-[380px] text-[16px] leading-relaxed text-muted">
            You bring the taste and the footage. AI Koorpu does the cutting, captions and colour, in the time it takes to make a coffee.
          </p>
        </div>
        <ol className="mt-12 grid gap-6 md:grid-cols-3">
          {STEPS.map(({ icon: Icon, disc, title, text }, i) => (
            <li
              key={title}
              className="group rounded-[20px] border border-line bg-white p-8 shadow-[var(--shadow-card)] transition-all duration-300 ease-out hover:-translate-y-1 hover:shadow-[var(--shadow-lift)]"
            >
              <div className="flex items-center justify-between">
                <span className={`flex size-12 items-center justify-center rounded-[14px] ${disc}`}>
                  <Icon size={22} strokeWidth={1.5} aria-hidden="true" />
                </span>
                <span className="font-display text-[14px] font-semibold text-faint">0{i + 1}</span>
              </div>
              <h3 className="mt-8 font-display text-[20px] font-semibold tracking-[-0.02em] text-ink">{title}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-muted">{text}</p>
            </li>
          ))}
        </ol>
        <p className="mt-12 flex items-center justify-center gap-2 text-center text-[14px] text-muted">
          <ShieldCheck size={17} strokeWidth={1.5} className="shrink-0 text-blue" aria-hidden="true" />
          Files are deleted automatically within 2 hours.
        </p>
      </div>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="border-t border-line bg-canvas">
      <div className="mx-auto flex max-w-[1200px] flex-col items-start justify-between gap-6 px-5 py-10 sm:flex-row sm:items-center sm:px-8">
        <Wordmark />
        <nav className="flex gap-6 text-[14px] text-muted" aria-label="Footer">
          <Link to="/#how" className="rounded-md hover:text-ink">How it works</Link>
          <Link to="/#pricing" className="rounded-md hover:text-ink">Pricing</Link>
          <Link to="/terms" className="rounded-md hover:text-ink">Terms</Link>
          <Link to="/privacy" className="rounded-md hover:text-ink">Privacy</Link>
        </nav>
        <p className="text-[13px] text-faint">© {new Date().getFullYear()} AI Koorpu</p>
      </div>
    </footer>
  );
}

const FREE = ['3 edits per account', 'Up to 5 chat revisions per edit', 'Online photos and videos with credits', 'MP4 download'];
const PRO = ['Unlimited edits', 'Longer footage and 4K export', 'Priority rendering', 'Brand kits and saved styles'];

export function Pricing({ onStart }) {
  return (
    <section id="pricing" className="scroll-mt-16 border-t border-line bg-canvas py-24 sm:py-28">
      <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
        <div className="max-w-[640px]">
          <p className="text-[13px] font-semibold tracking-[0.08em] text-blue uppercase">Pricing</p>
          <h2 className="mt-3 font-display text-[36px] leading-[1.08] font-bold tracking-[-0.035em] text-balance text-ink sm:text-[44px]">
            Start free. Upgrade when you’re hooked.
          </h2>
        </div>
        <div className="mt-12 grid gap-6 md:grid-cols-2">
          <div className="flex flex-col rounded-[20px] border border-orange/40 bg-white p-8 shadow-[var(--shadow-lift)]">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-[22px] font-semibold tracking-[-0.02em] text-ink">Free</h3>
              <span className="rounded-full bg-orange-tint px-2.5 py-1 text-[12px] font-medium text-orange-ink">Available now</span>
            </div>
            <p className="mt-4 font-display text-[44px] leading-none font-bold tracking-[-0.04em] text-ink">₹0</p>
            <ul className="mt-6 flex-1 space-y-2.5">
              {FREE.map((f) => (
                <li key={f} className="flex items-center gap-2.5 text-[15px] text-muted">
                  <Check size={16} strokeWidth={2} className="text-orange" aria-hidden="true" /> {f}
                </li>
              ))}
            </ul>
            <button type="button" onClick={onStart} className="btn-primary mt-8 inline-flex h-12 items-center justify-center rounded-[14px] text-[15px] font-medium">
              Start free
            </button>
          </div>
          <div className="flex flex-col rounded-[20px] border border-line bg-white p-8 shadow-[var(--shadow-card)]">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-[22px] font-semibold tracking-[-0.02em] text-ink">Pro</h3>
              <span className="rounded-full bg-blue-tint px-2.5 py-1 text-[12px] font-medium text-blue">Coming soon</span>
            </div>
            <p className="mt-4 font-display text-[44px] leading-none font-bold tracking-[-0.04em] text-faint">Soon</p>
            <ul className="mt-6 flex-1 space-y-2.5">
              {PRO.map((f) => (
                <li key={f} className="flex items-center gap-2.5 text-[15px] text-muted">
                  <Check size={16} strokeWidth={2} className="text-blue" aria-hidden="true" /> {f}
                </li>
              ))}
            </ul>
            <button type="button" disabled className="btn-secondary mt-8 inline-flex h-12 items-center justify-center rounded-[14px] text-[15px] font-medium">
              Coming soon
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
