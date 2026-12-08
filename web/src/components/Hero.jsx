import { ArrowRight, Check, History } from 'lucide-react';
import TimelineVisual from './TimelineVisual.jsx';
import { Link } from '../lib/router.jsx';

const POINTS = ['No editing skills needed', 'Download as MP4', 'Files deleted within 2 hours'];

export default function Hero({ onStart }) {
  return (
    <section className="relative overflow-hidden">
      {/* Soft colour glows for depth */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 -right-32 size-[640px] rounded-full bg-orange opacity-[0.18] blur-[120px]" />
        <div className="absolute top-1/3 -left-48 size-[560px] rounded-full bg-blue opacity-[0.12] blur-[120px]" />
      </div>

      <div className="relative mx-auto grid max-w-[1200px] items-center gap-16 px-5 pt-16 pb-24 sm:px-8 sm:pt-20 lg:grid-cols-[1.05fr_1fr] lg:gap-12 lg:pt-24 lg:pb-32">
        <div>
          <span className="inline-flex animate-fade-up items-center gap-2 rounded-full border border-line bg-white/80 px-3 py-1.5 text-[13px] font-medium text-ink shadow-[0_1px_2px_rgba(11,18,32,.05)] backdrop-blur">
            <span className="size-1.5 rounded-full bg-orange" aria-hidden="true" />
            AI video editor
          </span>

          <h1 className="mt-6 animate-fade-up font-display text-[44px] leading-[1.02] font-bold tracking-[-0.04em] text-ink [animation-delay:80ms] sm:text-[60px] lg:text-[68px]">
            Edit <span className="marker">like the reference.</span>
            <br />
            In minutes.
          </h1>

          <p className="mt-6 max-w-[480px] animate-fade-up text-[17px] leading-[1.65] text-muted [animation-delay:160ms] sm:text-[18px]">
            Show it an edit you love and drop in your raw clips. AI Koorpu learns the pace, captions, colour and energy, then
            cuts your footage the same way.
          </p>

          <div className="mt-8 flex animate-fade-up flex-wrap items-center gap-3 [animation-delay:240ms]">
            <button type="button" onClick={onStart} className="btn-primary inline-flex h-12 items-center gap-2 rounded-[14px] px-6 text-[15px] font-medium">
              Start editing
              <ArrowRight size={17} strokeWidth={1.75} aria-hidden="true" />
            </button>
            <Link to="/showcase" className="btn-secondary inline-flex h-12 items-center rounded-[14px] px-5 text-[15px] font-medium">
              See our edits
            </Link>
            <Link to="/replay" className="inline-flex h-12 items-center gap-2 rounded-[14px] px-3 text-[15px] font-medium text-blue underline-offset-4 hover:underline" data-testid="replay-link">
              <History size={17} strokeWidth={1.75} aria-hidden="true" /> Replay a sample run
            </Link>
          </div>

          <ul className="mt-8 flex animate-fade-up flex-wrap gap-x-5 gap-y-2 [animation-delay:320ms]">
            {POINTS.map((p) => (
              <li key={p} className="flex items-center gap-1.5 text-[13px] text-muted">
                <Check size={14} strokeWidth={2} className="text-blue" aria-hidden="true" />
                {p}
              </li>
            ))}
          </ul>
        </div>

        <div className="animate-fade-up [animation-delay:200ms]">
          <TimelineVisual />
        </div>
      </div>
    </section>
  );
}
