import { useEffect, useRef, useState } from 'react';
import { ChevronDown, RotateCcw, AlertCircle, AlertTriangle, X } from 'lucide-react';
import { Button, Card, Label } from './ui.jsx';
import PendingCard, { pendingText } from './PendingCards.jsx';
import AgentTeam from './AgentTeam.jsx';
import { cancelJob, retryJob } from '../lib/api.js';

const STALL_MS = 3 * 60 * 1000;
const fmt = (s) => (s >= 60 ? `${Math.floor(s / 60)}m ${String(Math.round(s % 60)).padStart(2, '0')}s` : `${Math.round(s)}s`);

/** Re-renders every second so elapsed time and the stall check stay current between server updates. */
function useNow(active) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

// Where each stage starts on the server's 0–100 progress scale.
const STEPS = [
  { key: 'analysing_reference', label: 'Analysing reference', at: 4, color: '#2347FF' },
  { key: 'reading_footage', label: 'Reading footage', at: 30, color: '#5470FF' },
  { key: 'planning', label: 'Planning edit', at: 48, color: '#FF9461' },
  { key: 'rendering', label: 'Rendering', at: 70, color: '#FF7838' },
  { key: 'done', label: 'Done', at: 100, color: '#FF6A2B' },
];
// Server stages that share a step on the stepper.
const STEP_OF = { queued: 'analysing_reference', preparing: 'analysing_reference', fetching_assets: 'planning' };
const stepIndex = (stage) => Math.max(0, STEPS.findIndex((s) => s.key === (STEP_OF[stage] || stage)));
const GRADIENT = 'linear-gradient(90deg,#2347FF 0%,#5470FF 30%,#FFB089 62%,#FF6A2B 100%)';

/** Fill amount so each stage covers an equal share of the track. */
function fillPercent(stage, progress) {
  const i = stepIndex(stage);
  if (stage === 'done') return 100;
  const next = STEPS[i + 1];
  const frac = next ? Math.min(1, Math.max(0, (progress - STEPS[i].at) / (next.at - STEPS[i].at))) : 0;
  return (i + frac) * 25;
}

