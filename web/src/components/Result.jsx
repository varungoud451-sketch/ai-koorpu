import { useEffect, useState } from 'react';
import { Download, Plus, Loader2 } from 'lucide-react';
import { Button, ProgressBar, Tag, ICON } from './ui.jsx';
import { downloadUrl, referenceUrl, resultUrl } from '../lib/api.js';

function Player({ label, src, tag, busy }) {
  return (
    <figure className="min-w-0">
      <figcaption className="mb-2.5 flex items-center gap-2 text-[13px] font-medium text-ink">
        {label}
        {tag}
      </figcaption>
      <div className="relative overflow-hidden rounded-[10px] border border-line bg-subtle">
        <video key={src} src={src} controls playsInline preload="metadata" className="aspect-[9/12] w-full bg-subtle object-contain" />
        {busy && (
          <div className="absolute inset-0 flex items-center justify-center bg-white/70 backdrop-blur-[2px]">
            <span className="flex items-center gap-2 text-[13px] text-ink">
              <Loader2 {...ICON} className="animate-spin" aria-hidden="true" /> Re-editing…
            </span>
          </div>
        )}
      </div>
    </figure>
  );
}

export default function Result({ job, revising, onRestart }) {
  const latest = job.version;
  const [selected, setSelected] = useState(latest);
  useEffect(() => setSelected(latest), [latest]); // jump to a new version when it arrives

  return (
    <div className="animate-fade-in space-y-6 p-6 sm:p-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-[17px] font-medium text-ink">Your edit is ready</h2>
          <p className="mt-1 text-[13px] text-muted">Compare it with the reference, then download or ask the assistant for changes.</p>
        </div>
        {latest > 1 && (
          <div className="flex items-center gap-1 rounded-[10px] border border-line p-0.5" role="group" aria-label="Choose version">
            {Array.from({ length: latest }, (_, i) => i + 1).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setSelected(v)}
                aria-pressed={selected === v}
                className={`h-7 rounded-lg px-2.5 text-[12px] font-medium transition-colors ${
                  selected === v ? 'bg-ink text-white' : 'text-muted hover:text-ink'
                }`}
              >
                v{v}
              </button>
            ))}
          </div>
        )}
      </div>

      {revising && (
        <div className="space-y-2" aria-live="polite">
          <div className="flex justify-between text-[12px] text-muted">
            <span>Making v{latest + 1} · {job.stageLabel}</span>
            <span className="tabular-nums">{job.progress}%</span>
          </div>
          <ProgressBar value={job.progress} label="Revision progress" />
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-5">
        <Player label="Reference" src={referenceUrl(job.id)} />
        <Player
          label="Your edit"
          src={resultUrl(job.id, selected)}
          tag={<Tag className={selected === latest ? 'border-accent/30 text-accent' : ''}>v{selected}</Tag>}
          busy={revising}
        />
      </div>

      <div className="flex flex-wrap gap-3 border-t border-line pt-6">
        <a
          href={downloadUrl(job.id, selected)}
          className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-accent px-4 text-[14px] font-medium text-white transition-colors hover:bg-[#244ae0]"
          download
        >
          <Download {...ICON} aria-hidden="true" /> Download MP4
        </a>
        <Button variant="secondary" onClick={onRestart} disabled={revising}>
          <Plus {...ICON} aria-hidden="true" /> Start a new edit
        </Button>
      </div>
    </div>
  );
}
