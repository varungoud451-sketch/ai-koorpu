// My Music: the user's private library of their own tracks (Pro: 5, Creator: 20), plus previews of generated music.
// Upload needs the rights checkbox; the server checks the plan, file type, 20 MB limit and the rights again.
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, Check, Loader2, Lock, Music, Pencil, Trash2, Upload, X } from 'lucide-react';
import { Card, ProgressBar } from '../components/ui.jsx';
import UpgradeModal from '../components/UpgradeModal.jsx';
import { PlayButton, Waveform, fmtTime, seekTo, stopPlayer, togglePlay, usePlayer } from '../components/MusicTrack.jsx';
import { deleteTrack, generatedAudioUrl, getMusic, renameTrack, trackAudioUrl, uploadTrack } from '../lib/api.js';
import { planLabel } from '../../../src/config/plans.js';

const ACCEPT = '.mp3,.wav,.m4a,audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/x-m4a';

export function CopyrightNote({ className = '' }) {
  return (
    <p className={`flex items-start gap-2.5 rounded-[12px] bg-orange-tint px-4 py-3 text-[13px] leading-relaxed text-ink ${className}`}>
      <AlertTriangle size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-orange-ink" aria-hidden="true" />
      <span>Instagram, YouTube and other apps may mute or block videos with copyrighted songs. Use music you made, bought a licence for, or that is royalty-free.</span>
    </p>
  );
}

function TrackRow({ track, onChanged, onError }) {
  const key = `t:${track.id}`;
  const url = trackAudioUrl(track.id);
  const { playing, progress } = usePlayer(key);
  const [mode, setMode] = useState(null); // 'rename' | 'delete'
  const [name, setName] = useState(track.name);
  const [busy, setBusy] = useState(false);
  const inputId = useId();

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await renameTrack(track.id, name);
      setMode(null);
      onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      stopPlayer();
      await deleteTrack(track.id);
      onChanged();
    } catch (err) {
      onError(err.message);
      setBusy(false);
    }
  };

  return (
    <li className="grid grid-cols-[auto_1fr_auto] items-center gap-x-4 gap-y-3 py-4 sm:grid-cols-[auto_minmax(0,220px)_1fr_auto]">
      <PlayButton playing={playing} onClick={() => togglePlay(key, url)} label={track.name} />
      <div className="min-w-0">
        {mode === 'rename' ? (
          <form onSubmit={save} className="flex items-center gap-1.5">
            <label htmlFor={inputId} className="sr-only">Track name</label>
            <input id={inputId} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus
              className="h-9 w-full min-w-0 rounded-[10px] border border-line px-3 text-[14px] text-ink focus:border-blue focus:outline-none" />
            <button type="submit" disabled={busy || !name.trim()} aria-label="Save name" className="flex size-9 shrink-0 items-center justify-center rounded-full text-success hover:bg-canvas"><Check size={17} strokeWidth={2} aria-hidden="true" /></button>
            <button type="button" onClick={() => { setMode(null); setName(track.name); }} aria-label="Cancel" className="flex size-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-canvas"><X size={17} strokeWidth={1.75} aria-hidden="true" /></button>
          </form>
        ) : (
          <>
            <p className="truncate text-[15px] font-semibold text-ink">{track.name}</p>
            <p className="mt-0.5 text-[12px] text-muted">
              {fmtTime(track.duration)} · {track.bpm ? `${Math.round(track.bpm)} BPM` : 'tempo not found'} · {track.ext.slice(1).toUpperCase()}
            </p>
          </>
        )}
      </div>
      <Waveform peaks={track.peaks} progress={progress} duration={track.duration} label={track.name} onSeek={(f) => seekTo(key, url, f)}
        className="col-span-3 row-start-2 sm:col-span-1 sm:row-start-auto" />
      <div className="flex items-center gap-1">
        {mode === 'delete' ? (
          <span className="flex items-center gap-1.5">
            <button type="button" onClick={remove} disabled={busy} className="inline-flex h-9 items-center rounded-[10px] bg-danger px-3 text-[13px] font-medium text-white hover:opacity-90">
              {busy ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : 'Delete'}
            </button>
            <button type="button" onClick={() => setMode(null)} className="inline-flex h-9 items-center rounded-[10px] px-3 text-[13px] font-medium text-muted hover:bg-canvas">Keep</button>
          </span>
        ) : (
          <>
            <button type="button" onClick={() => setMode('rename')} aria-label={`Rename ${track.name}`} className="flex size-9 items-center justify-center rounded-full text-muted hover:bg-canvas hover:text-ink"><Pencil size={16} strokeWidth={1.75} aria-hidden="true" /></button>
            <button type="button" onClick={() => setMode('delete')} aria-label={`Delete ${track.name}`} className="flex size-9 items-center justify-center rounded-full text-muted hover:bg-danger-tint hover:text-danger"><Trash2 size={16} strokeWidth={1.75} aria-hidden="true" /></button>
          </>
        )}
      </div>
    </li>
  );
}

