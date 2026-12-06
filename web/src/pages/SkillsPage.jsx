// Style Skills (Creator): learn the user's own editing style from 1–3 example videos or past edits, plus a brand kit and
// notes. Cards offer Use, Improve, Rename and Delete. The server checks the plan (402) and the limit of 2 again.
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Check, Film, Loader2, Lock, Pencil, Plus, Trash2, Upload, Wand2, X } from 'lucide-react';
import { Card, ProgressBar } from '../components/ui.jsx';
import UpgradeModal from '../components/UpgradeModal.jsx';
import { navigate } from '../lib/router.jsx';
import { deleteSkill, getSkills, listJobs, renameSkill, sendSkill } from '../lib/api.js';
import { planLabel } from '../../../src/config/plans.js';

const VIDEO_ACCEPT = '.mp4,.mov,.m4v,.mkv,.webm,video/*';
const dateText = (ts) => new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

function StatusChip({ skill }) {
  if (skill.status === 'training') {
    return <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-tint px-2.5 py-1 text-[12px] font-semibold text-blue"><Loader2 size={12} className="animate-spin" aria-hidden="true" /> Learning your style…</span>;
  }
  if (skill.status === 'error') return <span className="rounded-full bg-danger-tint px-2.5 py-1 text-[12px] font-semibold text-danger">Couldn’t learn it</span>;
  return <span className="rounded-full bg-[#e8f6ef] px-2.5 py-1 text-[12px] font-semibold text-success">Ready · v{skill.version}</span>;
}

function BrandLine({ brand }) {
  const bits = [];
  if (brand.font) bits.push(brand.font);
  if (brand.captionCase) bits.push(brand.captionCase === 'upper' ? 'ALL CAPS' : 'Sentence case');
  if (brand.handle) bits.push(brand.handle);
  if (!brand.primary && !brand.accent && !bits.length) return null;
  return (
    <p className="mt-3 flex flex-wrap items-center gap-2 text-[12px] text-muted">
      <span className="font-medium text-ink">Brand kit</span>
      {[brand.primary, brand.accent].filter(Boolean).map((c) => (
        <span key={c} className="inline-flex items-center gap-1"><span className="size-3.5 rounded-full ring-1 ring-black/10" style={{ background: c }} aria-hidden="true" />{c}</span>
      ))}
      {bits.map((b) => <span key={b}>· {b}</span>)}
    </p>
  );
}