export function Stepper({ stage, progress, failed }) {
  const current = stepIndex(stage);
  const fill = fillPercent(stage, progress);
  return (
    <div className="px-3.5 sm:px-4">
      <div className="relative h-7">
        <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full" style={{ background: GRADIENT }}>
          <div className="absolute inset-y-0 right-0 bg-[#f1ede8] transition-[width] duration-700 ease-out" style={{ width: `${100 - fill}%` }} />
        </div>
        {STEPS.map((s, i) => {
          const done = i < current || stage === 'done';
          const active = i === current && stage !== 'done';
          return (
            <span
              key={s.key}
              className="absolute top-1/2 flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 bg-white transition-colors duration-500"
              style={{
                left: `${i * 25}%`,
                background: done ? s.color : '#fff',
                borderColor: done || active ? (failed && active ? '#D23A2A' : s.color) : '#ECE7E1',
                boxShadow: active && !failed ? `0 0 0 6px ${s.color}22` : undefined,
              }}
              aria-hidden="true"
            >
              {done ? (
                <svg viewBox="0 0 24 24" width="13" height="13" className="check-draw">
                  <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              ) : active && failed ? (
                <AlertCircle size={13} strokeWidth={2} className="text-danger" />
              ) : active ? (
                <span className="size-2 animate-dot rounded-full" style={{ background: s.color }} />
              ) : (
                <span className="size-1.5 rounded-full bg-[#ddd6cd]" />
              )}
            </span>
          );
        })}
      </div>
      <ol className="relative mt-3 h-9" aria-label="Edit progress">
        {STEPS.map((s, i) => {
          const done = i < current || stage === 'done';
          const active = i === current && stage !== 'done';
          const align = i === 0 ? 'translate-x-[-14px] text-left' : i === 4 ? 'translate-x-[calc(-100%+14px)] text-right' : '-translate-x-1/2 text-center';
          return (
            <li
              key={s.key}
              className={`absolute top-0 w-[19%] text-[12px] leading-snug sm:w-auto sm:text-[13px] ${align} ${active ? 'font-semibold text-ink' : done ? 'text-ink' : 'text-faint'}`}
              style={{ left: `${i * 25}%` }}
              aria-current={active ? 'step' : undefined}
            >
              {s.label}
              <span className="sr-only">{done ? ' (done)' : active ? ' (in progress)' : ''}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function lineClass(l) {
  if (l.startsWith('$')) return 'text-white';
  if (l.trimStart().startsWith('!') || l.startsWith('✕')) return 'text-[#FF9A6E]';
  if (l.startsWith('✓')) return 'text-[#7BE0A8]';
  if (/^STAGE:/.test(l)) return 'text-[#8EA2FF]';
  return 'text-[#A9B3C7]';
}

export function LiveLog({ logs, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen);
  const box = useRef(null);
  const stick = useRef(true);

  useEffect(() => {
    if (open && stick.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [logs, open]);

  return (
    <div className="overflow-hidden rounded-[16px] bg-ink shadow-[0_16px_40px_-20px_rgba(11,18,32,.6)]">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="live-log"
        className="flex w-full items-center justify-between px-5 py-3.5 text-[13px] text-white/80 hover:text-white"
      >
        <span className="flex items-center gap-2.5">
          <span className="relative flex size-2">
            <span className="absolute inset-0 animate-ping rounded-full bg-[#7BE0A8]/60" />
            <span className="relative size-2 rounded-full bg-[#7BE0A8]" />
          </span>
          Live log
          <span className="text-white/40">{logs.length} lines</span>
        </span>
        <ChevronDown size={16} strokeWidth={1.75} className={`transition-transform duration-200 ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div
          id="live-log"
          ref={box}
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
          }}
          className="log-scroll max-h-64 overflow-auto border-t border-white/10 px-5 py-4 font-mono text-[12px] leading-[1.7]"
          role="log"
          aria-live="off"
        >
          {logs.length ? (
            logs.map((l, i) => (
              <div key={i} className={`break-words whitespace-pre-wrap ${lineClass(l)}`}>{l}</div>
            ))
          ) : (
            <div className="text-white/40">Waiting for the first log line…</div>
          )}
        </div>
      )}
    </div>
  );
}

export default function Progress({ job, logs, trace = [], onRestart, connectionError }) {
  const failed = job?.status === 'error';
  const waiting = job?.status === 'awaiting_approval';
  const running = job?.status === 'running';
  const progress = job?.progress ?? 2;
  const [busy, setBusy] = useState('');
  const [actionError, setActionError] = useState('');
  // Server clock offset, so elapsed time and the 3-minute check don't depend on this computer's clock.
  const skew = useRef(0);
  useEffect(() => {
    if (job?.serverNow) skew.current = job.serverNow - Date.now();
  }, [job?.serverNow]);
  const now = useNow(running) + skew.current;
  const prep = running && job?.stage === 'preparing' ? job.prep : null;
  const sinceUpdate = job?.serverNow ? Math.max(0, (now - job.serverNow) / 1000) : 0;
  const elapsed = prep ? prep.elapsed + sinceUpdate : 0;
  const left = prep?.eta != null && prep.done < prep.total ? Math.max(5, prep.eta - sinceUpdate) : null;
  const stalled = running && job?.lastLogAt && now - job.lastLogAt > STALL_MS;

  const act = async (kind) => {
    setBusy(kind);
    setActionError('');
    try {
      await (kind === 'cancel' ? cancelJob(job.id) : retryJob(job.id));
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusy('');
    }
  };

  return (
    <Card className="animate-fade-up p-6 sm:p-10">
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div className="min-w-0">
          <div className="flex flex-wrap gap-2">
            {job?.reference && <Label tone="blue" className="max-w-[240px]"><span className="truncate">{job.reference.name}</span></Label>}
            {job?.footage?.length > 0 && <Label tone="orange">{job.footage.length} clip{job.footage.length === 1 ? '' : 's'}</Label>}
          </div>
          <h2 className="mt-4 font-display text-[28px] leading-tight font-bold tracking-[-0.03em] text-ink sm:text-[32px]">
            {failed ? 'The edit stopped' : waiting ? (job.pending?.kind === 'transcript_confirm' ? 'Your input is needed' : 'Your approval is needed') : 'Editing your footage'}
          </h2>
          <p className="mt-2 max-w-[520px] text-[15px] leading-relaxed text-muted" aria-live="polite">
            {failed
              ? job.error
              : waiting
                ? pendingText(job)
                : job?.status === 'queued'
                ? 'Waiting for the editor to be free…'
                : prep?.total
                  ? `Transcribing ${Math.min(prep.done + 1, prep.total)} of ${prep.total} clips.`
                  : `${job?.stageLabel || 'Starting'}. This usually takes 2–10 minutes; you can keep this tab open.`}
          </p>
          {prep?.total > 0 && (
            <p className="mt-1.5 text-[13px] text-faint tabular-nums" data-testid="prep-times">
              {prep.done} done · {fmt(elapsed)} elapsed{left != null ? ` · about ${fmt(left)} left` : ''}
            </p>
          )}
        </div>
        <p className="font-display text-[48px] leading-none font-bold tracking-[-0.04em] text-ink tabular-nums sm:text-[56px]">
          {progress}
          <span className="text-[24px] text-faint">%</span>
        </p>
      </div>

      {waiting && (job.pending || job.assetOptions?.length > 0) && (
        <div className="mt-8">
          <PendingCard job={job} />
        </div>
      )}

      <div className="mt-10">
        <Stepper stage={job?.stage} progress={progress} failed={failed} />
      </div>

      {stalled && (
        <div role="alert" className="mt-6 flex flex-col gap-3 rounded-[14px] border border-[#F3C9A8] bg-[#FFF6EE] p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-start gap-2.5 text-[14px] leading-snug text-ink">
            <AlertTriangle size={18} strokeWidth={1.75} className="mt-px shrink-0 text-[#C2571B]" aria-hidden="true" />
            <span>No activity for {fmt((now - job.lastLogAt) / 1000)}. The edit may be stuck.</span>
          </p>
          <div className="flex shrink-0 gap-2">
            <Button variant="secondary" size="sm" disabled={!!busy} onClick={() => act('cancel')}>
              <X size={15} strokeWidth={1.75} aria-hidden="true" /> {busy === 'cancel' ? 'Cancelling…' : 'Cancel'}
            </Button>
            <Button size="sm" disabled={!!busy} onClick={() => act('retry')}>
              <RotateCcw size={15} strokeWidth={1.75} aria-hidden="true" /> {busy === 'retry' ? 'Retrying…' : 'Retry'}
            </Button>
          </div>
        </div>
      )}
      {connectionError && <p role="alert" className="mt-6 text-[13px] text-danger">{connectionError}</p>}
      {actionError && <p role="alert" className="mt-4 text-[13px] text-danger">{actionError}</p>}
      {failed && (
        <div className="mt-6 flex flex-wrap gap-3">
          {job.canRetry && (
            <Button disabled={!!busy} onClick={() => act('retry')}>
              <RotateCcw size={16} strokeWidth={1.75} aria-hidden="true" /> {busy === 'retry' ? 'Retrying…' : 'Retry'}
            </Button>
          )}
          <Button variant="secondary" onClick={onRestart}>
            {!job.canRetry && <RotateCcw size={16} strokeWidth={1.75} aria-hidden="true" />} Start a new edit
          </Button>
        </div>
      )}

      {job?.team && (
        <div className="mt-8">
          <AgentTeam job={job} trace={trace} />
        </div>
      )}

      <div className="mt-8">
        <LiveLog logs={logs} defaultOpen={!job?.team} />
      </div>
    </Card>
  );
}
