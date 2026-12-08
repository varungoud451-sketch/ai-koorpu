import { Link } from '../lib/router.jsx';
import { useEffect, useState } from 'react';
import { Download, Upload, Plus, Loader2, MessageCircle, Mail, CheckCircle2, CircleDashed, CircleSlash, CircleHelp, ClipboardCheck, Music2, Wand2 } from 'lucide-react';
import { Button, Card, Label, ProgressBar, SuccessCheck } from './ui.jsx';
import { creditsUrl, downloadUrl, referenceUrl, resultUrl } from '../lib/api.js';
import ExportDialog from './ExportDialog.jsx';
import { AgentBadge, TeamResult } from './AgentTeam.jsx';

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

const REQUEST_STATUS = {
  done: { label: 'Done', Icon: CheckCircle2, cls: 'text-success', chip: 'bg-[#e8f6ef] text-success' },
  partly: { label: 'Partly done', Icon: CircleDashed, cls: 'text-orange-ink', chip: 'bg-orange-tint text-orange-ink' },
  not_possible: { label: 'Not possible', Icon: CircleSlash, cls: 'text-danger', chip: 'bg-danger-tint text-danger' },
  unchecked: { label: 'Not checked', Icon: CircleHelp, cls: 'text-faint', chip: 'bg-canvas text-muted' },
};

