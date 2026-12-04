import { useEffect, useId, useRef } from 'react';
import { Sparkles, X, Check } from 'lucide-react';

const PERKS = {
  editing_notes: ['Notes for the editor in any Indian language or English', 'Voice notes', 'A checklist of your requests in the Quality report'],
};

/** Shown when a free user tries a Pro feature. Payments are not live yet, so it explains and closes. */
export default function UpgradeModal({ open, onClose, feature = 'editing_notes' }) {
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

  return (
    <div className="fixed inset-0 z-50 flex animate-fade-in items-end justify-center bg-ink/50 p-4 backdrop-blur-[2px] sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="w-full max-w-[440px] animate-fade-up rounded-[20px] bg-white p-6 shadow-[0_24px_60px_-20px_rgba(11,18,32,.45)] sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <span className="flex size-10 items-center justify-center rounded-[12px] bg-orange-tint text-orange-ink">
            <Sparkles size={20} strokeWidth={1.75} aria-hidden="true" />
          </span>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="flex size-9 items-center justify-center rounded-full text-muted hover:bg-canvas hover:text-ink">
            <X size={18} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
        <h2 id={titleId} className="mt-4 font-display text-[22px] font-bold tracking-[-0.02em] text-ink">Notes for the editor are a Pro feature</h2>
        <p className="mt-2 text-[14px] leading-relaxed text-muted">Pro and Max plans let you tell the editor exactly what you want.</p>
        <ul className="mt-4 space-y-2">
          {(PERKS[feature] || []).map((p) => (
            <li key={p} className="flex items-start gap-2 text-[14px] text-ink">
              <Check size={16} strokeWidth={2} className="mt-0.5 shrink-0 text-success" aria-hidden="true" /> {p}
            </li>
          ))}
        </ul>
        <div className="mt-6 rounded-[12px] bg-canvas px-4 py-3 text-[13px] text-muted">Pro is coming soon. You can still make your edit without notes.</div>
        <button type="button" onClick={onClose} className="btn-primary mt-5 inline-flex h-12 w-full items-center justify-center rounded-[12px] text-[15px] font-medium">
          Continue without notes
        </button>
      </div>
    </div>
  );
}
