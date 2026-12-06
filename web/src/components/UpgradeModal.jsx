import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles, X, Check, Lock } from 'lucide-react';
import { Link } from '../lib/router.jsx';
import { PLANS, RESOLUTIONS, QUALITIES, rupeesOrDash } from '../../../src/config/plans.js';

const NOTES_PERKS = ['Notes for the editor in any Indian language or English', 'Voice notes', 'A checklist of your requests in the Quality report'];

/** What a plan unlocks, in plain words (from src/config/plans.js). */
export function planPerks(id) {
  const p = PLANS[id];
  if (!p) return [];
  const list = [
    `Export in ${p.export.resolutions.map((r) => RESOLUTIONS[r].label).join(', ')} at ${p.export.fps.join(' or ')} fps`,
    `${p.export.qualities.map((q) => QUALITIES[q].label).join(', ')} quality${p.export.watermark ? '' : ', no watermark'}`,
  ];
  if (p.export.formats.includes('srt')) list.push('Caption files (SRT, VTT, text) and captions on a transparent background');
  if (p.music.uploads) list.push(`Your own music, up to ${p.music.maxTracks} tracks`);
  if (p.skills.enabled) list.push(`Style Skills that learn your editing style (up to ${p.skills.max})`);
  if (p.priority) list.push('Priority queue: your renders go first');
  return list;
}

/**
 * Shown when the user tries something their plan doesn't include.
 * With `requiredPlan` ("pro" | "creator") it names that plan and what it unlocks; without it, it explains editing notes.
 * `feature` is a short phrase for the title, e.g. "4K export". `demo` adds a hint about "View as plan" in Settings.
 */
export default function UpgradeModal({ open, onClose, feature = 'editing_notes', requiredPlan = null, demo = false }) {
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

  const notes = !requiredPlan && feature === 'editing_notes';
  const plan = PLANS[requiredPlan] || PLANS.pro;
  const price = plan.price.month;
  const perks = notes ? NOTES_PERKS : planPerks(plan.id);

  // Rendered into <body> so a transformed parent can't break "fixed" positioning.
  return createPortal(
    <div className="fixed inset-0 z-[60] flex animate-fade-in items-end justify-center bg-ink/50 p-4 backdrop-blur-[2px] sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="w-full max-w-[440px] animate-fade-up rounded-[20px] bg-white p-6 shadow-[0_24px_60px_-20px_rgba(11,18,32,.45)] sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <span className="flex size-10 items-center justify-center rounded-[12px] bg-orange-tint text-orange-ink">
            {notes ? <Sparkles size={20} strokeWidth={1.75} aria-hidden="true" /> : <Lock size={19} strokeWidth={1.75} aria-hidden="true" />}
          </span>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="flex size-9 items-center justify-center rounded-full text-muted hover:bg-canvas hover:text-ink">
            <X size={18} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
        {notes ? (
          <>
            <h2 id={titleId} className="mt-4 font-display text-[22px] font-bold tracking-[-0.02em] text-ink">Notes for the editor are a Pro feature</h2>
            <p className="mt-2 text-[14px] leading-relaxed text-muted">Pro and Creator plans let you tell the editor exactly what you want.</p>
          </>
        ) : (
          <>
            <p className="mt-4 inline-flex rounded-full bg-blue-tint px-2.5 py-1 text-[12px] font-semibold text-blue">{plan.label} plan</p>
            <h2 id={titleId} className="mt-2 font-display text-[22px] font-bold tracking-[-0.02em] text-ink">{feature} needs {plan.label}</h2>
            <p className="mt-2 text-[14px] leading-relaxed text-muted">Upgrade to {plan.label} {price ? `(${rupeesOrDash(price)} a month)` : ''} to unlock it, along with:</p>
          </>
        )}
        <ul className="mt-4 space-y-2">
          {perks.map((p) => (
            <li key={p} className="flex items-start gap-2 text-[14px] text-ink">
              <Check size={16} strokeWidth={2} className="mt-0.5 shrink-0 text-success" aria-hidden="true" /> {p}
            </li>
          ))}
        </ul>
        {demo && !notes && (
          <p className="mt-5 rounded-[12px] bg-blue-tint px-4 py-3 text-[13px] text-blue">
            <b>Demo:</b> try {plan.label} free with <Link to="/settings" onClick={onClose} className="font-semibold underline">View as plan</Link> in Settings.
          </p>
        )}
        {notes ? (
          <>
            <div className="mt-6 rounded-[12px] bg-canvas px-4 py-3 text-[13px] text-muted">You can still make your edit without notes.</div>
            <button type="button" onClick={onClose} className="btn-primary mt-5 inline-flex h-12 w-full items-center justify-center rounded-[12px] text-[15px] font-medium">
              Continue without notes
            </button>
          </>
        ) : (
          <div className="mt-6 grid gap-2 sm:grid-cols-2">
            <Link to="/pricing" onClick={onClose} className="btn-primary inline-flex h-12 items-center justify-center rounded-[12px] text-[15px] font-medium">See {plan.label}</Link>
            <button type="button" onClick={onClose} className="btn-secondary inline-flex h-12 items-center justify-center rounded-[12px] text-[15px] font-medium">Not now</button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
