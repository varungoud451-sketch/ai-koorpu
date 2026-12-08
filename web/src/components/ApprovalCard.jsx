import { useEffect, useState } from 'react';
import { Image as ImageIcon, Film, ShieldCheck, Loader2, Link2, Ban, Check } from 'lucide-react';
import { Button } from './ui.jsx';
import { answerAssets, thumbUrl } from '../lib/api.js';

const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function Countdown({ deadline }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="tabular-nums">{fmtTime(Math.max(0, Math.round((deadline - now) / 1000)))}</span>;
}

const tile = (active) =>
  `relative flex flex-col overflow-hidden rounded-[12px] border text-left transition-all duration-150 focus-visible:outline-2 ${
    active ? 'border-orange ring-2 ring-orange/30' : 'border-line hover:border-[#d6cec4]'
  }`;

function Option({ jobId, candidate, active, onSelect, name }) {
  return (
    <label className={tile(active)}>
      <input type="radio" name={name} checked={active} onChange={onSelect} className="sr-only" />
      <span className="relative block aspect-[4/3] bg-canvas">
        <img src={thumbUrl(jobId, candidate.thumb)} alt={candidate.title} loading="lazy" className="size-full object-cover" />
        {active && (
          <span className="absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full bg-orange text-white shadow">
            <Check size={14} strokeWidth={2.5} aria-hidden="true" />
          </span>
        )}
      </span>
      <span className="block px-2.5 py-2">
        <span className="block truncate text-[12px] font-medium text-ink" title={candidate.title}>{candidate.title}</span>
        <span className="mt-0.5 block truncate text-[11px] text-muted" title={`${candidate.provider} · ${candidate.creator}`}>{candidate.provider}</span>
        <a
          href={candidate.license_url || candidate.source_url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="mt-0.5 block truncate text-[11px] font-medium text-blue underline-offset-2 hover:underline"
        >
          {candidate.license}
        </a>
      </span>
    </label>
  );
}

function RequestRow({ jobId, option, value, onChange }) {
  const { request, candidates } = option;
  const Icon = request.type === 'video' ? Film : ImageIcon;
  const mode = value === 'skip' ? 'skip' : value?.url !== undefined ? 'link' : 'pick';
  const name = `pick-${request.id}`;
  return (
    <li className="px-5 py-5 sm:px-6">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-blue-tint text-blue">
          <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-medium text-ink">
            {request.type === 'video' ? 'Video' : 'Image'} B-roll for “{request.query}” at {fmtTime(request.start_time)}
          </p>
          {request.purpose && <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{request.purpose}</p>}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5" role="radiogroup" aria-label={`Choose media for ${request.query}`}>
        {candidates.map((c, i) => (
          <Option key={i} jobId={jobId} candidate={c} name={name} active={mode === 'pick' && value?.candidate === i} onSelect={() => onChange({ candidate: i })} />
        ))}
        {!candidates.length && (
          <p className="col-span-2 flex items-center rounded-[12px] bg-canvas px-3 py-3 text-[12px] leading-relaxed text-muted sm:col-span-3">
            No openly licensed results found. A generated graphic will be used unless you paste a link.
          </p>
        )}
        <label className={`${tile(mode === 'skip')} items-center justify-center gap-1.5 px-3 py-4 text-center`}>
          <input type="radio" name={name} checked={mode === 'skip'} onChange={() => onChange('skip')} className="sr-only" />
          <Ban size={18} strokeWidth={1.5} className="text-muted" aria-hidden="true" />
          <span className="text-[12px] font-medium text-ink">Skip this</span>
          <span className="text-[11px] text-muted">Use a generated graphic</span>
        </label>
        <label className={`${tile(mode === 'link')} items-center justify-center gap-1.5 px-3 py-4 text-center`}>
          <input type="radio" name={name} checked={mode === 'link'} onChange={() => onChange({ url: '' })} className="sr-only" />
          <Link2 size={18} strokeWidth={1.5} className="text-muted" aria-hidden="true" />
          <span className="text-[12px] font-medium text-ink">Paste a link</span>
          <span className="text-[11px] text-muted">Your own {request.type} file</span>
        </label>
      </div>

      {mode === 'link' && (
        <div className="mt-3 animate-fade-in">
          <label htmlFor={`url-${request.id}`} className="sr-only">Direct link to a {request.type} file</label>
          <input
            id={`url-${request.id}`}
            type="url"
            inputMode="url"
            placeholder={`https://… direct link to a ${request.type === 'video' ? '.mp4 or .webm' : '.jpg or .png'} file`}
            value={value.url}
            onChange={(e) => onChange({ url: e.target.value })}
            className="h-10 w-full rounded-[10px] border border-line px-3 text-[13px] text-ink outline-none transition-colors focus:border-orange"
          />
          <p className="mt-1.5 text-[11px] text-muted">Only paste links to media you have the right to use. The file is checked before it’s used.</p>
        </div>
      )}
    </li>
  );
}

/** Shown while the job waits for the user to choose online media. */
export default function ApprovalCard({ job }) {
  const options = job.assetOptions || [];
  const [selections, setSelections] = useState(() =>
    Object.fromEntries(options.map((o) => [o.request.id, o.candidates.length ? { candidate: 0 } : 'skip'])),
  );
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const chosen = Object.values(selections).filter((v) => v !== 'skip' && (v.candidate !== undefined || v.url?.trim())).length;

  const submit = async (approve) => {
    const badLink = Object.values(selections).find((v) => v?.url !== undefined && v.url.trim() && !/^https?:\/\/\S+$/i.test(v.url.trim()));
    if (approve && badLink) return setError('One of the pasted links is not a valid http(s) address.');
    setBusy(approve ? 'approve' : 'skip');
    setError(null);
    const clean = Object.fromEntries(Object.entries(selections).map(([k, v]) => [k, v?.url !== undefined && !v.url.trim() ? 'skip' : v]));
    try {
      await answerAssets(job.id, approve, approve ? clean : {});
    } catch (err) {
      setError(err.message);
      setBusy(null);
    }
  };

  return (
    <section aria-labelledby="approval-title" className="animate-fade-up overflow-hidden rounded-[16px] border border-orange/40 bg-white shadow-[0_16px_40px_-20px_rgba(255,106,43,.45)]">
      <div className="border-b border-line bg-orange-tint/60 px-5 py-4 sm:px-6">
        <h3 id="approval-title" className="font-display text-[18px] font-semibold tracking-[-0.01em] text-ink">
          Choose photos and videos for {options.length} moment{options.length === 1 ? '' : 's'}
        </h3>
        <p className="mt-1 text-[13px] leading-relaxed text-muted">
          Pick one option for each, skip it, or paste your own link. Nothing full-size is downloaded until you approve.
        </p>
      </div>

      <ul className="scroll-soft max-h-[560px] divide-y divide-line overflow-y-auto" aria-label="Requested media">
        {options.map((o) => (
          <RequestRow
            key={o.request.id}
            jobId={job.id}
            option={o}
            value={selections[o.request.id]}
            onChange={(v) => setSelections((s) => ({ ...s, [o.request.id]: v }))}
          />
        ))}
      </ul>

      <div className="space-y-4 border-t border-line px-5 py-4 sm:px-6">
        <p className="flex items-start gap-2 text-[12px] leading-relaxed text-muted">
          <ShieldCheck size={15} strokeWidth={1.75} className="mt-px shrink-0 text-blue" aria-hidden="true" />
          <span>
            Results come from {job.assetSources?.length ? job.assetSources.join(', ') : 'open media libraries'} and are limited to public domain, CC0, CC BY and CC BY-SA.
            Every file is checked and re-encoded, and credits are listed with your edit.
          </span>
        </p>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <Button onClick={() => submit(true)} disabled={Boolean(busy)}>
            {busy === 'approve' && <Loader2 size={16} strokeWidth={1.75} className="animate-spin" aria-hidden="true" />}
            Approve and download{chosen ? ` (${chosen})` : ''}
          </Button>
          <Button variant="secondary" onClick={() => submit(false)} disabled={Boolean(busy)}>
            {busy === 'skip' && <Loader2 size={16} strokeWidth={1.75} className="animate-spin" aria-hidden="true" />}
            Skip all
          </Button>
          {job.approvalDeadline && (
            <span className="text-[12px] text-muted sm:ml-auto">
              Skips automatically in <Countdown deadline={job.approvalDeadline} />
            </span>
          )}
        </div>
        {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
      </div>
    </section>
  );
}
