import { Clapperboard, FolderOpen, Download, ShieldCheck } from 'lucide-react';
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

const FOOTER_LINKS = [
  ['Product', [['/#how', 'How it works'], ['/showcase', 'Showcase'], ['/pricing', 'Pricing'], ['/studio', 'Studio']]],
  ['Company', [['/about', 'About us'], ['mailto:aikoorpuofficial@gmail.com', 'Contact']]],
  ['Legal', [['/terms', 'Terms'], ['/privacy', 'Privacy']]],
];

export function Footer() {
  return (
    <footer className="border-t border-line bg-canvas">
      <div className="mx-auto grid max-w-[1200px] grid-cols-3 gap-x-6 gap-y-10 px-5 py-14 sm:px-8 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div className="col-span-3 md:col-span-1">
          <Wordmark />
          <p className="mt-4 max-w-[280px] text-[14px] leading-relaxed text-muted">Edit like the reference, in minutes. AI video editing for Indian creators, clinics and businesses.</p>
          <p className="mt-4 text-[13px] text-faint">Made in Hyderabad</p>
        </div>
        {FOOTER_LINKS.map(([title, links]) => (
          <nav key={title} aria-label={title}>
            <p className="text-[13px] font-semibold text-ink">{title}</p>
            <ul className="mt-3 space-y-2.5">
              {links.map(([to, label]) => (
                <li key={to}>
                  {to.startsWith('mailto:')
                    ? <a href={to} className="rounded-md text-[14px] text-muted hover:text-ink">{label}</a>
                    : <Link to={to} className="rounded-md text-[14px] text-muted hover:text-ink">{label}</Link>}
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-line">
        <p className="mx-auto max-w-[1200px] px-5 py-5 text-[13px] text-faint sm:px-8">© {new Date().getFullYear()} AI Koorpu. Files are deleted automatically within 2 hours.</p>
      </div>
    </footer>
  );
}