function SkillCard({ skill, onImprove, onChanged, onError }) {
  const [mode, setMode] = useState(null); // 'rename' | 'delete'
  const [name, setName] = useState(skill.name);
  const [busy, setBusy] = useState(false);
  const inputId = useId();
  const ready = skill.status === 'ready';
  const act = async (fn) => {
    setBusy(true);
    try {
      await fn();
      setMode(null);
      onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card as="article" className="flex flex-col p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-[12px] bg-orange-tint text-orange-ink"><Wand2 size={20} strokeWidth={1.75} aria-hidden="true" /></span>
        <StatusChip skill={skill} />
      </div>
      {mode === 'rename' ? (
        <form onSubmit={(e) => { e.preventDefault(); act(() => renameSkill(skill.id, name)); }} className="mt-4 flex items-center gap-1.5">
          <label htmlFor={inputId} className="sr-only">Skill name</label>
          <input id={inputId} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus
            className="h-10 w-full min-w-0 rounded-[10px] border border-line px-3 text-[15px] text-ink focus:border-blue focus:outline-none" />
          <button type="submit" disabled={busy || !name.trim()} aria-label="Save name" className="flex size-10 shrink-0 items-center justify-center rounded-full text-success hover:bg-canvas"><Check size={18} strokeWidth={2} aria-hidden="true" /></button>
          <button type="button" onClick={() => { setMode(null); setName(skill.name); }} aria-label="Cancel" className="flex size-10 shrink-0 items-center justify-center rounded-full text-muted hover:bg-canvas"><X size={18} strokeWidth={1.75} aria-hidden="true" /></button>
        </form>
      ) : (
        <h3 className="mt-4 text-[18px] font-semibold tracking-[-0.01em] text-ink [overflow-wrap:anywhere]">{skill.name}</h3>
      )}
      <p className="mt-1 text-[12px] text-muted">Learned from {skill.examples} example{skill.examples === 1 ? '' : 's'}{skill.trainedAt ? ` · updated ${dateText(skill.trainedAt)}` : ''}</p>
      {skill.status === 'error' && <p className="mt-3 text-[13px] text-danger">{skill.error}</p>}
      {skill.lastError && ready && <p className="mt-3 text-[13px] text-orange-ink">The last improvement didn’t work, so the earlier version is kept. {skill.lastError}</p>}
      {skill.summary.length > 0 && (
        <ul className="mt-4 space-y-1.5">
          {skill.summary.map((s) => (
            <li key={s} className="flex items-start gap-2 text-[14px] leading-snug text-ink"><Check size={15} strokeWidth={2} className="mt-0.5 shrink-0 text-success" aria-hidden="true" />{s}</li>
          ))}
        </ul>
      )}
      <BrandLine brand={skill.brand} />
      <div className="mt-auto pt-5">
        {mode === 'delete' ? (
          <div className="flex flex-wrap items-center gap-2 rounded-[12px] bg-danger-tint px-3 py-2.5">
            <span className="mr-auto text-[13px] text-ink">Delete this skill? Edits already made keep their style.</span>
            <button type="button" onClick={() => act(() => deleteSkill(skill.id))} disabled={busy} className="inline-flex h-9 items-center rounded-[10px] bg-danger px-3 text-[13px] font-medium text-white">Delete</button>
            <button type="button" onClick={() => setMode(null)} className="inline-flex h-9 items-center rounded-[10px] px-3 text-[13px] font-medium text-muted hover:bg-white">Keep</button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={!ready} onClick={() => navigate(`/studio?skill=${skill.id}`)} className="btn-primary inline-flex h-10 items-center rounded-[11px] px-4 text-[14px] font-medium disabled:opacity-50">Use</button>
            <button type="button" disabled={skill.status === 'training'} onClick={() => onImprove(skill)} className="btn-secondary inline-flex h-10 items-center rounded-[11px] px-4 text-[14px] font-medium disabled:opacity-50">Improve</button>
            <span className="ml-auto flex items-center">
              <button type="button" onClick={() => setMode('rename')} aria-label={`Rename ${skill.name}`} className="flex size-10 items-center justify-center rounded-full text-muted hover:bg-canvas hover:text-ink"><Pencil size={16} strokeWidth={1.75} aria-hidden="true" /></button>
              <button type="button" disabled={skill.status === 'training'} onClick={() => setMode('delete')} aria-label={`Delete ${skill.name}`} className="flex size-10 items-center justify-center rounded-full text-muted hover:bg-danger-tint hover:text-danger disabled:opacity-40"><Trash2 size={16} strokeWidth={1.75} aria-hidden="true" /></button>
            </span>
          </div>
        )}
      </div>
    </Card>
  );
}

function ColorField({ label, value, onChange }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-[13px] font-medium text-ink">{label}</label>
      <div className="mt-1.5 flex h-11 items-center gap-2 rounded-[12px] border border-line bg-white px-2">
        <input id={id} type="color" value={value || '#ff6a2b'} onChange={(e) => onChange(e.target.value)} className="size-8 cursor-pointer rounded-[8px] border-0 bg-transparent p-0" />
        <span className="flex-1 font-mono text-[13px] text-ink">{value ? value.toUpperCase() : 'From my examples'}</span>
        {value && <button type="button" onClick={() => onChange('')} aria-label={`Clear ${label}`} className="flex size-8 items-center justify-center rounded-full text-muted hover:bg-canvas"><X size={15} aria-hidden="true" /></button>}
      </div>
    </div>
  );
}

