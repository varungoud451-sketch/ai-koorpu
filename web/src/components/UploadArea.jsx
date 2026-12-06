import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Clapperboard, FolderOpen, Film, Loader2, RotateCw, X, Plus } from 'lucide-react';
import { Button, Card, Label, Notice, ProgressBar, ProgressRing, SuccessCheck, ICON } from './ui.jsx';
import { ACCEPT, FOOTAGE_MAX, filesFromDrop, filesFromInput, formatBytes } from '../lib/files.js';
import EditOptions from './EditOptions.jsx';

/** Drag-and-drop state with an enter/leave counter so child elements don't cause flicker. */
function useDropTarget(onDrop) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  return {
    over,
    props: {
      onDragEnter: (e) => {
        e.preventDefault();
        depth.current += 1;
        setOver(true);
      },
      onDragOver: (e) => e.preventDefault(),
      onDragLeave: () => {
        depth.current = Math.max(0, depth.current - 1);
        if (!depth.current) setOver(false);
      },
      onDrop: (e) => {
        e.preventDefault();
        depth.current = 0;
        setOver(false);
        onDrop(e.dataTransfer);
      },
    },
  };
}

/** First-frame preview of a local video file. */
function Thumb({ file, className = '' }) {
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return <video src={`${url}#t=0.1`} muted playsInline preload="metadata" className={`bg-navy object-cover ${className}`} aria-hidden="true" tabIndex={-1} />;
}

function CardHeader({ tone, label, title, text }) {
  return (
    <div>
      <Label tone={tone}>{label}</Label>
      <h3 className="mt-4 font-display text-[22px] leading-tight font-semibold tracking-[-0.02em] text-ink">{title}</h3>
      <p className="mt-2 text-[14px] leading-relaxed text-muted">{text}</p>
    </div>
  );
}

function EmptyDrop({ tone, over, icon: Icon, heading, hint, children, dropProps }) {
  const toneOver = tone === 'blue' ? 'border-blue bg-blue-tint' : 'border-orange bg-orange-tint';
  const toneIdle =
    tone === 'blue'
      ? 'border-[#cdd8ff] bg-[linear-gradient(180deg,#F5F8FF_0%,#FFFFFF_100%)] hover:border-[#a9bbff]'
      : 'border-[#ffd3bd] bg-[linear-gradient(180deg,#FFF8F3_0%,#FFFFFF_100%)] hover:border-[#ffb894]';
  const disc = tone === 'blue' ? 'bg-white text-blue ring-1 ring-[#dbe3ff]' : 'bg-white text-orange-ink ring-1 ring-[#ffe0cf]';
  return (
    <div
      {...dropProps}
      className={`flex min-h-[288px] flex-1 flex-col items-center justify-center rounded-[16px] border-2 border-dashed px-6 py-10 text-center transition-all duration-300 ease-out ${
        over ? `${toneOver} -translate-y-1 shadow-[var(--shadow-lift)]` : toneIdle
      }`}
    >
      <span className={`flex size-14 items-center justify-center rounded-[16px] shadow-[var(--shadow-card)] transition-transform duration-300 ease-out ${disc} ${over ? 'scale-110 -rotate-3' : ''}`}>
        <Icon size={24} strokeWidth={1.5} aria-hidden="true" />
      </span>
      <p className="mt-5 text-[15px] font-medium text-ink">{over ? 'Drop to upload' : heading}</p>
      <p className="mt-1 text-[13px] text-muted">{hint}</p>
      <div className="mt-6 flex flex-col items-center gap-3">{children}</div>
    </div>
  );
}

const softBtn = {
  blue: 'bg-blue-tint text-blue hover:bg-[#dde6ff] hover:shadow-[0_8px_20px_-10px_rgba(35,71,255,.5)]',
  orange: 'bg-orange-tint text-orange-ink hover:bg-[#ffe6d6] hover:shadow-[0_8px_20px_-10px_rgba(255,106,43,.55)]',
};
function SoftButton({ tone, children, ...props }) {
  return (
    <button
      type="button"
      className={`inline-flex h-11 items-center gap-2 rounded-[12px] px-5 text-[14px] font-medium transition-all duration-200 hover:-translate-y-px ${softBtn[tone]}`}
      {...props}
    >
      {children}
    </button>
  );
}

// ---------------- Reference ----------------