/** Quality report → "Your requests": each request from the notes, checked against the edit by the Critic. All text is plain (React escapes it). */
export function QualityReport({ brief, team = false }) {
  const [showNote, setShowNote] = useState(false);
  if (!brief?.text) return null;
  const items = brief.review || (brief.checklist || []).map((c) => ({ ...c, status: null }));
  return (
    <section className="mt-8 rounded-[16px] border border-line px-5 py-5 sm:px-6" aria-labelledby="quality-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="quality-title" className="flex items-center gap-2 text-[15px] font-semibold text-ink">
          <ClipboardCheck size={17} strokeWidth={1.75} className="text-blue" aria-hidden="true" /> {team ? 'Your notes, checked' : 'Quality report'}
          {team && <AgentBadge agent="critic" name="by Critic" size="sm" />}
        </h3>
        <button type="button" onClick={() => setShowNote((v) => !v)} aria-expanded={showNote} className="text-[13px] font-medium text-blue underline-offset-4 hover:underline">
          {showNote ? 'Hide your notes' : 'Show your notes'}
        </button>
      </div>
      {showNote && <p className="mt-3 rounded-[12px] bg-canvas px-4 py-3 text-[14px] leading-relaxed whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">{brief.text}</p>}
      <h4 className="mt-4 text-[12px] font-semibold tracking-[0.06em] text-muted uppercase">Your requests</h4>
      {brief.reviewing && (
        <p className="mt-2 flex items-center gap-2 text-[13px] text-muted" aria-live="polite">
          <Loader2 size={14} strokeWidth={1.75} className="animate-spin" aria-hidden="true" /> Checking each request against your edit…
        </p>
      )}
      {!items.length && !brief.reviewing && <p className="mt-2 text-[13px] text-muted">Your notes were used for this edit, but no separate requests were listed.</p>}
      <ul className="mt-2 divide-y divide-line">
        {items.map((r) => {
          const st = REQUEST_STATUS[r.status];
          return (
            <li key={r.id} className="flex items-start gap-3 py-3">
              {st ? <st.Icon size={18} strokeWidth={1.75} className={`mt-0.5 shrink-0 ${st.cls}`} aria-hidden="true" /> : <span className="mt-0.5 size-[18px] shrink-0 rounded-full border-2 border-line" aria-hidden="true" />}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="text-[14px] font-medium text-ink [overflow-wrap:anywhere]">{r.request}</p>
                  {st && <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.chip}`}>{st.label}</span>}
                </div>
                {(r.reason || r.conflict) && <p className="mt-0.5 text-[13px] leading-snug text-muted [overflow-wrap:anywhere]">{r.reason || r.conflict}</p>}
              </div>
            </li>
          );
        })}
      </ul>
      {brief.review && <p className="mt-1 text-[12px] text-faint">Checked on the first version. Ask for changes to fix anything that isn’t done.</p>}
    </section>
  );
}

const SKILL_STATUS = {
  match: { label: 'Matches', Icon: CheckCircle2, cls: 'text-success', chip: 'bg-[#e8f6ef] text-success' },
  partly: { label: 'Partly', Icon: CircleDashed, cls: 'text-orange-ink', chip: 'bg-orange-tint text-orange-ink' },
  miss: { label: 'Missed', Icon: CircleSlash, cls: 'text-muted', chip: 'bg-canvas text-muted' },
};

/** Quality report → "Your Style Skill": which skill was used and the Critic's score against it. */
export function SkillReport({ skill }) {
  if (!skill) return null;
  const review = skill.review;
  return (
    <section className="mt-8 rounded-[16px] border border-line px-5 py-5 sm:px-6" aria-labelledby="skill-report-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="skill-report-title" className="flex items-center gap-2 text-[15px] font-semibold text-ink">
          <ClipboardCheck size={17} strokeWidth={1.75} className="text-blue" aria-hidden="true" /> Quality report · Style Skill
        </h3>
        {review?.score != null && (
          <span className="rounded-full bg-blue-tint px-3 py-1 text-[13px] font-semibold text-blue">Matches your skill: {review.score}/100</span>
        )}
      </div>
      <p className="mt-2 flex items-center gap-2 text-[14px] text-ink">
        <Wand2 size={15} strokeWidth={1.75} className="text-orange-ink" aria-hidden="true" />
        Made with your skill <b className="font-semibold">{skill.name}</b> <span className="text-muted">(version {skill.version})</span>
      </p>
      {skill.reviewing && (
        <p className="mt-3 flex items-center gap-2 text-[13px] text-muted" aria-live="polite">
          <Loader2 size={14} strokeWidth={1.75} className="animate-spin" aria-hidden="true" /> Scoring the edit against your skill…
        </p>
      )}
      {review && !review.items.length && !skill.reviewing && <p className="mt-3 text-[13px] text-muted">The score could not be worked out this time.</p>}
      {review?.items.length > 0 && (
        <ul className="mt-2 divide-y divide-line">
          {review.items.map((r) => {
            const st = SKILL_STATUS[r.status];
            return (
              <li key={r.aspect} className="flex items-start gap-3 py-3">
                <st.Icon size={18} strokeWidth={1.75} className={`mt-0.5 shrink-0 ${st.cls}`} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <p className="text-[14px] font-medium text-ink">{r.aspect}</p>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.chip}`}>{st.label}</span>
                  </div>
                  {r.reason && <p className="mt-0.5 text-[13px] leading-snug text-muted [overflow-wrap:anywhere]">{r.reason}</p>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {review && <p className="mt-1 text-[12px] text-faint">Checked on the first version.</p>}
    </section>
  );
}

/** Left side of the result when a Style Skill replaced the reference video. */
function SkillPanel({ skill }) {
  return (
    <figure className="min-w-0">
      <figcaption className="mb-3"><Label tone="blue">Style Skill</Label></figcaption>
      <div className="flex aspect-[4/5] max-h-[46vh] min-h-[240px] w-full flex-col items-center justify-center gap-3 rounded-[16px] bg-blue-tint/70 px-4 text-center ring-1 ring-blue/25 ring-offset-2 ring-offset-white">
        <span className="flex size-12 items-center justify-center rounded-[14px] bg-white text-blue shadow-[0_1px_3px_rgba(11,18,32,.08)]"><Wand2 size={22} strokeWidth={1.75} aria-hidden="true" /></span>
        <p className="text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">{skill.name}</p>
        <p className="text-[13px] text-muted">Your own style, version {skill.version}</p>
      </div>
    </figure>
  );
}

export default function Result({ job, trace = [], revising, onRestart, onOpenChat, demo = false }) {
  const latest = job.version;
  const [selected, setSelected] = useState(latest);
  const [exporting, setExporting] = useState(false);
  useEffect(() => setSelected(latest), [latest]); // jump to a new version when it arrives

  return (
    <Card className="animate-fade-up p-6 sm:p-10">
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div className="flex items-start gap-4">
          <SuccessCheck tone="orange" size={40} />
          <div>
            <h2 className="font-display text-[28px] leading-tight font-bold tracking-[-0.03em] text-ink sm:text-[32px]">Your edit is ready</h2>
            <p className="mt-1.5 text-[15px] text-muted">{job.skill ? 'Made in your own style. Watch it, export it, or ask for changes.' : 'Compare it with the reference, download it, or ask for changes.'}</p>
            <NotifyStatus notifications={job.notifications} />
            {job.music && (
              <p className="mt-3 flex items-start gap-2 text-[13px] text-muted">
                <Music2 size={15} strokeWidth={1.75} className="mt-0.5 shrink-0 text-orange-ink" aria-hidden="true" />
                <span>
                  Background music: <b className="font-semibold text-ink">{job.music.name}</b>
                  {job.music.source === 'track' && ' · apps may mute copyrighted songs, so use music you have the rights to.'}
                </span>
              </p>
            )}
            {job.watermark && (
              <p className="mt-3 inline-flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[12px] bg-canvas px-3 py-2 text-[13px] text-muted">
                This free edit has a small “AI Koorpu” watermark.
                <Link to="/pricing" className="font-semibold text-orange-ink hover:underline">Make your next edits without it from ₹25</Link>
              </p>
            )}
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
        {job.skill ? <SkillPanel skill={job.skill} /> : <Player tone="blue" label="Reference" src={referenceUrl(job.id)} />}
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
        <button
          type="button"
          onClick={() => setExporting(true)}
          disabled={revising}
          className="btn-primary inline-flex h-14 items-center justify-center gap-2.5 rounded-[14px] px-8 text-[16px] font-medium whitespace-nowrap"
        >
          <Upload size={19} strokeWidth={1.75} aria-hidden="true" /> Export
        </button>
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

      <p className="mt-3 text-[13px] text-muted">
        Export picks the resolution, frame rate and quality of v{latest}, or caption files. Or{' '}
        <a href={downloadUrl(job.id, selected)} download className="inline-flex items-center gap-1 font-medium text-blue underline-offset-4 hover:underline">
          <Download size={13} strokeWidth={2} aria-hidden="true" /> download v{selected} as made
        </a>
        .
      </p>
      {exporting && <ExportDialog job={job} demo={demo} onClose={() => setExporting(false)} />}

      <TeamResult job={job} trace={trace} />
      <QualityReport brief={job.brief} team={Boolean(job.team)} />
      <SkillReport skill={job.skill} />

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