function GeneratedCard({ mood }) {
  const key = `g:${mood.id}`;
  const url = generatedAudioUrl(mood.id);
  const { playing, progress } = usePlayer(key);
  return (
    <div className="rounded-[16px] border border-line bg-white p-4">
      <div className="flex items-center gap-3">
        <PlayButton playing={playing} onClick={() => togglePlay(key, url)} label={`${mood.label} generated music`} size={36} />
        <div className="min-w-0">
          <p className="text-[14px] font-semibold text-ink">{mood.label} <span className="font-normal text-muted">· {mood.bpm} BPM</span></p>
          <p className="truncate text-[12px] text-muted">{mood.hint}</p>
        </div>
      </div>
      <Waveform peaks={mood.peaks} progress={progress} duration={mood.duration} label={`${mood.label} generated music`} onSeek={(f) => seekTo(key, url, f)} height={32} className="mt-3" />
    </div>
  );
}

function UploadPanel({ state, onUploaded, onLocked }) {
  const fileRef = useRef(null);
  const [file, setFile] = useState(null);
  const [name, setName] = useState('');
  const [rights, setRights] = useState(false);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);
  const [drag, setDrag] = useState(false);
  const abortRef = useRef(null);
  const nameId = useId();
  const rightsId = useId();
  const full = state.tracks.length >= state.maxTracks;

  const pick = (f) => {
    setError(null);
    if (!f) return;
    if (!/\.(mp3|wav|m4a)$/i.test(f.name)) return setError('Please choose an mp3, wav or m4a file.');
    if (f.size > state.maxBytes) return setError('This file is larger than 20 MB.');
    setFile(f);
    setName(f.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 60));
    setRights(false);
  };
  const reset = () => {
    setFile(null);
    setProgress(null);
    if (fileRef.current) fileRef.current.value = '';
  };
  const send = async (e) => {
    e.preventDefault();
    if (!rights) return setError('Please confirm you have the rights to use this music.');
    setError(null);
    setProgress(0);
    const job = uploadTrack(file, { name, rights }, setProgress);
    abortRef.current = job.abort;
    try {
      const res = await job.promise;
      reset();
      onUploaded(res);
    } catch (err) {
      setProgress(null);
      if (err.cancelled) return;
      if (err.status === 402) onLocked(err.data?.requiredPlan || 'creator');
      setError(err.message);
    }
  };

  if (full) {
    const next = state.maxTracks < 20 ? 'creator' : null;
    return (
      <div className="rounded-[16px] border border-line bg-canvas px-5 py-6 text-center">
        <p className="text-[14px] font-semibold text-ink">Your library is full ({state.tracks.length} of {state.maxTracks} tracks)</p>
        <p className="mt-1 text-[13px] text-muted">Delete a track to add another{next ? `, or move to ${planLabel(next)} for 20 tracks` : ''}.</p>
        {next && <button type="button" onClick={() => onLocked(next)} className="btn-secondary mt-4 inline-flex h-10 items-center rounded-[12px] px-4 text-[14px] font-medium">See {planLabel(next)}</button>}
      </div>
    );
  }

  if (!file) {
    return (
      <div>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}
          className={`flex w-full flex-col items-center rounded-[16px] border-2 border-dashed px-5 py-8 text-center transition-colors duration-200 ${drag ? 'border-orange bg-orange-tint' : 'border-line bg-canvas hover:border-orange/60'}`}
        >
          <span className="flex size-11 items-center justify-center rounded-[12px] bg-white text-orange-ink shadow-[0_1px_3px_rgba(11,18,32,.08)]"><Upload size={20} strokeWidth={1.75} aria-hidden="true" /></span>
          <span className="mt-3 text-[15px] font-semibold text-ink">Add a track</span>
          <span className="mt-1 text-[13px] text-muted">mp3, wav or m4a · up to 20 MB · drop it here or click</span>
        </button>
        <input ref={fileRef} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => pick(e.target.files?.[0])} />
        {error && <p role="alert" className="mt-2 text-[13px] text-danger">{error}</p>}
      </div>
    );
  }

  const uploading = progress !== null;
  return (
    <form onSubmit={send} className="rounded-[16px] border border-line bg-canvas p-5">
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-white text-orange-ink"><Music size={18} strokeWidth={1.75} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold text-ink">{file.name}</p>
          <p className="text-[12px] text-muted">{(file.size / 1024 / 1024).toFixed(1)} MB</p>
        </div>
      </div>
      <label htmlFor={nameId} className="mt-4 block text-[13px] font-medium text-ink">Name</label>
      <input id={nameId} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} disabled={uploading}
        className="mt-1.5 h-11 w-full rounded-[12px] border border-line bg-white px-3.5 text-[14px] text-ink focus:border-blue focus:outline-none" />
      <label htmlFor={rightsId} className="mt-4 flex cursor-pointer items-start gap-3 rounded-[12px] bg-white px-4 py-3">
        <input id={rightsId} type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} disabled={uploading} className="mt-0.5 size-4 shrink-0 accent-[var(--color-orange)]" />
        <span className="text-[14px] leading-snug text-ink">I own this music or have the rights to use it in my videos.</span>
      </label>
      <CopyrightNote className="mt-3" />
      {uploading && (
        <div className="mt-4" aria-live="polite">
          <p className="mb-2 text-[13px] text-muted">{progress >= 99 ? 'Finding the tempo and drawing the waveform…' : `Uploading… ${progress}%`}</p>
          <ProgressBar value={progress} label="Upload progress" />
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-[13px] text-danger">{error}</p>}
      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={() => (uploading ? abortRef.current?.() : reset())} className="btn-secondary inline-flex h-11 items-center justify-center rounded-[12px] px-5 text-[14px] font-medium">Cancel</button>
        <button type="submit" disabled={uploading || !rights || !name.trim()} className="btn-primary inline-flex h-11 items-center justify-center gap-2 rounded-[12px] px-5 text-[14px] font-medium disabled:opacity-50">
          {uploading ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Upload size={16} strokeWidth={1.75} aria-hidden="true" />} Upload track
        </button>
      </div>
    </form>
  );
}

