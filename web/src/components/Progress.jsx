import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, AlertCircle, RotateCcw } from 'lucide-react';
import { Button, ProgressBar, ICON } from './ui.jsx';

const STEPS = [
  { key: 'analysing_reference', label: 'Analysing reference' },
  { key: 'reading_footage', label: 'Reading footage' },
  { key: 'planning', label: 'Planning edit' },
  { key: 'rendering', label: 'Rendering' },
  { key: 'done', label: 'Done' },
];

function Stepper({ stage, failed }) {
  const current = Math.max(0, STEPS.findIndex((s) => s.key === stage));
  return (
    <ol className="grid grid-cols-5 gap-2" aria-label="Edit progress">
      {STEPS.map((s, i) => {
        const done = i < current || stage === 'done';
        const active = i === current && stage !== 'done';
        return (
          <li key={s.key} className="min-w-0" aria-current={active ? 'step' : undefined}>
            <div className={`h-0.5 rounded-full transition-colors duration-500 ${done || active ? 'bg-accent' : 'bg-line'}`} />
            <div className="mt-3 flex items-start gap-1.5">
              {done ? (
                <Check size={13} strokeWidth={2} className="shrink-0 text-accent" aria-hidden="true" />
              ) : active && !failed ? (
                <span className="size-1.5 shrink-0 animate-pulse-dot rounded-full bg-accent" aria-hidden="true" />
              ) : active && failed ? (
                <AlertCircle size={13} strokeWidth={1.75} className="shrink-0 text-danger" aria-hidden="true" />
              ) : null}
              <span className={`text-[12px] leading-snug sm:text-[13px] ${done || active ? 'text-ink' : 'text-faint'}`}>{s.label}</span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function LiveLog({ logs }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const stick = useRef(true);

  useEffect(() => {
    if (open && stick.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [logs, open]);

  return (
    <div className="rounded-[10px] border border-line">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="live-log"
        className="flex w-full items-center justify-between px-4 py-3 text-[13px] text-muted hover:text-ink"
      >
        <span>
          Live log <span className="text-faint">· {logs.length} lines</span>
        </span>
        <ChevronDown {...ICON} className={`transition-transform duration-200 ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div
          id="live-log"
          ref={box}
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
          }}
          className="max-h-72 overflow-auto border-t border-line bg-subtle px-4 py-3 font-mono text-[11.5px] leading-relaxed text-muted"
          role="log"
          aria-live="off"
        >
          {logs.length ? logs.map((l, i) => (
            <div key={i} className={`whitespace-pre-wrap break-words ${l.startsWith('$') ? 'text-ink' : ''}`}>{l}</div>
          )) : <div>Waiting for the first log line…</div>}
        </div>
      )}
    </div>
  );
}

export default function Progress({ job, logs, title = 'Editing your footage', onRestart, connectionError }) {
  const failed = job?.status === 'error';
  const progress = job?.progress ?? 2;

  return (
    <div className="space-y-7 p-6 sm:p-8">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2 className="text-[17px] font-medium text-ink">{failed ? 'The edit stopped' : title}</h2>
          <p className="mt-1 text-[13px] text-muted" aria-live="polite">
            {failed
              ? job.error
              : job?.status === 'queued'
                ? 'Waiting for the editor to be free…'
                : `${job?.stageLabel || 'Starting'}…  You can leave this page open.`}
          </p>
        </div>
        <span className="text-[13px] tabular-nums text-muted">{progress}%</span>
      </div>

      <ProgressBar value={progress} label="Overall progress" />
      <Stepper stage={job?.stage} failed={failed} />

      {connectionError && <p role="alert" className="text-[13px] text-danger">{connectionError}</p>}
      {failed && (
        <Button variant="secondary" onClick={onRestart}>
          <RotateCcw {...ICON} aria-hidden="true" /> Start a new edit
        </Button>
      )}

      <LiveLog logs={logs} />
    </div>
  );
}