function ReferenceCard({ uploads }) {
  const { reference: item, addFiles, remove, retry, notices, dismissNotice } = uploads;
  const input = useRef(null);
  const pick = () => input.current?.click();
  const drop = useDropTarget((dt) => filesFromDrop(dt).then(({ files }) => addFiles('reference', files)));

  return (
    <Card className="flex flex-col p-5 sm:p-8" aria-labelledby="ref-title">
      <CardHeader tone="blue" label="Reference" title={<span id="ref-title">Upload your reference video</span>} text="The edit style you want to copy. One video, up to 200 MB." />
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-label="Choose reference video"
        onChange={(e) => {
          if (e.target.files.length) addFiles('reference', e.target.files);
          e.target.value = '';
        }}
      />

      <div className="mt-6 flex flex-1 flex-col gap-3">
        {!item ? (
          <EmptyDrop tone="blue" over={drop.over} icon={Clapperboard} heading="Drag your reference here" hint="MP4, MOV, MKV, WebM or M4V" dropProps={drop.props}>
            <SoftButton tone="blue" onClick={pick}>Choose video</SoftButton>
          </EmptyDrop>
        ) : (
          <div
            {...drop.props}
            className={`relative flex min-h-[288px] flex-1 flex-col overflow-hidden rounded-[16px] border transition-all duration-300 ${
              drop.over ? '-translate-y-1 border-blue shadow-[var(--shadow-lift)]' : 'border-line'
            }`}
          >
            <div className="relative min-h-[200px] flex-1 overflow-hidden bg-navy">
              {/* Blurred fill behind a contained preview, so vertical and wide videos both look right */}
              <Thumb file={item.file} className="absolute inset-0 size-full scale-125 opacity-70 blur-2xl" />
              <Thumb file={item.file} className="absolute inset-0 size-full !bg-transparent !object-contain py-4" />
              {item.status === 'done' && (
                <div className="absolute top-3 right-3">
                  <SuccessCheck tone="blue" size={32} />
                </div>
              )}
              {(item.status === 'uploading' || item.status === 'queued') && (
                <div className="absolute inset-0 flex animate-fade-in flex-col items-center justify-center gap-3 bg-ink/55 backdrop-blur-[2px]">
                  <div className="relative">
                    <ProgressRing value={item.progress} tone="blue" size={64} />
                    <span className="absolute inset-0 flex items-center justify-center font-display text-[15px] font-semibold text-white tabular-nums">{item.progress}%</span>
                  </div>
                  <button type="button" onClick={() => remove(item.key)} className="rounded-full bg-white/15 px-3 py-1 text-[12px] font-medium text-white hover:bg-white/25">
                    Cancel
                  </button>
                </div>
              )}
              {item.status === 'error' && (
                <div className="absolute inset-0 flex animate-fade-in flex-col items-center justify-center gap-3 bg-white/90 px-6 text-center">
                  <p className="text-[14px] font-medium text-danger">{item.error}</p>
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => retry(item.key)}><RotateCw size={14} strokeWidth={1.75} /> Retry</Button>
                    <Button size="sm" variant="secondary" onClick={pick}>Choose another</Button>
                  </div>
                </div>
              )}
            </div>
            <div className="flex items-center gap-3 bg-white px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-medium text-ink" title={item.name}>{item.name}</p>
                <p className="text-[12px] text-muted" aria-live="polite">
                  {formatBytes(item.size)} · {item.status === 'done' ? 'Uploaded' : item.status === 'error' ? 'Failed' : `Uploading ${item.progress}%`}
                </p>
              </div>
              <button type="button" onClick={pick} className="rounded-[10px] px-3 py-1.5 text-[13px] font-medium text-blue hover:bg-blue-tint">Replace</button>
              <button type="button" onClick={() => remove(item.key)} className="rounded-[10px] p-2 text-muted hover:bg-canvas hover:text-ink" aria-label="Remove reference">
                <X size={16} strokeWidth={1.75} />
              </button>
            </div>
          </div>
        )}
        <Notice notice={notices.reference} onDismiss={() => dismissNotice('reference')} />
      </div>
    </Card>
  );
}

// ---------------- Raw footage ----------------

function ClipRow({ item, index, onRemove, onRetry }) {
  return (
    <li className="group flex animate-fade-in items-center gap-3 px-3 py-2.5">
      <span className="w-5 shrink-0 text-right font-mono text-[11px] text-faint">{String(index + 1).padStart(2, '0')}</span>
      <Film size={16} strokeWidth={1.5} className="shrink-0 text-orange" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] text-ink" title={item.name}>{item.name}</p>
        {item.status === 'uploading' && <ProgressBar value={item.progress} label={`Uploading ${item.name}`} className="mt-1.5 h-1" />}
        {item.status === 'error' && <p className="text-[12px] text-danger">{item.error}</p>}
      </div>
      <span className="shrink-0 text-[12px] text-muted tabular-nums">
        {item.status === 'uploading' ? `${item.progress}%` : item.status === 'queued' ? 'Waiting' : formatBytes(item.size)}
      </span>
      {item.status === 'error' && (
        <button type="button" onClick={onRetry} className="rounded-md p-1 text-muted hover:text-ink" aria-label={`Retry ${item.name}`}>
          <RotateCw size={14} strokeWidth={1.75} />
        </button>
      )}
      <button type="button" onClick={onRemove} className="rounded-md p-1 text-faint transition-colors hover:bg-canvas hover:text-ink" aria-label={`Remove ${item.name}`}>
        <X size={15} strokeWidth={1.75} />
      </button>
    </li>
  );
}