export default function MusicPage({ me }) {
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [upgrade, setUpgrade] = useState(null);
  const load = useCallback(() => getMusic().then(setState).catch((e) => setError(e.message)), []);
  useEffect(() => {
    load();
    return () => stopPlayer();
  }, [load]);
  const closeUpgrade = useCallback(() => setUpgrade(null), []);

  return (
    <main className="min-h-[calc(100vh-4rem)] bg-canvas py-14 sm:py-20">
      <div className="mx-auto max-w-[1000px] px-5 sm:px-8">
        <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[13px] font-semibold tracking-[0.08em] text-blue uppercase">My Music</p>
            <h1 className="mt-3 font-display text-[32px] leading-[1.1] font-bold tracking-[-0.035em] text-ink sm:text-[40px]">Your music library</h1>
            <p className="mt-3 max-w-[560px] text-[15px] leading-relaxed text-muted">Pick a track in the Studio and the editor fits it to your edit: trimmed or looped, faded, quieter under speech, with beats on the cuts. Only you can hear your tracks.</p>
          </div>
          {state?.canUpload && (
            <span className="rounded-full bg-white px-3.5 py-1.5 text-[13px] font-medium text-ink shadow-[0_1px_3px_rgba(11,18,32,.08)]">{state.tracks.length} of {state.maxTracks} tracks</span>
          )}
        </div>
        {error && <p role="alert" className="mb-4 text-[14px] text-danger">{error}</p>}
        {!state && !error && <p className="flex items-center gap-2 text-[14px] text-muted"><Loader2 size={16} className="animate-spin" aria-hidden="true" /> Loading…</p>}
        {state && (
          <div className="grid gap-6">
            <Card className="p-5 sm:p-8">
              <h2 className="text-[17px] font-semibold text-ink">Your tracks</h2>
              {state.canUpload ? (
                <>
                  <div className="mt-5">
                    <UploadPanel state={state} onUploaded={(res) => setState(res)} onLocked={(plan) => setUpgrade(plan)} />
                  </div>
                  {state.tracks.length > 0 ? (
                    <ul className="mt-4 divide-y divide-line">
                      {state.tracks.map((t) => <TrackRow key={t.id} track={t} onChanged={load} onError={setError} />)}
                    </ul>
                  ) : (
                    <p className="mt-5 text-[14px] text-muted">No tracks yet. Add your first one above.</p>
                  )}
                </>
              ) : (
                <div className="mt-5 flex flex-col items-start gap-4 rounded-[16px] border border-blue/20 bg-blue-tint/60 px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-white text-blue"><Lock size={18} strokeWidth={1.75} aria-hidden="true" /></span>
                    <div>
                      <p className="text-[15px] font-semibold text-ink">Use your own music with {planLabel(state.requiredPlan || 'pro')}</p>
                      <p className="mt-1 text-[13px] text-muted">Pro keeps 5 tracks, Creator 20. On your plan, edits can use the generated music below.</p>
                    </div>
                  </div>
                  <button type="button" onClick={() => setUpgrade(state.requiredPlan || 'pro')} className="btn-primary inline-flex h-11 shrink-0 items-center rounded-[12px] px-5 text-[14px] font-medium">See {planLabel(state.requiredPlan || 'pro')}</button>
                </div>
              )}
            </Card>

            <Card className="p-5 sm:p-8">
              <h2 className="text-[17px] font-semibold text-ink">Generated music</h2>
              <p className="mt-1 text-[14px] text-muted">Made on our computer for your edit, free on every plan and safe to post anywhere.</p>
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                {state.generated.map((g) => <GeneratedCard key={g.id} mood={g} />)}
              </div>
            </Card>
            {state.canUpload && <CopyrightNote />}
          </div>
        )}
      </div>
      <UpgradeModal open={Boolean(upgrade)} onClose={closeUpgrade} feature={upgrade === 'creator' ? 'More than 5 music tracks' : 'Your own music'} requiredPlan={upgrade || 'pro'} demo={Boolean(me?.demoMode)} />
    </main>
  );
}
