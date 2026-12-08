import { useId } from 'react';
import { Globe, Ruler, ClipboardCheck } from 'lucide-react';
import { Card } from './ui.jsx';

export const LENGTHS = [
  { value: 'footage', label: 'Follow my footage', hint: 'No limit. The length comes from your footage, minus pauses and mistakes.' },
  { value: '60', label: 'Up to 60s', hint: 'Keeps the strongest moments so the edit is at most 60 seconds.' },
  { value: '90', label: 'Up to 90s', hint: 'Keeps the strongest moments so the edit is at most 90 seconds.' },
  { value: '180', label: 'Up to 3 min', hint: 'Keeps the strongest moments so the edit is at most 3 minutes.' },
];

function Segmented({ value, onChange, labelId }) {
  return (
    <div role="radiogroup" aria-labelledby={labelId} className="grid grid-cols-2 gap-1 rounded-[14px] border border-line bg-canvas p-1 sm:grid-cols-4">
      {LENGTHS.map((o) => {
        const active = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => {
              const i = LENGTHS.findIndex((x) => x.value === value);
              if (e.key === 'ArrowRight' || e.key === 'ArrowDown') onChange(LENGTHS[(i + 1) % LENGTHS.length].value);
              if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') onChange(LENGTHS[(i + LENGTHS.length - 1) % LENGTHS.length].value);
            }}
            tabIndex={active ? 0 : -1}
            className={`h-10 rounded-[10px] px-3 text-[13px] font-medium whitespace-nowrap transition-all duration-200 ${
              active ? 'bg-white text-ink shadow-[0_1px_3px_rgba(11,18,32,.12)]' : 'text-muted hover:text-ink'
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Toggle({ checked, onChange, labelledBy, describedBy }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      onClick={() => onChange(!checked)}
      className={`relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 ${checked ? 'bg-orange' : 'bg-[#e4ddd4]'}`}
    >
      <span
        className={`absolute top-1 left-1 size-5 rounded-full bg-white shadow-[0_1px_3px_rgba(11,18,32,.25)] transition-transform duration-200 ease-[var(--ease-spring)] ${
          checked ? 'translate-x-5' : ''
        }`}
      />
    </button>
  );
}

export default function EditOptions({ options, onChange, sources }) {
  const lenId = useId();
  const netId = useId();
  const netDesc = useId();
  const revId = useId();
  const revDesc = useId();
  const hint = LENGTHS.find((l) => l.value === options.outputLength)?.hint;
  return (
    <Card className="grid gap-8 p-5 sm:p-8 lg:grid-cols-[1.2fr_1fr] lg:gap-10">
      <div>
        <div className="flex items-center gap-2">
          <Ruler size={16} strokeWidth={1.75} className="text-muted" aria-hidden="true" />
          <h3 id={lenId} className="text-[15px] font-semibold text-ink">Output length</h3>
        </div>
        <div className="mt-4">
          <Segmented value={options.outputLength} onChange={(v) => onChange({ ...options, outputLength: v })} labelId={lenId} />
        </div>
        <p className="mt-3 text-[13px] leading-relaxed text-muted" aria-live="polite">{hint} The reference only sets the style, never the length.</p>
      </div>

      <div className="lg:border-l lg:border-line lg:pl-10">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Globe size={16} strokeWidth={1.75} className="text-muted" aria-hidden="true" />
              <h3 id={netId} className="text-[15px] font-semibold text-ink">Let AI Koorpu find photos and videos online</h3>
            </div>
            <p id={netDesc} className="mt-2 text-[13px] leading-relaxed text-muted">
              Medium risk: downloads need your approval. You pick from real thumbnails before anything is downloaded. Only openly licensed media (public domain, CC0, CC BY, CC BY-SA) is used, with credits.
            </p>
          </div>
          <Toggle checked={options.allowInternet} onChange={(v) => onChange({ ...options, allowInternet: v })} labelledBy={netId} describedBy={netDesc} />
        </div>
        {options.allowInternet && sources?.length > 0 && (
          <p className="mt-3 animate-fade-in text-[12px] leading-relaxed text-muted">Searches: {sources.join(', ')}.</p>
        )}
        <div className="mt-6 flex items-start justify-between gap-4 border-t border-line pt-6">
          <div>
            <div className="flex items-center gap-2">
              <ClipboardCheck size={16} strokeWidth={1.75} className="text-muted" aria-hidden="true" />
              <h3 id={revId} className="text-[15px] font-semibold text-ink">Review the plan before rendering</h3>
            </div>
            <p id={revDesc} className="mt-2 text-[13px] leading-relaxed text-muted">
              The agent team pauses after planning so you can approve it, ask for a change, or cancel before anything is rendered.
            </p>
          </div>
          <Toggle checked={Boolean(options.reviewPlan)} onChange={(v) => onChange({ ...options, reviewPlan: v })} labelledBy={revId} describedBy={revDesc} />
        </div>
      </div>
    </Card>
  );
}