function FootageCard({ uploads }) {
  const { footage, folderName, footageBytes, footageProgress, footageReady, addFiles, remove, retry, cancelPending, notices, dismissNotice } = uploads;
  const folderInput = useRef(null);
  const clipsInput = useRef(null);
  const drop = useDropTarget((dt) =>
    filesFromDrop(dt).then(({ files, folderName: name }) => addFiles('footage', files, { folderName: name, replace: Boolean(name) && footage.length > 0 })),
  );
  const uploading = footage.some((f) => f.status === 'uploading' || f.status === 'queued');
  const failed = footage.filter((f) => f.status === 'error').length;

  const inputs = (
    <>
      <input
        ref={folderInput}
        type="file"
        webkitdirectory=""
        directory=""
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-label="Choose raw footage folder"
        onChange={(e) => {
          const { files, folderName: name } = filesFromInput(e.target.files);
          if (files.length || e.target.files.length) addFiles('footage', files, { folderName: name, replace: footage.length > 0 });
          e.target.value = '';
        }}
      />
      <input
        ref={clipsInput}
        type="file"
        accept={ACCEPT}
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-label="Add individual clips"
        onChange={(e) => {
          if (e.target.files.length) addFiles('footage', e.target.files);
          e.target.value = '';
        }}
      />
    </>
  );

  return (
    <Card className="flex flex-col p-5 sm:p-8" aria-labelledby="raw-title">
      <CardHeader tone="orange" label="Raw footage" title={<span id="raw-title">Upload your raw folder</span>} text="Select the folder with your unedited clips, up to 1 GB." />
      {inputs}

      <div className="mt-6 flex flex-1 flex-col gap-3">
        {!footage.length ? (
          <EmptyDrop tone="orange" over={drop.over} icon={FolderOpen} heading="Drag your folder here" hint="Only video files are kept, everything else is ignored" dropProps={drop.props}>
            <SoftButton tone="orange" onClick={() => folderInput.current?.click()}>Choose folder</SoftButton>
            <button type="button" onClick={() => clipsInput.current?.click()} className="rounded-md text-[13px] font-medium text-blue underline-offset-4 hover:underline">
              Add individual clips
            </button>
          </EmptyDrop>
        ) : (
          <div
            {...drop.props}
            className={`flex min-h-[288px] flex-1 flex-col overflow-hidden rounded-[16px] border transition-all duration-300 ${
              drop.over ? '-translate-y-1 border-orange bg-orange-tint/40 shadow-[var(--shadow-lift)]' : 'border-line'
            }`}
          >
            {/* Summary */}
            <div className="border-b border-line bg-white p-3.5 sm:p-4">
              <div className="flex items-center gap-3">
                <div className="flex shrink-0 -space-x-4">
                  {footage.slice(0, 3).map((f, i) => (
                    <Thumb
                      key={f.key}
                      file={f.file}
                      className={`h-9 w-12 rounded-[8px] border-2 border-white shadow-sm sm:h-10 sm:w-14 ${i === 2 ? 'hidden sm:block' : ''}`}
                    />
                  ))}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 truncate text-[14px] font-semibold text-ink">
                    <FolderOpen size={15} strokeWidth={1.75} className="shrink-0 text-orange" aria-hidden="true" />
                    <span className="truncate">{folderName || 'Selected clips'}</span>
                  </p>
                  <p className="text-[12px] text-muted" aria-live="polite">
                    {footage.length} clip{footage.length === 1 ? '' : 's'} ·{' '}
                    {uploading ? `uploading ${footageProgress}%` : failed ? `${failed} failed` : 'all uploaded'}
                  </p>
                </div>
                {footageReady ? (
                  <SuccessCheck tone="orange" size={30} />
                ) : uploading ? (
                  <div className="relative shrink-0">
                    <ProgressRing value={footageProgress} tone="orange" size={40} />
                    <span className="absolute inset-0 flex items-center justify-center text-[10px] font-semibold text-ink tabular-nums">{footageProgress}%</span>
                  </div>
                ) : null}
              </div>
              {uploading ? (
                <div className="mt-3.5 flex items-center gap-3">
                  <ProgressBar value={footageProgress} label="Footage upload progress" className="flex-1" />
                  <button type="button" onClick={() => cancelPending('footage')} className="text-[12px] font-medium text-muted hover:text-ink">
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="mt-3.5 flex items-center gap-3">
                  <div className="h-1 flex-1 overflow-hidden rounded-full bg-[#f1ede8]" role="meter" aria-label="Space used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((footageBytes / FOOTAGE_MAX) * 100)}>
                    <div className="h-full rounded-full bg-orange/70" style={{ width: `${Math.max(1, (footageBytes / FOOTAGE_MAX) * 100)}%` }} />
                  </div>
                  <span className="text-[12px] text-muted tabular-nums">{formatBytes(footageBytes)} of 1 GB</span>
                </div>
              )}
            </div>

            {/* Clip list */}
            <ul className="scroll-soft max-h-[208px] flex-1 divide-y divide-line overflow-y-auto bg-white" aria-label="Clips">
              {footage.map((f, i) => (
                <ClipRow key={f.key} item={f} index={i} onRemove={() => remove(f.key)} onRetry={() => retry(f.key)} />
              ))}
            </ul>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-canvas/60 px-4 py-2.5">
              <button type="button" onClick={() => folderInput.current?.click()} className="rounded-md text-[13px] font-medium text-ink hover:text-orange-ink">
                Choose another folder
              </button>
              <button type="button" onClick={() => clipsInput.current?.click()} className="inline-flex items-center gap-1 rounded-md text-[13px] font-medium text-blue hover:underline underline-offset-4">
                <Plus size={14} strokeWidth={2} aria-hidden="true" /> Add individual clips
              </button>
            </div>
          </div>
        )}
        <Notice notice={notices.footage} onDismiss={() => dismissNotice('footage')} />
      </div>
    </Card>
  );
}

