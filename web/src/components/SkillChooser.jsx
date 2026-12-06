// Studio: choose the style source: a reference video (upload) or one of the user's Style Skills (Creator).
import { Lock, Wand2 } from 'lucide-react';
import { Card, Label } from './ui.jsx';
import { Link } from '../lib/router.jsx';
import { planLabel } from '../../../src/config/plans.js';

export function StyleSwitch({ value, onChange, locked, requiredPlan = 'creator' }) {
  const opts = [
    { v: 'reference', label: 'Reference video' },
    { v: 'skill', label: 'My Style Skill', locked },
  ];
  return (
    <div role="radiogroup" aria-label="Style source" className="inline-grid w-full grid-cols-2 gap-1 rounded-[14px] border border-line bg-white p-1 sm:w-auto">
      {opts.map((o) => {
        const active = value === o.v;
        return (
          <button key={o.v} type="button" role="radio" aria-checked={active} onClick={() => onChange(o.v)}
            className={`flex h-10 items-center justify-center gap-1.5 rounded-[10px] px-4 text-[14px] font-medium whitespace-nowrap transition-all duration-200 ${active ? 'bg-ink text-white' : 'text-muted hover:text-ink'}`}>
            {o.v === 'skill' && <Wand2 size={14} strokeWidth={1.75} aria-hidden="true" />}
            {o.label}
            {o.locked && (
              <>
                <Lock size={12} strokeWidth={2} aria-hidden="true" />
                <span className="sr-only">(needs {planLabel(requiredPlan)})</span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Takes the place of the reference card when "My Style Skill" is chosen. */
export function SkillChooser({ skills, value, onChange }) {
  const ready = (skills || []).filter((s) => s.status === 'ready');
  return (
    <Card className="flex flex-col p-5 sm:p-8">
      <div><Label tone="blue">Style Skill</Label></div>
      <h2 className="mt-4 text-[20px] font-semibold tracking-[-0.01em] text-ink">Use your own style</h2>
      <p className="mt-1.5 text-[14px] text-muted">No reference needed. The editor follows your skill and your brand kit, then scores the edit against it.</p>
      {skills === null && <p className="mt-6 text-[14px] text-muted">Loading your skills…</p>}
      {skills && !ready.length && (
        <div className="mt-6 flex flex-1 flex-col items-center justify-center rounded-[16px] border-2 border-dashed border-line bg-canvas px-5 py-8 text-center">
          <Wand2 size={22} strokeWidth={1.5} className="text-orange-ink" aria-hidden="true" />
          <p className="mt-3 text-[14px] font-semibold text-ink">{skills.length ? 'Your skill is still learning' : 'No Style Skills yet'}</p>
          <Link to="/skills" className="btn-secondary mt-4 inline-flex h-10 items-center rounded-[12px] px-4 text-[14px] font-medium">{skills.length ? 'See Style Skills' : 'Train a skill'}</Link>
        </div>
      )}
      {ready.length > 0 && (
        <div role="radiogroup" aria-label="Your Style Skills" className="mt-6 grid gap-3">
          {ready.map((s) => {
            const on = value === s.id;
            return (
              <label key={s.id} className={`flex cursor-pointer items-start gap-3 rounded-[16px] border p-4 transition-colors duration-200 ${on ? 'border-orange bg-orange-tint/50 ring-1 ring-orange' : 'border-line bg-white hover:border-[#d9d0c5]'}`}>
                <input type="radio" name="style-skill" checked={on} onChange={() => onChange(s.id)} className="sr-only" />
                <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-white text-orange-ink shadow-[0_1px_3px_rgba(11,18,32,.08)]"><Wand2 size={18} strokeWidth={1.75} aria-hidden="true" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">{s.name} <span className="text-[12px] font-normal text-muted">v{s.version}</span></span>
                  {s.summary[0] && <span className="mt-0.5 block text-[13px] text-muted">{s.summary[0]}</span>}
                  {(s.brand.primary || s.brand.accent) && (
                    <span className="mt-2 flex gap-1.5">
                      {[s.brand.primary, s.brand.accent].filter(Boolean).map((c) => <span key={c} className="size-4 rounded-full ring-1 ring-black/10" style={{ background: c }} aria-hidden="true" />)}
                    </span>
                  )}
                </span>
                <span aria-hidden="true" className={`mt-1 size-4 shrink-0 rounded-full border-2 ${on ? 'border-orange bg-[radial-gradient(circle,var(--color-orange)_45%,transparent_50%)]' : 'border-[#cfc6bb]'}`} />
              </label>
            );
          })}
          <Link to="/skills" className="mt-1 text-[13px] font-medium text-blue hover:underline">Manage Style Skills</Link>
        </div>
      )}
    </Card>
  );
}
