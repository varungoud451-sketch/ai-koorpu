import { Scissors } from 'lucide-react';

// Decorative hero visual: the reference's cut rhythm (blue) and your footage (orange)
// snapping into the same rhythm, on a slow loop.

const CUTS = [0, 13, 24, 38, 47, 61, 72, 86, 100];
const RAW = [[0, 10], [11, 19], [31, 6], [38, 15], [54, 5], [60, 18], [80, 8], [89, 11]];
const BLUES = ['#2347FF', '#3A5BFF', '#2347FF', '#4A68FF', '#2F51FF', '#3A5BFF', '#2347FF', '#4A68FF'];
const ORANGES = ['#FF6A2B', '#FF8048', '#FF6A2B', '#FF9060', '#FF7438', '#FF8048', '#FF6A2B', '#FF9060'];

// Pseudo-random but stable "music energy" bars, louder right after each cut.
const BARS = Array.from({ length: 56 }, (_, i) => {
  const x = (i / 55) * 100;
  const nearCut = CUTS.some((c) => x - c >= 0 && x - c < 3.5);
  const base = 28 + 22 * Math.abs(Math.sin(i * 1.7)) + 14 * Math.abs(Math.sin(i * 0.43));
  return Math.min(100, nearCut ? base + 34 : base);
});

function TrackLabel({ tone, children }) {
  return (
    <div className="flex items-center gap-2 text-[12px] font-medium text-muted">
      <span className={`size-2 rounded-full ${tone === 'blue' ? 'bg-blue' : 'bg-orange'}`} />
      {children}
    </div>
  );
}

export default function TimelineVisual() {
  return (
    <div className="relative mx-auto w-full max-w-[600px]" aria-hidden="true">
      {/* Floating match badge */}
      <div className="absolute -top-5 right-4 z-20 animate-float sm:-right-5">
        <div className="tl-match flex items-center gap-2.5 rounded-full border border-line bg-white py-2 pr-4 pl-2 shadow-[var(--shadow-float)]">
          <svg width="28" height="28" viewBox="0 0 28 28" className="-rotate-90">
            <circle cx="14" cy="14" r="11" fill="none" stroke="#FFF1E8" strokeWidth="3.5" />
            <circle cx="14" cy="14" r="11" fill="none" stroke="#FF6A2B" strokeWidth="3.5" strokeLinecap="round" strokeDasharray="69.1" strokeDashoffset="4.1" />
          </svg>
          <span className="font-display text-[14px] font-bold tracking-[-0.01em] text-ink">Match 94%</span>
        </div>
      </div>

      <div className="relative rounded-[20px] border border-line bg-white p-5 shadow-[var(--shadow-lift)] sm:p-6">
        <div className="mb-5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="font-display text-[14px] font-semibold text-ink">Timeline</span>
            <span className="font-mono text-[12px] text-faint">00:24</span>
          </div>
          <span className="rounded-full bg-canvas px-2.5 py-1 text-[11px] font-medium text-muted">Cut rhythm · 8 shots</span>
        </div>

        <div className="grid grid-cols-[84px_1fr] items-center gap-x-4 gap-y-3 sm:grid-cols-[96px_1fr]">
          <div className="col-start-1 row-start-1"><TrackLabel tone="blue">Reference</TrackLabel></div>
          <div className="relative col-start-2 row-start-1 h-11">
            {CUTS.slice(0, -1).map((c, i) => (
              <div
                key={c}
                className="absolute inset-y-0 rounded-[6px] shadow-[inset_0_1px_0_rgba(255,255,255,.25)]"
                style={{ left: `calc(${c}% + 1px)`, width: `calc(${CUTS[i + 1] - c}% - 2px)`, background: BLUES[i] }}
              >
                <div className="absolute inset-x-1.5 top-1.5 h-1 rounded-full bg-white/25" />
              </div>
            ))}
          </div>

          <span className="col-start-1 row-start-2 text-[11px] text-faint">Music energy</span>
          <div className="col-start-2 row-start-2 flex h-7 items-end gap-[2px]">
            {BARS.map((h, i) => (
              <span key={i} className="flex-1 rounded-full bg-navy/15" style={{ height: `${h}%` }} />
            ))}
          </div>

          <div className="col-start-1 row-start-3"><TrackLabel tone="orange">Your footage</TrackLabel></div>
          <div className="relative col-start-2 row-start-3 h-11">
            {RAW.map(([x0, w0], i) => {
              const x1 = CUTS[i];
              const w1 = CUTS[i + 1] - CUTS[i];
              return (
                <div
                  key={i}
                  className="tl-clip rounded-[6px] shadow-[inset_0_1px_0_rgba(255,255,255,.25)]"
                  style={{
                    '--x0': `calc(${x0}% + 1px)`,
                    '--w0': `calc(${w0}% - 2px)`,
                    '--x1': `calc(${x1}% + 1px)`,
                    '--w1': `calc(${w1}% - 2px)`,
                    background: ORANGES[i],
                    animationDelay: `${i * 70}ms`,
                  }}
                >
                  <div className="absolute inset-x-1.5 top-1.5 h-1 rounded-full bg-white/25" />
                </div>
              );
            })}
          </div>

          {/* Cut guides + playhead, laid over the track column */}
          <div className="pointer-events-none relative col-start-2 row-span-3 row-start-1 h-full">
            {CUTS.slice(1, -1).map((c) => (
              <span key={c} className="tl-guide absolute -inset-y-2 border-l border-dashed border-blue/50" style={{ left: `${c}%` }} />
            ))}
            <span className="tl-playhead absolute -inset-y-3 w-px bg-ink">
              <span className="absolute -top-1 -left-[4px] size-[9px] rounded-full border-2 border-white bg-ink shadow" />
            </span>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-[84px_1fr] gap-x-4 sm:grid-cols-[96px_1fr]">
          <span />
          <div className="flex justify-between font-mono text-[10px] text-faint">
            <span>0s</span><span>6s</span><span>12s</span><span>18s</span><span>24s</span>
          </div>
        </div>
      </div>

      {/* Secondary floating card for depth */}
      <div className="absolute -bottom-12 left-4 z-10 hidden animate-float items-center gap-3 rounded-[14px] border border-line bg-white px-3.5 py-2.5 shadow-[var(--shadow-float)] [animation-delay:-2.5s] sm:-left-6 sm:flex">
        <span className="flex size-8 items-center justify-center rounded-full bg-orange-tint text-orange-ink">
          <Scissors size={15} strokeWidth={1.75} />
        </span>
        <div className="leading-tight">
          <p className="text-[12px] font-semibold text-ink">Cuts snapped to beat</p>
          <p className="text-[11px] text-muted">8 of 8 shots aligned</p>
        </div>
      </div>
    </div>
  );
}