// ---------------- Section ----------------

export default function UploadArea({ uploads, onStart, starting, startError, options, onOptionsChange, sources, notesCard, musicCard, notifyCard, styleSwitch, skillCard, skillMode = false, skillChosen = false }) {
  const { reference, footage, referenceReady, footageReady } = uploads;
  // With a Style Skill the reference card is replaced, so only the footage (and a chosen skill) must be ready.
  const ready = skillMode ? footageReady && skillChosen : uploads.ready;
  const busy = (!skillMode && reference && !referenceReady && reference.status !== 'error') || footage.some((f) => f.status === 'uploading' || f.status === 'queued');

  let helper = 'Add your reference and your raw folder to begin.';
  if (skillMode) {
    helper = !skillChosen ? 'Choose one of your Style Skills.' : !footage.length ? 'Now add your raw folder.' : busy ? 'Uploading… you can start as soon as everything is up.' : 'Fix or remove the failed uploads to continue.';
  } else if (reference && !footage.length) helper = 'Now add your raw folder.';
  else if (!reference && footage.length) helper = 'Now add your reference video.';
  else if (busy) helper = 'Uploading… you can start as soon as everything is up.';
  else if (reference && footage.length && !ready) helper = 'Fix or remove the failed uploads to continue.';
  if (ready) helper = 'Ready. Editing usually takes 2–10 minutes.';

  return (
    <div>
      {styleSwitch && <div className="mb-5 animate-fade-up">{styleSwitch}</div>}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="flex animate-fade-up flex-col [&>*]:flex-1">{skillMode ? skillCard : <ReferenceCard uploads={uploads} />}</div>
        <div className="flex animate-fade-up flex-col [animation-delay:90ms] [&>*]:flex-1"><FootageCard uploads={uploads} /></div>
      </div>

      {notesCard && <div className="mt-6 animate-fade-up [animation-delay:120ms]">{notesCard}</div>}

      <div className="mt-6 animate-fade-up [animation-delay:140ms]">
        <EditOptions options={options} onChange={onOptionsChange} sources={sources} />
      </div>

      {musicCard && <div className="mt-6 animate-fade-up [animation-delay:150ms]">{musicCard}</div>}

      {notifyCard && <div className="mt-6 animate-fade-up [animation-delay:160ms]">{notifyCard}</div>}

      <div className="mt-8 animate-fade-up [animation-delay:180ms]">
        <Button
          size="lg"
          className={`w-full ${ready && !starting ? 'shadow-[inset_0_1px_0_rgba(255,255,255,.22),0_18px_36px_-14px_rgba(255,106,43,.65)]' : ''}`}
          onClick={onStart}
          disabled={!ready || starting}
        >
          {starting ? <Loader2 size={18} strokeWidth={1.75} className="animate-spin" aria-hidden="true" /> : null}
          {starting ? 'Starting…' : 'Start editing'}
          {!starting && <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />}
        </Button>
        <p className="mt-3 text-center text-[13px] text-muted" aria-live="polite">
          {ready && <span className="mr-1.5 inline-block size-1.5 rounded-full bg-success align-middle" aria-hidden="true" />}
          {helper}
        </p>
        {startError && <p role="alert" className="mt-2 text-center text-[13px] text-danger">{startError}</p>}
      </div>
    </div>
  );
}