/** Train a new skill, or improve one (skill set). */
function SkillForm({ state, skill, onDone, onCancel, onLocked }) {
  const improving = Boolean(skill);
  const [name, setName] = useState(skill?.name || '');
  const [videos, setVideos] = useState([]);
  const [jobs, setJobs] = useState(null);
  const [picked, setPicked] = useState([]);
  const [brand, setBrand] = useState({ primary: '', accent: '', font: '', captionCase: '', handle: '', ...(skill?.brand || {}) });
  const [notes, setNotes] = useState(skill?.notes || '');
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);
  const fileRef = useRef(null);
  const abortRef = useRef(null);
  const ids = { name: useId(), font: useId(), caps: useId(), handle: useId(), notes: useId() };
  useEffect(() => {
    listJobs().then((r) => setJobs(r.jobs.filter((j) => j.status === 'done'))).catch(() => setJobs([]));
  }, []);
  const total = videos.length + picked.length;
  const room = state.maxExamples - total;

  const addFiles = (list) => {
    setError(null);
    const add = [...list].filter((f) => /\.(mp4|mov|m4v|mkv|webm)$/i.test(f.name));
    if (add.length < list.length) setError('Only video files (mp4, mov, m4v, mkv, webm) can be examples.');
    if (add.some((f) => f.size > state.maxExampleBytes)) return setError('Each example video can be at most 200 MB.');
    setVideos((v) => [...v, ...add].slice(0, state.maxExamples - picked.length));
  };
  const submit = async (e) => {
    e.preventDefault();
    if (!improving && total < 1) return setError('Add at least one example: upload a video or pick one of your edits.');
    setError(null);
    setProgress(0);
    const b = Object.fromEntries(Object.entries(brand).filter(([, v]) => v));
    const job = sendSkill(skill?.id, { name: name.trim() || 'My style', brand: b, notes, jobs: picked, videos }, setProgress);
    abortRef.current = job.abort;
    try {
      const res = await job.promise;
      onDone(res);
    } catch (err) {
      setProgress(null);
      if (err.cancelled) return;
      if (err.status === 402) onLocked();
      setError(err.message);
    }
  };
  const sending = progress !== null;

  return (
    <Card as="form" onSubmit={submit} className="p-5 sm:p-8">
      <h2 className="text-[19px] font-semibold text-ink">{improving ? `Improve “${skill.name}”` : 'Train a new Style Skill'}</h2>
      <p className="mt-1 text-[14px] text-muted">{improving ? 'Add more examples or change the brand kit and notes. The skill keeps what it already knows.' : 'Give 1 to 3 videos edited the way you like. Your own past edits work too.'}</p>

      {!improving && (
        <>
          <label htmlFor={ids.name} className="mt-6 block text-[13px] font-medium text-ink">Skill name</label>
          <input id={ids.name} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="For example: Clinic reels" disabled={sending}
            className="mt-1.5 h-11 w-full rounded-[12px] border border-line bg-white px-3.5 text-[14px] text-ink focus:border-blue focus:outline-none" />
        </>
      )}

      <div className="mt-6 flex items-baseline justify-between gap-3">
        <h3 className="text-[15px] font-semibold text-ink">Examples</h3>
        <span className="text-[12px] text-muted">{total} of {state.maxExamples}</span>
      </div>
      <div className="mt-3 grid gap-4 lg:grid-cols-2">
        <div>
          <button type="button" onClick={() => fileRef.current?.click()} disabled={room <= 0 || sending}
            onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (room > 0) addFiles(e.dataTransfer.files || []); }}
            className="flex w-full flex-col items-center rounded-[16px] border-2 border-dashed border-line bg-canvas px-4 py-6 text-center transition-colors hover:border-orange/60 disabled:opacity-50">
            <Upload size={20} strokeWidth={1.75} className="text-orange-ink" aria-hidden="true" />
            <span className="mt-2 text-[14px] font-semibold text-ink">Upload example videos</span>
            <span className="mt-0.5 text-[12px] text-muted">mp4, mov, mkv or webm · up to 200 MB each</span>
          </button>
          <input ref={fileRef} type="file" multiple accept={VIDEO_ACCEPT} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { addFiles(e.target.files || []); e.target.value = ''; }} />
          {videos.length > 0 && (
            <ul className="mt-2 space-y-1.5">
              {videos.map((v, i) => (
                <li key={`${v.name}${i}`} className="flex items-center gap-2 rounded-[10px] bg-canvas px-3 py-2 text-[13px] text-ink">
                  <Film size={14} className="shrink-0 text-muted" aria-hidden="true" /><span className="min-w-0 flex-1 truncate">{v.name}</span>
                  <button type="button" onClick={() => setVideos((x) => x.filter((_, k) => k !== i))} disabled={sending} aria-label={`Remove ${v.name}`} className="flex size-7 items-center justify-center rounded-full text-muted hover:bg-white"><X size={14} aria-hidden="true" /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <fieldset className="min-w-0">
          <legend className="text-[13px] font-medium text-ink">Or pick your finished edits</legend>
          {jobs === null && <p className="mt-2 text-[13px] text-muted">Loading…</p>}
          {jobs?.length === 0 && <p className="mt-2 rounded-[12px] bg-canvas px-3 py-3 text-[13px] text-muted">No finished edits yet.</p>}
          <ul className="mt-2 max-h-[180px] space-y-1.5 overflow-y-auto pr-1">
            {jobs?.map((j) => {
              const on = picked.includes(j.id);
              return (
                <li key={j.id}>
                  <label className={`flex cursor-pointer items-center gap-2.5 rounded-[10px] border px-3 py-2 text-[13px] ${on ? 'border-orange bg-orange-tint/50' : 'border-line bg-white'}`}>
                    <input type="checkbox" checked={on} disabled={sending || (!on && room <= 0)} onChange={() => setPicked((p) => (on ? p.filter((x) => x !== j.id) : [...p, j.id]))} className="size-4 accent-[var(--color-orange)]" />
                    <span className="min-w-0 flex-1 truncate text-ink">{j.skill ? `Made with “${j.skill.name}”` : `Styled like ${j.reference?.name || 'a reference'}`}</span>
                    <span className="shrink-0 text-muted">{dateText(j.createdAt)}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </fieldset>
      </div>
      <p className="mt-3 text-[12px] text-muted">Example videos are deleted as soon as your style is learned. Only the style rules are kept.</p>

      <h3 className="mt-7 text-[15px] font-semibold text-ink">Brand kit <span className="font-normal text-muted">(optional, always wins)</span></h3>
      <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <ColorField label="Main colour" value={brand.primary} onChange={(v) => setBrand({ ...brand, primary: v })} />
        <ColorField label="Second colour" value={brand.accent} onChange={(v) => setBrand({ ...brand, accent: v })} />
        <div>
          <label htmlFor={ids.font} className="block text-[13px] font-medium text-ink">Caption font</label>
          <select id={ids.font} value={brand.font} onChange={(e) => setBrand({ ...brand, font: e.target.value })} className="mt-1.5 h-11 w-full rounded-[12px] border border-line bg-white px-3 text-[14px] text-ink">
            <option value="">From my examples</option>
            {state.fonts.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={ids.caps} className="block text-[13px] font-medium text-ink">Caption letters</label>
          <select id={ids.caps} value={brand.captionCase} onChange={(e) => setBrand({ ...brand, captionCase: e.target.value })} className="mt-1.5 h-11 w-full rounded-[12px] border border-line bg-white px-3 text-[14px] text-ink">
            <option value="">From my examples</option>
            <option value="upper">ALL CAPS</option>
            <option value="normal">Sentence case</option>
          </select>
        </div>
      </div>
      <label htmlFor={ids.handle} className="mt-4 block text-[13px] font-medium text-ink">Handle or brand name to show at the end</label>
      <input id={ids.handle} value={brand.handle} onChange={(e) => setBrand({ ...brand, handle: e.target.value })} maxLength={40} placeholder="@yourname"
        className="mt-1.5 h-11 w-full max-w-[360px] rounded-[12px] border border-line bg-white px-3.5 text-[14px] text-ink focus:border-blue focus:outline-none" />

      <label htmlFor={ids.notes} className="mt-6 block text-[15px] font-semibold text-ink">Notes about your style <span className="font-normal text-muted">(optional)</span></label>
      <textarea id={ids.notes} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} rows={3} placeholder="For example: fast cuts, no zooms on my face, captions in Telugu script"
        className="mt-1.5 w-full rounded-[12px] border border-line bg-white px-3.5 py-3 text-[14px] text-ink focus:border-blue focus:outline-none" />
      <p className="mt-1 text-right text-[12px] text-faint">{[...notes].length}/500</p>

      {sending && (
        <div className="mt-4" aria-live="polite">
          <p className="mb-2 text-[13px] text-muted">{progress >= 99 ? 'Starting to learn your style…' : `Uploading… ${progress}%`}</p>
          <ProgressBar value={progress} label="Upload progress" />
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-[13px] text-danger">{error}</p>}
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" onClick={() => (sending ? abortRef.current?.() : onCancel())} className="btn-secondary inline-flex h-11 items-center justify-center rounded-[12px] px-5 text-[14px] font-medium">Cancel</button>
        <button type="submit" disabled={sending || (!improving && total < 1)} className="btn-primary inline-flex h-11 items-center justify-center gap-2 rounded-[12px] px-5 text-[14px] font-medium disabled:opacity-50">
          {sending ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Wand2 size={16} strokeWidth={1.75} aria-hidden="true" />} {improving ? 'Improve skill' : 'Learn my style'}
        </button>
      </div>
    </Card>
  );
}

export default function SkillsPage({ me }) {
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [form, setForm] = useState(null); // null | 'new' | skill (improve)
  const [upgrade, setUpgrade] = useState(false);
  const load = useCallback(() => getSkills().then(setState).catch((e) => setError(e.message)), []);
  useEffect(() => {
    load();
  }, [load]);
  // While a skill is learning, check every few seconds.
  const training = state?.skills.some((s) => s.status === 'training');
  useEffect(() => {
    if (!training) return undefined;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [training, load]);
  const closeUpgrade = useCallback(() => setUpgrade(false), []);
  const full = state && state.skills.length >= state.max;

  return (
    <main className="min-h-[calc(100vh-4rem)] bg-canvas py-14 sm:py-20">
      <div className="mx-auto max-w-[1000px] px-5 sm:px-8">
        <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[13px] font-semibold tracking-[0.08em] text-blue uppercase">Style Skills</p>
            <h1 className="mt-3 font-display text-[32px] leading-[1.1] font-bold tracking-[-0.035em] text-ink sm:text-[40px]">Edit in your own style</h1>
            <p className="mt-3 max-w-[580px] text-[15px] leading-relaxed text-muted">Teach AI Koorpu how you edit, once. Then pick “My Style Skill” in the Studio instead of uploading a reference every time.</p>
          </div>
          {state?.canUse && <span className="rounded-full bg-white px-3.5 py-1.5 text-[13px] font-medium text-ink shadow-[0_1px_3px_rgba(11,18,32,.08)]">{state.skills.length} of {state.max} skills</span>}
        </div>
        {error && <p role="alert" className="mb-4 text-[14px] text-danger">{error}</p>}
        {!state && !error && <p className="flex items-center gap-2 text-[14px] text-muted"><Loader2 size={16} className="animate-spin" aria-hidden="true" /> Loading…</p>}

        {state && !state.canUse && (
          <Card className="flex flex-col items-start gap-5 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
            <div className="flex items-start gap-4">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-[14px] bg-blue-tint text-blue"><Lock size={20} strokeWidth={1.75} aria-hidden="true" /></span>
              <div>
                <h2 className="text-[18px] font-semibold text-ink">Style Skills are part of {planLabel(state.requiredPlan || 'creator')}</h2>
                <p className="mt-1 max-w-[520px] text-[14px] text-muted">Keep up to 2 skills learned from your own videos and brand kit, and get each edit scored against your style.</p>
              </div>
            </div>
            <button type="button" onClick={() => setUpgrade(true)} className="btn-primary inline-flex h-11 shrink-0 items-center rounded-[12px] px-5 text-[14px] font-medium">See {planLabel(state.requiredPlan || 'creator')}</button>
          </Card>
        )}

        {state?.canUse && (
          <div className="grid gap-6">
            {form ? (
              <SkillForm key={form === 'new' ? 'new' : form.id} state={state} skill={form === 'new' ? null : form} onCancel={() => setForm(null)} onLocked={() => setUpgrade(true)}
                onDone={(res) => { setForm(null); setState(res); }} />
            ) : (
              !full && (
                <button type="button" onClick={() => setForm('new')} className="flex items-center justify-center gap-2 rounded-[20px] border-2 border-dashed border-line bg-white px-6 py-8 text-[15px] font-semibold text-ink transition-colors hover:border-orange/60">
                  <Plus size={18} strokeWidth={2} className="text-orange-ink" aria-hidden="true" /> Train a new Style Skill
                </button>
              )
            )}
            {full && !form && <p className="text-[13px] text-muted">You have {state.max} of {state.max} skills. Delete one to train another, or use Improve to update one.</p>}
            {state.skills.length > 0 ? (
              <div className="grid gap-6 md:grid-cols-2">
                {state.skills.map((s) => <SkillCard key={s.id} skill={s} onImprove={(sk) => setForm(sk)} onChanged={load} onError={setError} />)}
              </div>
            ) : (
              !form && <p className="text-[14px] text-muted">No skills yet.</p>
            )}
          </div>
        )}
      </div>
      <UpgradeModal open={upgrade} onClose={closeUpgrade} feature="Style Skills" requiredPlan="creator" demo={Boolean(me?.demoMode)} />
    </main>
  );
}
