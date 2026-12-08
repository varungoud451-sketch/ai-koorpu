// "Replay a sample run": plays back a REAL agent-team run recorded earlier (scripts/record-replay.js): the Director's
// plan updating live, the turn budget, the tool-call trace and the finished edit. Clearly labelled as a replay:
// nothing is edited live on this page.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause, SkipForward, History, Loader2 } from 'lucide-react';
import { Card, Label } from '../components/ui.jsx';
import AgentTeam, { AgentOutputs, CriticReport } from '../components/AgentTeam.jsx';
import { Stepper } from '../components/Progress.jsx';
import { Link } from '../lib/router.jsx';

const SPEEDS = [1, 4, 16];
const clock = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export default function ReplayPage() {
  const [run, setRun] = useState(null);
  const [error, setError] = useState('');
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(16);
  const last = useRef(null);

  useEffect(() => {
    fetch('/api/replay')
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'The sample run could not be loaded.');
        setRun(j);
      })
      .catch((e) => setError(e.message));
  }, []);

  const duration = run?.durationMs || 0;
  const finished = run && time >= duration;

  useEffect(() => {
    if (!run || !playing || finished) return undefined;
    last.current = performance.now();
    let raf;
    const tick = (now) => {
      const dt = now - last.current;
      last.current = now;
      setTime((t) => Math.min(duration, t + dt * speed));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [run, playing, speed, duration, finished]);

  const snap = useMemo(() => {
    if (!run) return null;
    let s = run.snapshots[0];
    for (const x of run.snapshots) if (x.t <= time) s = x;
    return finished ? { ...s, ...run.final, stage: 'done', progress: 100 } : s;
  }, [run, time, finished]);
  const trace = useMemo(() => (run ? run.trace.filter((e) => (e.rt ?? 0) <= time) : []), [run, time]);

  if (error) {
    return (
      <main className="min-h-[calc(100vh-4rem)] bg-canvas py-16">
        <div className="mx-auto max-w-[760px] px-5 sm:px-8">
          <Card className="p-8">
            <h1 className="font-display text-[26px] font-bold text-ink">Replay a sample run</h1>
            <p className="mt-2 text-[15px] text-muted">{error}</p>
          </Card>
        </div>
      </main>
    );
  }
  if (!run) {
    return (
      <main className="flex min-h-[calc(100vh-4rem)] items-center justify-center bg-canvas" aria-busy="true">
        <Loader2 size={22} className="animate-spin text-muted" aria-label="Loading the sample run" />
      </main>
    );
  }

  const job = { team: snap.team, quality: snap.quality };
  return (
    <main className="min-h-[calc(100vh-4rem)] bg-canvas pb-16">
      <div className="sticky top-16 z-20 border-b border-[#F3C9A8] bg-[#FFF6EE]/95 backdrop-blur" role="status" data-testid="replay-banner">
        <div className="mx-auto flex max-w-[1080px] flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 sm:px-8">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-orange px-2.5 py-1 text-[12px] font-bold tracking-[0.08em] text-white uppercase">
            <History size={14} strokeWidth={2.25} aria-hidden="true" /> Replay
          </span>
          <p className="min-w-0 flex-1 text-[13px] leading-snug text-ink">
            A real agent-team run recorded on {new Date(run.recordedAt).toLocaleString()}, played back. Nothing is being edited live.
          </p>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => (finished ? (setTime(0), setPlaying(true)) : setPlaying((p) => !p))} className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-ink px-3 text-[13px] font-medium text-white">
              {playing && !finished ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />} {finished ? 'Replay again' : playing ? 'Pause' : 'Play'}
            </button>
            <div className="flex rounded-[10px] border border-line bg-white p-0.5" role="group" aria-label="Playback speed">
              {SPEEDS.map((s) => (
                <button key={s} type="button" aria-pressed={speed === s} onClick={() => setSpeed(s)} className={`h-8 rounded-[8px] px-2.5 text-[12px] font-semibold tabular-nums ${speed === s ? 'bg-ink text-white' : 'text-muted hover:text-ink'}`}>
                  {s}×
                </button>
              ))}
            </div>
            <button type="button" onClick={() => setTime(duration)} disabled={finished} className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-line bg-white px-3 text-[13px] font-medium text-ink disabled:opacity-40">
              <SkipForward size={14} aria-hidden="true" /> Result
            </button>
          </div>
        </div>
        <div className="mx-auto flex max-w-[1080px] items-center gap-3 px-5 pb-3 sm:px-8">
          <span className="font-mono text-[12px] text-muted tabular-nums">{clock(time)}</span>
          <input type="range" min={0} max={duration} step={500} value={time} onChange={(e) => setTime(Number(e.target.value))} aria-label="Replay position" className="h-1.5 flex-1 accent-orange" />
          <span className="font-mono text-[12px] text-muted tabular-nums">{clock(duration)}</span>
        </div>
      </div>

      <div className="mx-auto max-w-[1080px] space-y-6 px-5 pt-8 sm:px-8">
        <Card className="p-6 sm:p-10">
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div className="min-w-0">
              <div className="flex flex-wrap gap-2">
                <Label tone="blue">{run.reference}</Label>
                <Label tone="orange">{run.footage.length} clips</Label>
              </div>
              <h1 className="mt-4 font-display text-[28px] leading-tight font-bold tracking-[-0.03em] text-ink sm:text-[32px]">
                {finished ? 'The edit is ready' : snap.stageLabel || 'Starting'}
              </h1>
              <p className="mt-2 max-w-[560px] text-[14px] leading-relaxed text-muted">
                Notes given to the team: <span className="text-ink">“{run.notes}”</span>
              </p>
            </div>
            <p className="font-display text-[48px] leading-none font-bold tracking-[-0.04em] text-ink tabular-nums">
              {snap.progress ?? 0}<span className="text-[24px] text-faint">%</span>
            </p>
          </div>
          <div className="mt-8">
            <Stepper stage={snap.stage} progress={snap.progress ?? 0} failed={false} />
          </div>
          {finished && (
            <div className="mt-8 grid grid-cols-2 gap-4 sm:gap-8" data-testid="replay-result">
              {[['Reference', '/api/replay/reference.mp4', 'blue'], ['The edit (recorded result)', '/api/replay/output.mp4', 'orange']].map(([label, src, tone]) => (
                <figure key={src} className="min-w-0">
                  <figcaption className="mb-3"><Label tone={tone}>{label}</Label></figcaption>
                  <video src={`${src}#t=0.1`} controls playsInline preload="metadata" className="aspect-[4/5] max-h-[46vh] min-h-[220px] w-full rounded-[16px] bg-ink object-contain" />
                </figure>
              ))}
            </div>
          )}
          {finished && (
            <div className="mt-8 space-y-4">
              <CriticReport quality={run.final.quality} team={run.final.team} />
              <AgentOutputs team={run.final.team} />
            </div>
          )}
        </Card>
        {snap.team && <AgentTeam job={job} trace={trace} defaultTraceOpen />}
        <p className="text-center text-[13px] text-muted">
          Want to try it with your own clips? <Link to="/studio" className="font-medium text-blue underline-offset-4 hover:underline">Open the Studio</Link>
        </p>
      </div>
    </main>
  );
}
