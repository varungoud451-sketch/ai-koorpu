// Export dialog on the result screen: Video (resolution, frame rate, quality), caption files (SRT / VTT / text) and
// Captions only (transparent WebM + SRT). Options the plan lacks show a lock and the plan that unlocks them; the server
// checks the same rules (src/config/plans.js) and answers 402 otherwise.
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Captions, Check, Download, FileText, Film, Info, Loader2, Lock, Sparkles, X } from 'lucide-react';
import { getExportInfo, getExportStatus, startExport } from '../lib/api.js';
import UpgradeModal from './UpgradeModal.jsx';
import {
  PLANS, PLAN_ORDER, RESOLUTIONS, FRAME_RATES, QUALITIES, planAllows, requiredPlanFor, exportSize, estimateSizeMB, planLabel,
} from '../../../src/config/plans.js';

const TABS = [
  { id: 'video', label: 'Video', icon: Film },
  { id: 'srt', label: 'SRT', icon: FileText },
  { id: 'captions', label: 'Captions only', icon: Captions },
];
const TEXT_FORMATS = [
  { id: 'srt', label: 'SRT', ext: '.srt', note: 'Works in YouTube and most editors' },
  { id: 'vtt', label: 'WebVTT', ext: '.vtt', note: 'For web video players' },
  { id: 'txt', label: 'Text', ext: '.txt', note: 'Plain transcript to copy' },
];
const RES_IDS = Object.keys(RESOLUTIONS);

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const mb = (bytes) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${Math.max(0.1, bytes / 1e6).toFixed(1)} MB`);
const sizeText = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)} GB` : n >= 10 ? `${Math.round(n)} MB` : `${n.toFixed(1)} MB`);

function PlanTag({ plan }) {
  return <span className="rounded-full bg-blue-tint px-2 py-0.5 text-[11px] font-semibold text-blue">{planLabel(plan)}</span>;
}

function SectionLabel({ children, hint }) {
  return (
    <div className="mb-2.5 flex items-baseline justify-between gap-3">
      <h3 className="text-[13px] font-semibold text-ink">{children}</h3>
      {hint && <span className="text-[12px] text-faint">{hint}</span>}
    </div>
  );
}

/** One choice (resolution card, fps or quality pill). Locked choices open the upgrade window instead. */
function Choice({ selected, locked, plan, onPick, children, className = '', label }) {
  return (
    <button type="button" onClick={onPick} aria-pressed={selected} aria-label={locked ? `${label}, needs ${planLabel(plan)}` : label}
      className={`relative rounded-[14px] border text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue ${
        selected ? 'border-orange bg-orange-tint/50 shadow-[0_0_0_3px_rgba(255,106,43,.14)]' : locked ? 'border-line bg-canvas/60 hover:border-[#d9d2c9]' : 'border-line bg-white hover:border-ink/30'
      } ${className}`}>
      {children}
      {locked && <Lock size={13} strokeWidth={2} className="absolute top-2.5 right-2.5 text-muted" aria-hidden="true" />}
    </button>
  );
}

