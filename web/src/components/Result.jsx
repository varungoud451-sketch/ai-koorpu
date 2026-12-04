import { useEffect, useState } from 'react';
import { Download, Plus, Loader2, MessageCircle, Mail } from 'lucide-react';
import { Button, Card, Label, ProgressBar, SuccessCheck } from './ui.jsx';
import { creditsUrl, downloadUrl, referenceUrl, resultUrl } from '../lib/api.js';

function Player({ tone, label, meta, src, busy, busyText }) {
  return (
    <figure className="min-w-0">
      <figcaption className="mb-3 flex items-center justify-between gap-2">
        <Label tone={tone}>{label}</Label>
        {meta}
      </figcaption>
      <div
        className={`relative overflow-hidden rounded-[16px] bg-ink shadow-[var(--shadow-card)] ${
          tone === 'orange' ? 'ring-2 ring-orange/70 ring-offset-2 ring-offset-white' : 'ring-1 ring-blue/25 ring-offset-2 ring-offset-white'
        }`}
      >
        <video key={src} src={`${src}#t=0.1`} controls playsInline preload="metadata" className="aspect-[4/5] max-h-[46vh] min-h-[240px] w-full object-contain" />
        {busy && (
          <div className="absolute inset-0 flex animate-fade-in flex-col items-center justify-center gap-2 bg-ink/60 backdrop-blur-[3px]">
            <Loader2 size={22} strokeWidth={1.75} className="animate-spin text-white" aria-hidden="true" />
            <span className="text-[13px] font-medium text-white">{busyText}</span>
          </div>
        )}
      </div>
    </figure>
  );
}

/** "Email sent to a***@gmail.com · WhatsApp not sent (not set up yet)". Skipped-because-off channels are not shown. */
export function NotifyStatus({ notifications }) {
  if (!notifications) return null;
  const items = [
    ['email', Mail, 'Email'],
    ['whatsapp', MessageCircle, 'WhatsApp'],
  ]
    .map(([key, Icon, name]) => {
      const n = notifications[key];
      if (!n || (n.status === 'skipped' && n.detail === 'turned off')) return null;
      const text = n.status === 'sent'
        ? `${name} ${n.detail?.startsWith('dry run') ? 'ready (test mode, not sent)' : 'sent'}${n.to ? ` to ${n.to}` : ''}`
        : n.status === 'failed'
          ? `${name} to ${n.to || 'you'} could not be sent`
          : `${name} not sent${n.detail ? ` (${n.detail})` : ''}`;
      return { key, Icon, text, ok: n.status === 'sent' };
    })
    .filter(Boolean);
  if (!items.length) return null;
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5" aria-label="Notifications">
      {items.map(({ key, Icon, text, ok }) => (
        <li key={key} className={`flex items-center gap-1.5 text-[13px] ${ok ? 'text-ink' : 'text-muted'}`}>
          <Icon size={14} strokeWidth={1.75} className={ok ? 'text-success' : 'text-faint'} aria-hidden="true" />
          {text}
        </li>
      ))}
    </ul>
  );
}

export default function Result({ job, revising, onRestart, onOpenChat }) {
  const latest = job.version;
  const [selected, setSelected] = useState(latest);
  useEffect(() => setSelected(latest), [latest]); // jump to a new version when it arrives

  return (
    <Card className="animate-fade-up p-6 sm:p-10">
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div className="flex items-start gap-4">
          <SuccessCheck tone="orange" size={40} />
          <div>
            <h2 className="font-display text-[28px] leading-tight font-bold tracking-[-0.03em] text-ink sm:text-[32px]">Your edit is ready</h2>
            <p className="mt-1.5 text-[15px] text-muted">Compare it with the reference, download it, or ask for changes.</p>
            <NotifyStatus notifications={job.notifications} />
          </div>
        </div>
        {latest > 1 && (
          <div className="flex items-center gap-1 rounded-[12px] border border-line bg-canvas p-1" role="group" aria-label="Choose version">
            {Array.from({ length: latest }, (_, i) => i + 1).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setSelected(v)}
                aria-pressed={selected === v}
                className={`h-8 rounded-[9px] px-3 text-[13px] font-medium transition-all ${
                  selected === v ? 'bg-white text-ink shadow-[0_1px_3px_rgba(11,18,32,.12)]' : 'text-muted hover:text-ink'
                }`}
              >
                v{v}
              </button>
            ))}
          </div>
        )}
      </div>

      {revising && (
        <div className="mt-8 space-y-2" aria-live="polite">
          <div className="flex justify-between text-[13px] text-muted">
            <span>Making v{latest + 1} · {job.stageLabel}</span>
            <span className="tabular-nums">{job.progress}%</span>
          </div>
          <ProgressBar value={job.progress} label="Revision progress" />
        </div>
      )}

      <div className="mt-8 grid grid-cols-2 gap-4 sm:gap-8">
        <Player tone="blue" label="Reference" src={referenceUrl(job.id)} />
        <Player
          tone="orange"
          label="Your edit"
          meta={<span className="font-mono text-[12px] text-muted">v{selected}</span>}
          src={resultUrl(job.id, selected)}
          busy={revising}
          busyText={`Making v${latest + 1}…`}
        />
      </div>

      <div className="mt-10 flex flex-col gap-3 border-t border-line pt-8 sm:flex-row sm:items-center">
        <a
          href={downloadUrl(job.id, selected)}
          download
          className="btn-primary inline-flex h-14 items-center justify-center gap-2.5 rounded-[14px] px-8 text-[16px] font-medium whitespace-nowrap"
        >
          <Download size={19} strokeWidth={1.75} aria-hidden="true" /> Download MP4
        </a>
        <Button variant="secondary" size="lg" onClick={onOpenChat}>
          <MessageCircle size={18} strokeWidth={1.75} aria-hidden="true" /> Ask for changes
        </Button>
        <button
          type="button"
          onClick={onRestart}
          disabled={revising}
          className="inline-flex h-14 items-center justify-center gap-2 rounded-[14px] px-4 text-[15px] font-medium whitespace-nowrap text-muted transition-colors hover:text-ink disabled:opacity-50 sm:ml-auto"
        >
          <Plus size={17} strokeWidth={1.75} aria-hidden="true" /> Start a new edit
        </button>
      </div>

      {job.assets?.length > 0 && (
        <div className="mt-8 rounded-[14px] bg-canvas px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[13px] font-semibold text-ink">Assets used</h3>
            <a href={creditsUrl(job.id)} download className="text-[12px] font-medium text-blue underline-offset-4 hover:underline">
              Download credits.txt
            </a>
          </div>
          <ul className="mt-2 space-y-1.5">
            {job.assets.map((a) => (
              <li key={a.id} className="text-[13px] leading-relaxed text-muted">
                {a.type === 'video' ? 'Video' : 'Image'} “{a.title || a.query}” by {a.creator}, via{' '}
                {a.sourceUrl ? (
                  <a href={a.sourceUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-blue underline-offset-4 hover:underline">{a.provider}</a>
                ) : (
                  a.provider
                )}{' '}
                ·{' '}
                {a.licenseUrl ? (
                  <a href={a.licenseUrl} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">{a.license}</a>
                ) : (
                  a.license
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
