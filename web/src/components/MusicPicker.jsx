// Studio: background music for this edit. None, generated (every plan) or one of the user's own tracks (Pro and
// Creator; the server checks again and answers 402). The Sound Designer fits the choice to the edit.
import { useEffect, useId, useState } from 'react';
import { Lock, Music2 } from 'lucide-react';
import { Card } from './ui.jsx';
import { PlayButton, fmtTime, togglePlay, usePlayer, stopPlayer } from './MusicTrack.jsx';
import { CopyrightNote } from '../pages/MusicPage.jsx';
import { Link } from '../lib/router.jsx';
import { generatedAudioUrl, getMusic, trackAudioUrl } from '../lib/api.js';
import { planLabel } from '../../../src/config/plans.js';

export const NO_MUSIC = { source: 'none' };

function SourceTabs({ value, onChange, locked, labelId, requiredPlan }) {
  const opts = [
    { v: 'none', label: 'No music' },
    { v: 'generated', label: 'Generated' },
    { v: 'track', label: 'My Music', locked },
  ];
  return (
    <div role="radiogroup" aria-labelledby={labelId} className="grid grid-cols-3 gap-1 rounded-[14px] border border-line bg-canvas p-1">
      {opts.map((o) => {
        const active = value === o.v;
        return (
          <button key={o.v} type="button" role="radio" aria-checked={active} onClick={() => onChange(o.v)}
            className={`flex h-10 items-center justify-center gap-1.5 rounded-[10px] px-2 text-[13px] font-medium whitespace-nowrap transition-all duration-200 ${active ? 'bg-white text-ink shadow-[0_1px_3px_rgba(11,18,32,.12)]' : 'text-muted hover:text-ink'}`}>
            {o.label}
            {o.locked && (
              <>
                <Lock size={12} strokeWidth={2} aria-hidden="true" />
                <span className="sr-only">(needs {planLabel(requiredPlan)})</span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}

function Option({ selected, onSelect, playKey, url, title, meta, name }) {
  const { playing } = usePlayer(playKey);
  return (
    <label className={`flex cursor-pointer items-center gap-3 rounded-[14px] border p-3 transition-colors duration-200 ${selected ? 'border-orange bg-orange-tint/50 ring-1 ring-orange' : 'border-line bg-white hover:border-[#d9d0c5]'}`}>
      <input type="radio" name={name} checked={selected} onChange={onSelect} className="sr-only" />
      <PlayButton playing={playing} onClick={(e) => { e.preventDefault(); togglePlay(playKey, url); }} label={title} size={34} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-semibold text-ink">{title}</span>
        <span className="block truncate text-[12px] text-muted">{meta}</span>
      </span>
      <span aria-hidden="true" className={`size-4 shrink-0 rounded-full border-2 ${selected ? 'border-orange bg-[radial-gradient(circle,var(--color-orange)_45%,transparent_50%)]' : 'border-[#cfc6bb]'}`} />
    </label>
  );
}

export default function MusicPicker({ value, onChange, onLocked }) {
  const [lib, setLib] = useState(null);
  const labelId = useId();
  const groupName = useId();
  useEffect(() => {
    getMusic().then(setLib).catch(() => setLib(null));
    return () => stopPlayer();
  }, []);
  const locked = lib ? !lib.canUpload : false;
  const source = value?.source || 'none';

  const pickSource = (s) => {
    if (s === 'track' && locked) return onLocked(lib?.requiredPlan || 'pro');
    if (s === 'none') onChange(NO_MUSIC);
    if (s === 'generated') onChange({ source: 'generated', mood: value?.mood || 'calm' });
    if (s === 'track') onChange({ source: 'track', trackId: value?.trackId && lib?.tracks.some((t) => t.id === value.trackId) ? value.trackId : lib?.tracks[0]?.id || null });
  };

  return (
    <Card className="p-5 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Music2 size={16} strokeWidth={1.75} className="text-muted" aria-hidden="true" />
          <h3 id={labelId} className="text-[15px] font-semibold text-ink">Background music</h3>
        </div>
        <Link to="/music" className="text-[13px] font-medium text-blue hover:underline">Manage My Music</Link>
      </div>
      <div className="mt-4 max-w-[520px]">
        <SourceTabs value={source} onChange={pickSource} locked={locked} labelId={labelId} requiredPlan={lib?.requiredPlan || 'pro'} />
      </div>

      {source === 'none' && <p className="mt-3 text-[13px] text-muted">Only your voice and sound effects.</p>}

      {source === 'generated' && (
        <div className="mt-4 animate-fade-in">
          <div role="radiogroup" aria-label="Generated music mood" className="grid gap-2 sm:grid-cols-2">
            {(lib?.generated || [{ id: 'calm', label: 'Calm', bpm: 92, hint: '' }, { id: 'upbeat', label: 'Upbeat', bpm: 118, hint: '' }]).map((g) => (
              <Option key={g.id} name={groupName} selected={value.mood === g.id} onSelect={() => onChange({ source: 'generated', mood: g.id })}
                playKey={`g:${g.id}`} url={generatedAudioUrl(g.id)} title={g.label} meta={`${g.bpm} BPM${g.hint ? ` · ${g.hint}` : ''}`} />
            ))}
          </div>
          <p className="mt-3 text-[13px] text-muted">Made for your edit and safe to post anywhere. The editor sets the volume and puts beats on the cuts.</p>
        </div>
      )}

      {source === 'track' && lib && (
        <div className="mt-4 animate-fade-in">
          {lib.tracks.length ? (
            <div role="radiogroup" aria-label="Your tracks" className="grid max-h-[300px] gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
              {lib.tracks.map((t) => (
                <Option key={t.id} name={groupName} selected={value.trackId === t.id} onSelect={() => onChange({ source: 'track', trackId: t.id })}
                  playKey={`t:${t.id}`} url={trackAudioUrl(t.id)} title={t.name} meta={`${fmtTime(t.duration)}${t.bpm ? ` · ${Math.round(t.bpm)} BPM` : ''}`} />
              ))}
            </div>
          ) : (
            <p className="rounded-[14px] border border-dashed border-line bg-canvas px-4 py-5 text-center text-[14px] text-muted">
              No tracks yet. <Link to="/music" className="font-medium text-blue hover:underline">Add one in My Music</Link>.
            </p>
          )}
          <CopyrightNote className="mt-3" />
        </div>
      )}
    </Card>
  );
}