function PlansTip() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const line = (p) => [
    `Up to ${RESOLUTIONS[p.export.resolutions.at(-1)].label}`,
    `${p.export.fps.join('/')} fps`,
    p.export.watermark ? 'small watermark' : 'no watermark',
    p.export.formats.includes('srt') ? 'caption files' : null,
    p.skills.enabled ? 'Style Skills' : null,
    p.priority ? 'priority queue' : null,
  ].filter(Boolean).join(' · ');
  return (
    <div className="relative" ref={ref} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3 text-[13px] font-medium text-muted hover:text-ink">
        <Info size={14} strokeWidth={1.75} aria-hidden="true" /> Plans
      </button>
      {open && (
        <div role="tooltip" className="absolute top-11 right-0 z-10 w-[290px] rounded-[16px] border border-line bg-white p-4 text-left shadow-[var(--shadow-lift)]">
          <p className="text-[12px] font-semibold tracking-[0.06em] text-muted uppercase">What each plan exports</p>
          <ul className="mt-3 space-y-3">
            {PLAN_ORDER.map((id) => (
              <li key={id}>
                <p className="text-[13px] font-semibold text-ink">{PLANS[id].label}</p>
                <p className="text-[12px] leading-snug text-muted">{line(PLANS[id])}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export default function ExportDialog({ job, onClose, demo = false }) {
  const titleId = useId();
  const closeRef = useRef(null);
  const [info, setInfo] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [tab, setTab] = useState('video');
  const [resolution, setResolution] = useState('720p');
  const [fps, setFps] = useState(30);
  const [quality, setQuality] = useState('medium');
  const [burnCaptions, setBurnCaptions] = useState(true);
  const [textFormat, setTextFormat] = useState('srt');
  const [upgrade, setUpgrade] = useState(null); // { feature, plan }
  const [exp, setExp] = useState(null); // export state from the server
  const [error, setError] = useState('');

  const plan = info?.plan || 'free';
  const allows = (feature) => planAllows(plan, feature);

  useEffect(() => {
    getExportInfo(job.id).then((d) => {
      setInfo(d);
      // Start on the best choice the plan includes, up to 1080p.
      const p = d.plan || 'free';
      setResolution(['1080p', '720p'].find((r) => planAllows(p, `export.resolution:${r}`)) || '720p');
    }).catch((err) => setLoadError(err.message));
  }, [job.id]);

  useEffect(() => {
    const prev = document.activeElement;
    closeRef.current?.focus();
    const onKey = (e) => e.key === 'Escape' && !upgrade && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [onClose, upgrade]);

  // Follow a running export.
  useEffect(() => {
    if (!exp || !['queued', 'running'].includes(exp.status)) return undefined;
    const t = setInterval(() => {
      getExportStatus(job.id, exp.id).then(setExp).catch(() => {});
    }, 1000);
    return () => clearInterval(t);
  }, [exp, job.id]);

  const pick = (feature, label, apply) => {
    if (allows(feature)) return apply();
    setUpgrade({ feature: label, plan: requiredPlanFor(feature) });
  };

  const request = tab === 'video'
    ? { format: 'video', resolution, fps, quality, captions: burnCaptions }
    : tab === 'srt' ? { format: textFormat } : { format: 'captions_only', resolution, fps };
  const blocked = (() => {
    const f = [`export.format:${request.format}`];
    if (request.resolution) f.push(`export.resolution:${request.resolution}`, `export.fps:${request.fps}`);
    if (request.quality) f.push(`export.quality:${request.quality}`);
    const bad = f.find((x) => !allows(x));
    return bad ? requiredPlanFor(bad) : null;
  })();

  const go = async () => {
    if (blocked) {
      const what = tab === 'srt' ? 'Caption files' : tab === 'captions' ? 'Captions only export' : `${RESOLUTIONS[resolution].label} at ${fps} fps`;
      return setUpgrade({ feature: what, plan: blocked });
    }
    setError('');
    try {
      setExp(await startExport(job.id, request));
    } catch (err) {
      if (err.status === 402) setUpgrade({ feature: 'This export', plan: err.data?.requiredPlan || 'pro' });
      else setError(err.message);
    }
  };

  const size = info ? exportSize(resolution, info.width, info.height) : null;
  const working = exp && ['queued', 'running'].includes(exp.status);
  const done = exp?.status === 'done';
  const resetExport = () => setExp(null);
  const switchTab = (id) => {
    setTab(id);
    if (!working) setExp(null);
    setError('');
  };

  const buttonLabel = blocked
    ? `Unlock with ${planLabel(blocked)}`
    : tab === 'video' ? `Export ${RESOLUTIONS[resolution].label}` : tab === 'srt' ? `Export ${TEXT_FORMATS.find((f) => f.id === textFormat).label}` : 'Export captions';

  const summary = info && (tab === 'video'
    ? `${clock(info.duration)} · MP4 · ${RESOLUTIONS[resolution].label} at ${fps} fps · about ${sizeText(estimateSizeMB({ resolution, fps, quality, seconds: info.duration }))}`
    : tab === 'srt' ? `${TEXT_FORMATS.find((f) => f.id === textFormat).ext} file · timed to your final edit (${clock(info.duration)})`
      : `${clock(info.duration)} · WebM with transparency + SRT · ${RESOLUTIONS[resolution].label} at ${fps} fps`);

  const resolutionCards = (
    <div>
      <SectionLabel hint={size ? `${size.width} × ${size.height}` : ''}>Resolution</SectionLabel>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {RES_IDS.map((r) => {
          const feature = `export.resolution:${r}`;
          const locked = !allows(feature);
          return (
            <Choice key={r} label={RESOLUTIONS[r].label} selected={resolution === r} locked={locked} plan={requiredPlanFor(feature)}
              onPick={() => pick(feature, `${RESOLUTIONS[r].label} export`, () => setResolution(r))} className="px-3.5 py-3">
              <span className={`block font-display text-[20px] leading-none font-bold tracking-[-0.03em] ${locked ? 'text-muted' : 'text-ink'}`}>{RESOLUTIONS[r].label}</span>
              <span className="mt-1.5 flex items-center gap-1.5 text-[12px] text-muted">
                {RESOLUTIONS[r].note}{locked && <PlanTag plan={requiredPlanFor(feature)} />}
              </span>
            </Choice>
          );
        })}
      </div>
    </div>
  );

  const fpsPills = (
    <div>
      <SectionLabel>Frame rate</SectionLabel>
      <div className="flex gap-2.5">
        {FRAME_RATES.map((f) => {
          const feature = `export.fps:${f}`;
          const locked = !allows(feature);
          return (
            <Choice key={f} label={`${f} fps`} selected={fps === f} locked={locked} plan={requiredPlanFor(feature)} onPick={() => pick(feature, `${f} fps export`, () => setFps(f))}
              className="flex h-11 flex-1 items-center justify-center gap-2 px-4 text-[14px] font-medium text-ink">
              {f} fps {locked && <PlanTag plan={requiredPlanFor(feature)} />}
            </Choice>
          );
        })}
      </div>
    </div>
  );

  // Rendered into <body>: a parent card with a CSS transform would otherwise break "fixed" on phones.
  return createPortal(
    <div className="fixed inset-0 z-50 flex animate-fade-in items-end justify-center bg-ink/50 p-3 backdrop-blur-[2px] sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="flex max-h-[94vh] w-full max-w-[700px] animate-fade-up flex-col overflow-hidden rounded-[24px] bg-white shadow-[0_24px_60px_-20px_rgba(11,18,32,.45)]">
        {/* header */}
        <div className="flex items-start justify-between gap-3 px-5 pt-5 sm:px-7 sm:pt-6">
          <div className="min-w-0">
            <h2 id={titleId} className="font-display text-[22px] font-bold tracking-[-0.02em] text-ink">Export your edit</h2>
            <p className="mt-0.5 text-[13px] text-muted">
              {info ? `v${info.version} · ${clock(info.duration)} · ${PLANS[plan].label} plan` : 'Loading…'}
              {demo && info && <span className="ml-2 rounded-full bg-blue-tint px-2 py-0.5 text-[11px] font-semibold text-blue">Demo</span>}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <PlansTip />
            <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="flex size-9 items-center justify-center rounded-full text-muted hover:bg-canvas hover:text-ink">
              <X size={18} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* tabs */}
        <div role="tablist" aria-label="Export type" className="mx-5 mt-4 grid grid-cols-3 gap-1 rounded-[14px] bg-canvas p-1 sm:mx-7">
          {TABS.map((t) => {
            const locked = t.id !== 'video' && !allows(`export.format:${t.id === 'srt' ? 'srt' : 'captions_only'}`);
            return (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => switchTab(t.id)}
                className={`flex h-10 items-center justify-center gap-1.5 rounded-[10px] text-[13px] font-medium transition-all sm:text-[14px] ${tab === t.id ? 'bg-white text-ink shadow-[0_1px_3px_rgba(11,18,32,.12)]' : 'text-muted hover:text-ink'}`}>
                <t.icon size={15} strokeWidth={1.75} aria-hidden="true" className="hidden sm:block" />{t.label}
                {locked && <Lock size={12} strokeWidth={2} aria-label="locked" />}
              </button>
            );
          })}
        </div>

        {/* body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-7" role="tabpanel">
          {loadError && <p role="alert" className="rounded-[14px] bg-canvas p-4 text-[14px] text-ink">{loadError}</p>}
          {!info && !loadError && <div className="flex justify-center py-16 text-muted"><Loader2 className="animate-spin" size={22} aria-label="Loading" /></div>}
          {info && !info.available && <p className="rounded-[14px] bg-canvas p-4 text-[14px] text-ink">{info.reason}</p>}

          {info?.available && tab === 'video' && (
            <div className="space-y-6">
              {resolutionCards}
              {fpsPills}
              <div>
                <SectionLabel>Quality</SectionLabel>
                <div className="grid grid-cols-3 gap-2.5">
                  {Object.entries(QUALITIES).map(([q, v]) => {
                    const feature = `export.quality:${q}`;
                    const locked = !allows(feature);
                    return (
                      <Choice key={q} label={`${v.label} quality`} selected={quality === q} locked={locked} plan={requiredPlanFor(feature)}
                        onPick={() => pick(feature, `${v.label} quality`, () => setQuality(q))} className="px-3.5 py-2.5">
                        <span className={`block text-[14px] font-semibold ${locked ? 'text-muted' : 'text-ink'}`}>{v.label}</span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12px] text-muted">{v.note}{locked && <PlanTag plan={requiredPlanFor(feature)} />}</span>
                      </Choice>
                    );
                  })}
                </div>
              </div>
              {info.hasCaptions && (
                <label className="flex cursor-pointer items-center justify-between gap-4 rounded-[14px] border border-line px-4 py-3">
                  <span>
                    <span className="block text-[14px] font-medium text-ink">Burn in captions</span>
                    <span className="block text-[12px] text-muted">Turn off to export the video without captions.</span>
                  </span>
                  <input type="checkbox" checked={burnCaptions} onChange={(e) => setBurnCaptions(e.target.checked)} className="peer sr-only" />
                  <span aria-hidden="true" className="relative h-6 w-11 shrink-0 rounded-full bg-[#d9d2c9] transition-colors peer-checked:bg-orange peer-focus-visible:outline-2 peer-focus-visible:outline-blue after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5" />
                </label>
              )}
              {info.watermark && (
                <p className="flex items-start gap-2.5 rounded-[14px] bg-orange-tint px-4 py-3 text-[13px] text-orange-ink">
                  <Sparkles size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <span>This export includes a small AI Koorpu watermark. <button type="button" onClick={() => setUpgrade({ feature: 'Removing the watermark', plan: requiredPlanFor('export.no_watermark') })} className="font-semibold underline underline-offset-2">Upgrade to remove it.</button></span>
                </p>
              )}
            </div>
          )}

          {info?.available && tab === 'srt' && (
            <div className="space-y-5">
              <p className="text-[14px] leading-relaxed text-muted">Download the captions of your final edit as a file, timed to the video, to upload to YouTube or open in another editor.</p>
              <div className="grid gap-2.5 sm:grid-cols-3">
                {TEXT_FORMATS.map((f) => (
                  <Choice key={f.id} label={f.label} selected={textFormat === f.id} locked={!allows(`export.format:${f.id}`)} plan={requiredPlanFor(`export.format:${f.id}`)}
                    onPick={() => setTextFormat(f.id)} className="px-4 py-3.5">
                    <span className="flex items-baseline gap-2"><span className="text-[15px] font-semibold text-ink">{f.label}</span><span className="font-mono text-[12px] text-faint">{f.ext}</span></span>
                    <span className="mt-1 block text-[12px] leading-snug text-muted">{f.note}</span>
                  </Choice>
                ))}
              </div>
              {!allows('export.format:srt') && <LockedNote plan={requiredPlanFor('export.format:srt')} what="Caption files are" onUpgrade={() => setUpgrade({ feature: 'Caption files', plan: requiredPlanFor('export.format:srt') })} />}
            </div>
          )}

          {info?.available && tab === 'captions' && (
            <div className="space-y-6">
              <div className="flex items-start gap-4 rounded-[16px] bg-[linear-gradient(45deg,#f1ede8_25%,transparent_25%,transparent_75%,#f1ede8_75%),linear-gradient(45deg,#f1ede8_25%,#fff_25%,#fff_75%,#f1ede8_75%)] bg-[length:16px_16px] bg-[position:0_0,8px_8px] p-4">
                <span className="rounded-[10px] bg-ink px-3 py-1.5 font-display text-[15px] font-bold text-white shadow-[0_4px_12px_rgba(11,18,32,.25)]">Your <span className="text-orange">captions</span></span>
                <p className="text-[13px] leading-relaxed text-ink">Only the animated captions, on a see-through background (WebM), plus an SRT file. Lay them over your video in Premiere, DaVinci, CapCut or Final Cut.</p>
              </div>
              {!info.hasCaptions ? (
                <p className="rounded-[14px] bg-canvas p-4 text-[14px] text-ink">This edit has no captions to export.</p>
              ) : (
                <>
                  {resolutionCards}
                  {fpsPills}
                </>
              )}
              {!allows('export.format:captions_only') && <LockedNote plan={requiredPlanFor('export.format:captions_only')} what="Captions only export is" onUpgrade={() => setUpgrade({ feature: 'Captions only export', plan: requiredPlanFor('export.format:captions_only') })} />}
            </div>
          )}
        </div>

        {/* footer */}
        {info?.available && (
          <div className="border-t border-line bg-white px-5 py-4 sm:px-7">
            {working && (
              <div aria-live="polite">
                <div className="flex justify-between text-[13px] text-muted">
                  <span className="flex items-center gap-2"><Loader2 size={14} className="animate-spin" aria-hidden="true" />{exp.status === 'queued' ? 'Waiting for a free renderer…' : 'Rendering your export…'}</span>
                  <span className="tabular-nums">{exp.progress}%</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-canvas" role="progressbar" aria-valuenow={exp.progress} aria-valuemin={0} aria-valuemax={100} aria-label="Export progress">
                  <div className="h-full rounded-full bg-orange transition-[width] duration-500" style={{ width: `${Math.max(3, exp.progress)}%` }} />
                </div>
                <p className="mt-2 text-[12px] text-faint">You can keep this window open; bigger exports take a minute or two.</p>
              </div>
            )}
            {done && (
              <div>
                <p className="flex items-center gap-2 text-[14px] font-semibold text-success"><Check size={17} strokeWidth={2.25} aria-hidden="true" /> Ready to download</p>
                <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                  {exp.files.map((f, i) => (
                    <a key={f.url} href={f.url} download={f.name} className={`${i === 0 ? 'btn-primary' : 'btn-secondary'} inline-flex h-12 items-center justify-center gap-2 rounded-[12px] px-5 text-[14px] font-medium`}>
                      <Download size={16} strokeWidth={1.75} aria-hidden="true" /> {f.name.split('.').pop().toUpperCase()} · {mb(f.size)}
                    </a>
                  ))}
                  <button type="button" onClick={resetExport} className="h-12 rounded-[12px] px-4 text-[14px] font-medium text-muted hover:text-ink sm:ml-auto">Export another</button>
                </div>
              </div>
            )}
            {exp?.status === 'error' && <p role="alert" className="mb-3 text-[13px] text-[#c2410c]">{exp.error}</p>}
            {error && <p role="alert" className="mb-3 text-[13px] text-[#c2410c]">{error}</p>}
            {!working && !done && (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[13px] text-muted">{summary}</p>
                <button type="button" onClick={go} disabled={tab === 'captions' && !info.hasCaptions}
                  className={`${blocked ? 'btn-blue' : 'btn-primary'} inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-[12px] px-6 text-[15px] font-medium`}>
                  {blocked ? <Lock size={16} strokeWidth={1.75} aria-hidden="true" /> : <Download size={16} strokeWidth={1.75} aria-hidden="true" />} {buttonLabel}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      <UpgradeModal open={Boolean(upgrade)} onClose={() => setUpgrade(null)} feature={upgrade?.feature} requiredPlan={upgrade?.plan || 'pro'} demo={demo} />
    </div>,
    document.body,
  );
}

function LockedNote({ plan, what, onUpgrade }) {
  return (
    <div className="flex flex-col gap-3 rounded-[14px] border border-blue/20 bg-blue-tint/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="flex items-center gap-2 text-[13px] text-ink"><Lock size={14} strokeWidth={2} className="shrink-0 text-blue" aria-hidden="true" /> {what} part of the {planLabel(plan)} plan.</p>
      <button type="button" onClick={onUpgrade} className="text-[13px] font-semibold text-blue hover:underline">See what {planLabel(plan)} unlocks</button>
    </div>
  );
}
