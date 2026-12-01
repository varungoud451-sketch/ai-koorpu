import { useEffect, useState } from 'react';
import { Image as ImageIcon, Film, ShieldCheck, Loader2 } from 'lucide-react';
import { Button } from './ui.jsx';
import { answerAssets } from '../lib/api.js';

const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function Countdown({ deadline }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, Math.round((deadline - now) / 1000));
  return <span className="tabular-nums">{fmtTime(left)}</span>;
}

/** Shown while the job waits for the user to approve or skip internet assets. */
export default function ApprovalCard({ job }) {
  const [busy, setBusy] = useState(null); // 'approve' | 'skip'
  const [error, setError] = useState(null);
  const sources = job.assetSources?.length ? job.assetSources.join(', ') : null;

  const answer = async (approve) => {
    setBusy(approve ? 'approve' : 'skip');
    setError(null);
    try {
      await answerAssets(job.id, approve);
    } catch (err) {
      setError(err.message);
      setBusy(null);
    }
  };

  return (
    <section aria-labelledby="approval-title" className="animate-fade-up overflow-hidden rounded-[16px] border border-orange/40 bg-white shadow-[0_16px_40px_-20px_rgba(255,106,43,.45)]">
      <div className="border-b border-line bg-orange-tint/60 px-5 py-4 sm:px-6">
        <h3 id="approval-title" className="font-display text-[18px] font-semibold tracking-[-0.01em] text-ink">
          Add {job.assetRequests.length} stock {job.assetRequests.length === 1 ? 'asset' : 'assets'} from the internet?
        </h3>
        <p className="mt-1 text-[13px] leading-relaxed text-muted">
          The plan is ready. These would fill B-roll moments your footage can’t cover. Nothing is downloaded unless you approve.
        </p>
      </div>

      <ul className="scroll-soft max-h-[300px] divide-y divide-line overflow-y-auto" aria-label="Proposed assets">
        {job.assetRequests.map((r) => {
          const Icon = r.type === 'video' ? Film : ImageIcon;
          return (
            <li key={r.id} className="flex gap-3 px-5 py-3.5 sm:px-6">
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-blue-tint text-blue">
                <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-medium text-ink">
                  {r.type === 'video' ? 'Video' : 'Image'}: “{r.query}”
                </p>
                {r.purpose && <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{r.purpose}</p>}
              </div>
              <span className="shrink-0 font-mono text-[12px] text-faint">
                {fmtTime(r.start_time)} · {r.duration}s
              </span>
            </li>
          );
        })}
      </ul>

      <div className="space-y-4 border-t border-line px-5 py-4 sm:px-6">
        <p className="flex items-start gap-2 text-[12px] leading-relaxed text-muted">
          <ShieldCheck size={15} strokeWidth={1.75} className="mt-px shrink-0 text-blue" aria-hidden="true" />
          <span>
            Only free-to-use stock sources are searched{sources ? ` (${sources})` : ''}, through their official APIs. Credits are shown with your edit.
            {!sources && ' No stock sources are set up on this server, so approving will continue with your footage only.'}
          </span>
        </p>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <Button onClick={() => answer(true)} disabled={Boolean(busy)}>
            {busy === 'approve' && <Loader2 size={16} strokeWidth={1.75} className="animate-spin" aria-hidden="true" />}
            Approve and fetch
          </Button>
          <Button variant="secondary" onClick={() => answer(false)} disabled={Boolean(busy)}>
            {busy === 'skip' && <Loader2 size={16} strokeWidth={1.75} className="animate-spin" aria-hidden="true" />}
            Skip, edit without them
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
