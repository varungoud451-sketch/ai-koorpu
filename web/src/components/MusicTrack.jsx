// Shared pieces for music: one audio player for the whole page (starting a track stops the other), a waveform you can
// click or arrow through to seek, and a round play button. Used by My Music and the Studio's music picker.
import { useSyncExternalStore } from 'react';
import { Pause, Play } from 'lucide-react';

// ---------- one shared player ----------
const player = { audio: null, key: null, progress: 0, playing: false, listeners: new Set(), snap: { key: null, progress: 0, playing: false } };
const emit = () => {
  player.snap = { key: player.key, progress: player.progress, playing: player.playing };
  player.listeners.forEach((l) => l());
};
function audioEl() {
  if (!player.audio) {
    const a = new Audio();
    a.preload = 'none';
    a.addEventListener('timeupdate', () => {
      player.progress = a.duration ? a.currentTime / a.duration : 0;
      emit();
    });
    a.addEventListener('play', () => ((player.playing = true), emit()));
    a.addEventListener('pause', () => ((player.playing = false), emit()));
    a.addEventListener('ended', () => ((player.playing = false), (player.progress = 0), emit()));
    player.audio = a;
  }
  return player.audio;
}
function load(key, url) {
  const a = audioEl();
  if (player.key !== key) {
    a.src = url;
    player.key = key;
    player.progress = 0;
  }
  return a;
}
export function togglePlay(key, url) {
  const a = load(key, url);
  if (a.paused) a.play().catch(() => {});
  else a.pause();
  emit();
}
export function seekTo(key, url, fraction) {
  const a = load(key, url);
  const go = () => {
    if (a.duration) a.currentTime = Math.max(0, Math.min(0.999, fraction)) * a.duration;
  };
  if (a.readyState >= 1) go();
  else a.addEventListener('loadedmetadata', go, { once: true });
  if (a.paused) a.play().catch(() => {});
  player.progress = fraction;
  emit();
}
export function stopPlayer() {
  player.audio?.pause();
}
const subscribe = (l) => {
  player.listeners.add(l);
  return () => player.listeners.delete(l);
};
/** { playing, progress } for one track key. */
export function usePlayer(key) {
  const s = useSyncExternalStore(subscribe, () => player.snap);
  const mine = s.key === key;
  return { playing: mine && s.playing, progress: mine ? s.progress : 0 };
}

export const fmtTime = (sec) => {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// ---------- UI ----------
export function PlayButton({ playing, onClick, label, size = 40 }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${playing ? 'Pause' : 'Play'} ${label}`}
      aria-pressed={playing}
      style={{ width: size, height: size }}
      className={`flex shrink-0 items-center justify-center rounded-full transition-colors duration-200 ${playing ? 'bg-orange text-white' : 'bg-orange-tint text-orange-ink hover:bg-orange hover:text-white'}`}
    >
      {playing ? <Pause size={size * 0.4} strokeWidth={2} aria-hidden="true" /> : <Play size={size * 0.4} strokeWidth={2} className="translate-x-[1px]" aria-hidden="true" />}
    </button>
  );
}

/** Waveform bars; the played part is orange. Click or use arrow keys to seek. */
export function Waveform({ peaks = [], progress = 0, onSeek, label, duration, height = 40, className = '' }) {
  const bars = peaks.length ? peaks : new Array(60).fill(0.15);
  const w = bars.length * 3;
  const step = (d) => onSeek?.(Math.max(0, Math.min(1, progress + d)));
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={`Seek in ${label}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
      aria-valuetext={duration ? `${fmtTime(progress * duration)} of ${fmtTime(duration)}` : `${Math.round(progress * 100)}%`}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') step(0.05);
        if (e.key === 'ArrowLeft') step(-0.05);
      }}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        onSeek?.((e.clientX - r.left) / r.width);
      }}
      className={`cursor-pointer rounded-[6px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue ${className}`}
    >
      <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" width="100%" height={height} aria-hidden="true">
        {bars.map((p, i) => {
          const h = Math.max(2, p * (height - 4));
          return <rect key={i} x={i * 3} y={(height - h) / 2} width={2} height={h} rx={1} className={i / bars.length < progress ? 'fill-orange' : 'fill-[#ddd5cb]'} />;
        })}
      </svg>
    </div>
  );
}
