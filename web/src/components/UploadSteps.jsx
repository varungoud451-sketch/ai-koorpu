import { useRef, useState } from 'react';
import { Check, Film, Upload, X, RotateCw, AlertCircle, ArrowRight, Loader2 } from 'lucide-react';
import { Button, ProgressBar, ICON } from './ui.jsx';
import { ACCEPT, formatBytes } from '../lib/files.js';

function StepMarker({ n, done, active }) {
  return (
    <div
      className={`flex size-7 shrink-0 items-center justify-center rounded-full border text-[13px] font-medium transition-colors ${
        done ? 'border-accent bg-accent text-white' : active ? 'border-ink text-ink' : 'border-line text-faint'
      }`}
      aria-hidden="true"
    >
      {done ? <Check size={14} strokeWidth={2} /> : n}
    </div>
  );
}

function FileRow({ item, onRemove, onRetry }) {
  const { name, size, status, progress, error } = item;
  return (
    <li className="animate-fade-in rounded-[10px] border border-line px-3 py-2.5">
      <div className="flex items-center gap-3">
        <Film {...ICON} className="shrink-0 text-faint" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-ink" title={name}>{name}</p>
          <p className="text-[12px] text-muted" aria-live="polite">
            {formatBytes(size)}
            {status === 'queued' && ' · Waiting'}
            {status === 'uploading' && ` · Uploading ${progress}%`}
            {status === 'done' && ' · Uploaded'}
            {status === 'error' && <span className="text-danger"> · {error}</span>}
          </p>
        </div>
        {status === 'done' && <Check {...ICON} className="text-success" aria-label="Uploaded" />}
        {status === 'error' && (
          <button type="button" onClick={onRetry} className="rounded-md p-1.5 text-muted hover:bg-subtle hover:text-ink" aria-label={`Retry ${name}`}>
            <RotateCw {...ICON} />
          </button>
        )}
        <button type="button" onClick={onRemove} className="rounded-md p-1.5 text-muted hover:bg-subtle hover:text-ink" aria-label={`Remove ${name}`}>
          <X {...ICON} />
        </button>
      </div>
      {(status === 'uploading' || status === 'queued') && (
        <ProgressBar value={progress} label={`Uploading ${name}`} className="mt-2.5" />
      )}
    </li>
  );
}

function Step({ n, title, hint, done, active, buttonLabel, multiple, items, onFiles, onRemove, onRetry, last }) {
  const input = useRef(null);
  const [dragging, setDragging] = useState(false);

  const onDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length) onFiles(e.dataTransfer.files);
  };

  return (
    <li className="relative flex gap-4">
      {!last && <span className="absolute top-9 bottom-1 left-[13px] w-px bg-line" aria-hidden="true" />}
      <StepMarker n={n} done={done} active={active} />
      <div
        className={`min-w-0 flex-1 rounded-[10px] pb-8 transition-colors ${dragging ? 'bg-accent-soft outline-2 outline-dashed outline-accent outline-offset-4' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-[180px] flex-1 pt-0.5">
            <h3 className="text-[15px] font-medium text-ink">{title}</h3>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">{hint}</p>
          </div>
          <Button variant="secondary" type="button" onClick={() => input.current?.click()}>
            <Upload {...ICON} aria-hidden="true" />
            {buttonLabel}
          </Button>
          <input
            ref={input}
            type="file"
            accept={ACCEPT}
            multiple={multiple}
            className="sr-only"
            tabIndex={-1}
            aria-label={title}
            onChange={(e) => {
              if (e.target.files.length) onFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>
        {items.length > 0 && (
          <ul className="mt-4 space-y-2" aria-label={`${title} files`}>
            {items.map((item) => (
              <FileRow key={item.key} item={item} onRemove={() => onRemove(item.key)} onRetry={() => onRetry(item.key)} />
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}

export default function UploadSteps({ uploads, onStart, starting, startError }) {
  const { reference, footage, addFiles, remove, retry, ready, notice, setNotice } = uploads;
  const referenceDone = reference.length === 1 && reference[0].status === 'done';
  const footageDone = footage.length > 0 && footage.every((f) => f.status === 'done');
  const footageTotal = footage.reduce((s, f) => s + f.size, 0);

  return (
    <div className="p-6 sm:p-8">
      {notice && (
        <div role="alert" className="mb-6 flex items-start gap-3 rounded-[10px] border border-line bg-subtle px-4 py-3 text-[13px] text-ink">
          <AlertCircle {...ICON} className="mt-0.5 shrink-0 text-danger" aria-hidden="true" />
          <p className="flex-1">{notice}</p>
          <button type="button" onClick={() => setNotice(null)} className="text-muted hover:text-ink" aria-label="Dismiss">
            <X {...ICON} />
          </button>
        </div>
      )}

      <ol>
        <Step
          n={1}
          title="Upload reference"
          hint="The edit you want to copy. One video, up to 200 MB."
          done={referenceDone}
          active={!referenceDone}
          buttonLabel={reference.length ? 'Replace' : 'Choose video'}
          items={reference}
          onFiles={(files) => addFiles('reference', files)}
          onRemove={remove}
          onRetry={retry}
        />
        <Step
          n={2}
          title="Upload raw footage"
          hint={
            footage.length
              ? `${footage.length} clip${footage.length > 1 ? 's' : ''} · ${formatBytes(footageTotal)} of 1 GB`
              : 'Your unedited clips. Add several at once, up to 1 GB in total.'
          }
          done={footageDone}
          active={referenceDone && !footageDone}
          buttonLabel={footage.length ? 'Add more' : 'Choose clips'}
          multiple
          items={footage}
          onFiles={(files) => addFiles('footage', files)}
          onRemove={remove}
          onRetry={retry}
        />
        <li className="flex gap-4">
          <StepMarker n={3} done={false} active={ready} />
          <div className="min-w-0 flex-1">
            <h3 className="pt-0.5 text-[15px] font-medium text-ink">Start editing</h3>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">
              {ready ? 'Everything is uploaded. Editing usually takes 3–10 minutes.' : 'Available once both uploads are finished.'}
            </p>
            <Button className="mt-4" onClick={onStart} disabled={!ready || starting}>
              {starting ? <Loader2 {...ICON} className="animate-spin" aria-hidden="true" /> : null}
              Start editing
              {!starting && <ArrowRight {...ICON} aria-hidden="true" />}
            </Button>
            {startError && <p role="alert" className="mt-3 text-[13px] text-danger">{startError}</p>}
          </div>
        </li>
      </ol>
    </div>
  );
}
