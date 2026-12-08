// Cards shown when the Director pauses for the user: "Approval needed" (plan review, stock downloads) and
// "Needs your input" (confirm a low-confidence transcript). Each shows its risk level; every answer is logged
// in the tool-call trace and in approvals.log on the server.
import { useState } from 'react';
import { ShieldAlert, ShieldCheck, Loader2, Check, PencilLine, X, Mic } from 'lucide-react';
import { Button } from './ui.jsx';
import ApprovalCard, { Countdown } from './ApprovalCard.jsx';
import { answerPlanReview, answerTranscript } from '../lib/api.js';

const RISK = {
  low: { label: 'Low risk', cls: 'bg-[#E6F6F1] text-[#0F6B53]' },
  medium: { label: 'Medium risk', cls: 'bg-[#FFF4E5] text-[#9A5B00]' },
  high: { label: 'High risk', cls: 'bg-[#FDECEA] text-danger' },
};

export function RiskLabel({ risk }) {
  const r = RISK[risk] || RISK.low;
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tracking-[0.02em] uppercase ${r.cls}`} data-testid="risk-label">{r.label}</span>;
}

function CardShell({ kicker, risk, title, why, deadline, timeoutText, children, icon: Icon = ShieldAlert, testid }) {
  return (
    <section aria-labelledby={`${testid}-title`} data-testid={testid} className="animate-fade-up overflow-hidden rounded-[16px] border border-orange/40 bg-white shadow-[0_16px_40px_-20px_rgba(255,106,43,.45)]">
      <div className="border-b border-line bg-orange-tint/60 px-5 py-4 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5 text-[12px] font-semibold tracking-[0.06em] text-orange-ink uppercase">
            <Icon size={15} strokeWidth={2} aria-hidden="true" /> {kicker}
          </span>
          <RiskLabel risk={risk} />
        </div>
        <h3 id={`${testid}-title`} className="mt-1.5 font-display text-[18px] font-semibold tracking-[-0.01em] text-ink">{title}</h3>
        {why && <p className="mt-1 text-[13px] leading-relaxed text-muted">{why}</p>}
        {deadline && (
          <p className="mt-1 text-[12px] text-faint">
            {timeoutText} in <Countdown deadline={deadline} />
          </p>
        )}
      </div>
      {children}
    </section>
  );
}

/** "Review the plan before rendering": approve, ask for a change, or cancel. */
export function PlanReviewCard({ job }) {
  const p = job.pending;
  const s = p.summary || {};
  const [mode, setMode] = useState('');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const send = async (decision) => {
    if (decision === 'change' && !comment.trim()) return setError('Say what to change.');
    setBusy(decision);
    setError('');
    try {
      await answerPlanReview(job.id, decision, comment);
    } catch (err) {
      setError(err.message);
      setBusy('');
    }
  };
  const rows = [
    ['Length', `${s.seconds ?? '?'} s · ${s.size || ''}`],
    ['Shots', `${s.segments ?? 0} (${s.looks ?? 0} with a look or flash)`],
    ['Captions', s.captions],
    ['B-roll and graphics', `${s.broll ?? 0} B-roll · ${s.graphics ?? 0} graphic shots`],
    ['Sound', `${s.sfx ?? 0} sound effects · music ${s.music || 'none'}`],
    ['Opening', (s.opening || []).join(' → ')],
    ['Text on screen', (s.overlays || []).join(' · ')],
  ].filter(([, v]) => v);
  return (
    <CardShell
      testid="plan-review"
      kicker="Approval needed"
      risk={p.risk}
      title={p.round > 1 ? `The Editor changed the plan (round ${p.round}). Render it?` : 'The team planned your edit. Render it?'}
      why="You asked to review the plan before rendering. Nothing is rendered until you approve."
      deadline={p.deadline}
      timeoutText="Renders as planned automatically"
    >
      <dl className="grid gap-x-6 gap-y-2 px-5 py-4 text-[13.5px] sm:grid-cols-[160px_1fr] sm:px-6">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="text-ink [overflow-wrap:anywhere]">{v}</dd>
          </div>
        ))}
      </dl>
      {s.notes && <p className="mx-5 mb-3 rounded-[12px] bg-canvas px-3.5 py-2.5 text-[13px] leading-relaxed text-muted [overflow-wrap:anywhere] sm:mx-6">Editor’s notes: {s.notes}</p>}
      <div className="space-y-3 border-t border-line px-5 py-4 sm:px-6">
        {mode === 'change' && (
          <div>
            <label htmlFor="plan-change" className="text-[13px] font-medium text-ink">What should the Editor change?</label>
            <textarea id="plan-change" value={comment} onChange={(e) => setComment(e.target.value.slice(0, 600))} rows={3} maxLength={600}
              placeholder="e.g. Start with the second clip and make the captions yellow."
              className="mt-1.5 w-full rounded-[12px] border border-line bg-white px-3.5 py-2.5 text-[14px] text-ink outline-none focus:border-blue" />
          </div>
        )}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
          {mode === 'change' ? (
            <>
              <Button onClick={() => send('change')} disabled={Boolean(busy)}>
                {busy === 'change' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <PencilLine size={16} strokeWidth={1.75} aria-hidden="true" />} Send the change
              </Button>
              <Button variant="secondary" onClick={() => setMode('')} disabled={Boolean(busy)}>Back</Button>
            </>
          ) : (
            <>
              <Button onClick={() => send('approve')} disabled={Boolean(busy)}>
                {busy === 'approve' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Check size={16} strokeWidth={2} aria-hidden="true" />} Approve and render
              </Button>
              <Button variant="secondary" onClick={() => setMode('change')} disabled={Boolean(busy) || p.round >= 3}>
                <PencilLine size={16} strokeWidth={1.75} aria-hidden="true" /> Ask for a change
              </Button>
              <button type="button" onClick={() => send('cancel')} disabled={Boolean(busy)} className="inline-flex h-11 items-center justify-center gap-1.5 px-3 text-[14px] font-medium text-muted hover:text-danger disabled:opacity-50 sm:ml-auto">
                <X size={15} strokeWidth={1.75} aria-hidden="true" /> Cancel the edit
              </button>
            </>
          )}
        </div>
        {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
      </div>
    </CardShell>
  );
}

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** "Needs your input": speech recognition is unsure, so the user confirms or corrects the transcript. */
export function TranscriptCard({ job }) {
  const p = job.pending;
  const clips = p.clips || [];
  const [edits, setEdits] = useState(() => Object.fromEntries(clips.map((c) => [c.file, c.lines.map((l) => l.text)])));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const send = async (decision) => {
    setBusy(decision);
    setError('');
    const changed = {};
    for (const c of clips) {
      const lines = c.lines.map((l, i) => ({ s: l.s, text: edits[c.file][i] })).filter((l, i) => l.text !== c.lines[i].text);
      if (lines.length) changed[c.file] = lines;
    }
    try {
      await answerTranscript(job.id, decision, decision === 'confirm' ? changed : {});
    } catch (err) {
      setError(err.message);
      setBusy('');
    }
  };
  return (
    <CardShell
      testid="transcript-confirm"
      icon={Mic}
      kicker="Needs your input"
      risk={p.risk}
      title={`Check what was said in ${clips.length === 1 ? 'this clip' : `${clips.length} clips`}`}
      why="Speech recognition is unsure about these words. Fix anything that is wrong so cuts and captions are right."
      deadline={p.deadline}
      timeoutText="Continues with the transcript as it is"
    >
      <div className="scroll-soft max-h-[420px] divide-y divide-line overflow-y-auto">
        {clips.map((c) => (
          <div key={c.file} className="px-5 py-4 sm:px-6">
            <p className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-ink">
              <span className="[overflow-wrap:anywhere]">{c.name}</span>
              <span className="rounded-full bg-[#FFF4E5] px-2 py-0.5 text-[11px] font-semibold text-[#9A5B00]">confidence {Math.round(c.quality * 100)}%</span>
            </p>
            <ul className="mt-2 space-y-1.5">
              {c.lines.map((l, i) => (
                <li key={`${l.s}-${i}`} className="flex items-center gap-2">
                  <span className="w-12 shrink-0 font-mono text-[11.5px] text-faint tabular-nums">{clock(l.s)}</span>
                  <input
                    aria-label={`Words at ${clock(l.s)} in ${c.name}`}
                    value={edits[c.file][i]}
                    maxLength={300}
                    onChange={(e) => setEdits((x) => ({ ...x, [c.file]: x[c.file].map((t, j) => (j === i ? e.target.value : t)) }))}
                    className="min-w-0 flex-1 rounded-[10px] border border-line bg-white px-3 py-1.5 text-[14px] text-ink outline-none focus:border-blue"
                  />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-2.5 border-t border-line px-5 py-4 sm:flex-row sm:items-center sm:px-6">
        <Button onClick={() => send('confirm')} disabled={Boolean(busy)}>
          {busy === 'confirm' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Check size={16} strokeWidth={2} aria-hidden="true" />} Confirm transcript
        </Button>
        <Button variant="secondary" onClick={() => send('keep')} disabled={Boolean(busy)}>Keep it as it is</Button>
        {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
      </div>
    </CardShell>
  );
}

/** Picks the card for what the Director is waiting for. */
export default function PendingCard({ job }) {
  const kind = job?.pending?.kind;
  if (kind === 'plan_review') return <PlanReviewCard key={job.pending.deadline} job={job} />;
  if (kind === 'transcript_confirm') return <TranscriptCard key={job.pending.deadline} job={job} />;
  if (job?.assetOptions?.length) {
    return (
      <div>
        <p className="mb-2 flex flex-wrap items-center gap-2 text-[12px] font-semibold tracking-[0.06em] text-orange-ink uppercase">
          <ShieldCheck size={15} strokeWidth={2} aria-hidden="true" /> Approval needed <RiskLabel risk={job.pending?.risk || 'medium'} />
          <span className="font-normal tracking-normal text-muted normal-case">Downloads files from the internet</span>
        </p>
        <ApprovalCard key={job.approvalDeadline} job={job} />
      </div>
    );
  }
  return null;
}

/** One-line text for the header while the edit is paused. */
export function pendingText(job) {
  const kind = job?.pending?.kind;
  if (kind === 'plan_review') return 'The team has planned your edit. Review it below before it is rendered.';
  if (kind === 'transcript_confirm') return 'Speech recognition is unsure about some words. Check them below.';
  return 'The edit is planned. Choose whether to add stock B-roll from the internet.';
}
