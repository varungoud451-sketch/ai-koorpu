// The agent team behind an edit: the Director's plan (steps, owner, live status), replans, the turn budget, the
// tool-call trace grouped by agent, and the outputs each agent produced.
import { useMemo, useState } from 'react';
import { ChevronDown, Check, X, Loader2, Circle, MinusCircle, RotateCcw, Shuffle, ShieldCheck, Wrench, Users, AlertTriangle } from 'lucide-react';

export const AGENT_STYLE = {
  director: { color: '#0B1220', tint: '#EEF0F4', short: 'DR' },
  style: { color: '#2347FF', tint: '#EAF0FF', short: 'SA' },
  story: { color: '#7A3FE0', tint: '#F2ECFD', short: 'SE' },
  graphics: { color: '#D9480F', tint: '#FFF0E8', short: 'GD' },
  sound: { color: '#0F8A6A', tint: '#E6F6F1', short: 'SD' },
  editor: { color: '#B5179E', tint: '#FBEAF8', short: 'ED' },
  critic: { color: '#B7791F', tint: '#FBF3E3', short: 'CR' },
  user: { color: '#5B6475', tint: '#F1F2F5', short: 'YOU' },
  whatsapp: { color: '#128C4A', tint: '#E7F7EE', short: 'WA' },
};
const styleOf = (a) => AGENT_STYLE[a] || AGENT_STYLE.director;

export function AgentBadge({ agent, name, size = 'md' }) {
  const s = styleOf(agent);
  const sm = size === 'sm';
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full font-medium ${sm ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-[12px]'}`} style={{ background: s.tint, color: s.color }}>
      <span className="size-1.5 rounded-full" style={{ background: s.color }} aria-hidden="true" />
      {name}
    </span>
  );
}

const STATUS = {
  pending: { label: 'Pending', icon: Circle, cls: 'text-faint' },
  running: { label: 'Running', icon: Loader2, cls: 'text-blue animate-spin' },
  done: { label: 'Done', icon: Check, cls: 'text-[#0F8A6A]' },
  failed: { label: 'Failed', icon: X, cls: 'text-danger' },
  skipped: { label: 'Skipped', icon: MinusCircle, cls: 'text-faint' },
};

function StatusPill({ status }) {
  const s = STATUS[status] || STATUS.pending;
  const tone = { pending: 'bg-canvas text-muted', running: 'bg-blue-tint text-blue', done: 'bg-[#E6F6F1] text-[#0F6B53]', failed: 'bg-[#FDECEA] text-danger', skipped: 'bg-canvas text-faint' }[status] || 'bg-canvas text-muted';
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tracking-[0.02em] uppercase ${tone}`}>{s.label}</span>;
}

/** Turns used X/12, per-agent use and the Critic fix pass. */
export function TurnBudget({ team }) {
  if (!team?.turns) return null;
  const { used, max, perAgent = {}, perAgentMax } = team.turns;
  const pct = Math.min(100, (used / max) * 100);
  return (
    <div className="min-w-[180px]" data-testid="turn-budget">
      <div className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="font-semibold text-ink tabular-nums">Turns used {used}/{max}</span>
        <span className="text-faint">max {perAgentMax} per agent</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#f1ede8]" role="progressbar" aria-label="Agent turns used" aria-valuemin={0} aria-valuemax={max} aria-valuenow={used}>
        <div className={`h-full rounded-full transition-[width] duration-500 ${used >= max ? 'bg-danger' : 'bg-gradient-to-r from-blue to-orange'}`} style={{ width: `${Math.max(3, pct)}%` }} />
      </div>
      {team.fixPasses && (
        <p className="mt-1.5 text-[12px] text-faint tabular-nums">
          Critic fix pass {team.fixPasses.used}/{team.fixPasses.max}
          {Object.keys(perAgent).length > 0 && ` · ${Object.entries(perAgent).map(([a, n]) => `${team.agents?.[a]?.name?.split(' ')[0] || a} ${n}`).join(', ')}`}
        </p>
      )}
    </div>
  );
}

/** The Director's plan, updated live. */
export function PlanView({ team }) {
  if (!team?.plan?.length) return null;
  return (
    <div>
      {team.replans?.length > 0 && (
        <ul className="mb-3 space-y-2" aria-label="Replans">
          {team.replans.map((r, i) => (
            <li key={i} className="flex items-start gap-2 rounded-[12px] border border-[#F3C9A8] bg-[#FFF6EE] px-3 py-2 text-[13px] leading-snug text-ink">
              <Shuffle size={15} strokeWidth={1.75} className="mt-0.5 shrink-0 text-[#C2571B]" aria-hidden="true" />
              <span><span className="font-semibold">Replanned:</span> {r.reason}</span>
            </li>
          ))}
        </ul>
      )}
      {team.stopped && (
        <p role="alert" className="mb-3 flex items-start gap-2 rounded-[12px] border border-[#F2B8B0] bg-[#FDECEA] px-3 py-2 text-[13px] leading-snug text-ink">
          <AlertTriangle size={15} strokeWidth={1.75} className="mt-0.5 shrink-0 text-danger" aria-hidden="true" />
          <span>
            <span className="font-semibold">{team.stopped.reason}.</span>{' '}
            {team.stopped.done?.length ? `Done before stopping: ${team.stopped.done.join('; ')}.` : 'Nothing was finished.'}
          </span>
        </p>
      )}
      <ol className="divide-y divide-line overflow-hidden rounded-[14px] border border-line" aria-label="The Director's plan">
        {team.plan.map((s, i) => {
          const St = STATUS[s.status] || STATUS.pending;
          const Icon = St.icon;
          return (
            <li key={s.id} className={`flex items-start gap-3 px-3.5 py-3 sm:px-4 ${s.status === 'running' ? 'bg-[#F7F9FF]' : 'bg-white'}`} aria-current={s.status === 'running' ? 'step' : undefined}>
              <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center text-[11px] font-semibold text-faint tabular-nums">
                <Icon size={16} strokeWidth={2} className={St.cls} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className={`text-[14px] leading-snug ${s.status === 'pending' || s.status === 'skipped' ? 'text-muted' : 'text-ink'}`}>
                  <span className="mr-1.5 text-faint tabular-nums">{i + 1}.</span>
                  {s.title}
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <AgentBadge agent={s.agent} name={s.agentName} size="sm" />
                  {s.note && <span className="text-[12px] text-faint">{s.note}</span>}
                </div>
              </div>
              <StatusPill status={s.status} />
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const fmtMs = (ms) => (ms == null ? '' : ms < 1000 ? `${ms} ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`);
const KIND_ICON = { approval: ShieldCheck, input: ShieldCheck, fallback: RotateCcw, replan: Shuffle, plan: Users, turn: Users, stop: AlertTriangle };

function TraceEntry({ e }) {
  const [open, setOpen] = useState(false);
  const Icon = KIND_ICON[e.kind] || Wrench;
  const statusCls = { ok: 'text-[#0F8A6A]', error: 'text-danger', retry: 'text-[#C2571B]', running: 'text-blue' }[e.status] || 'text-muted';
  const statusText = { ok: 'ok', error: 'failed', retry: 'retry', running: 'running…' }[e.status] || e.status;
  return (
    <li className="py-1.5">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-start gap-2.5 rounded-[8px] px-1.5 py-1 text-left hover:bg-canvas">
        <Icon size={14} strokeWidth={1.75} className={`mt-[3px] shrink-0 ${e.kind === 'tool' ? 'text-faint' : 'text-[#C2571B]'}`} aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="text-[13px] font-medium text-ink">{e.tool}</span>
          {e.attempt > 1 && <span className="ml-1.5 text-[11px] text-faint">attempt {e.attempt}</span>}
          {e.risk && <span className="ml-1.5 rounded-full bg-canvas px-1.5 py-px text-[10px] font-semibold text-muted uppercase">{e.risk} risk</span>}
          <span className="block truncate font-mono text-[11.5px] text-muted">{e.input}</span>
        </span>
        <span className="shrink-0 text-right text-[11.5px] tabular-nums">
          <span className={`font-semibold ${statusCls}`}>{statusText}</span>
          <span className="block text-faint">{fmtMs(e.ms)}</span>
        </span>
      </button>
      {open && (
        <div className="mt-1 ml-7 space-y-1 rounded-[10px] bg-ink px-3 py-2.5 font-mono text-[11.5px] leading-relaxed break-words whitespace-pre-wrap text-[#A9B3C7]">
          <div><span className="text-white/50">Input:</span> {e.input || '—'}</div>
          <div className="text-[#7BE0A8]">{e.output || (e.status === 'running' ? 'Waiting for the result…' : '—')}</div>
          <div className="text-white/40">{new Date(e.t).toLocaleTimeString()} · {e.kind}{e.ms != null ? ` · ${fmtMs(e.ms)}` : ''}</div>
        </div>
      )}
    </li>
  );
}

function AgentGroup({ agent, name, entries, defaultOpen }) {
  const [open, setOpen] = useState(defaultOpen);
  const s = styleOf(agent);
  const failed = entries.filter((e) => e.status === 'error').length;
  const running = entries.some((e) => e.status === 'running');
  const total = entries.reduce((n, e) => n + (e.ms || 0), 0);
  return (
    <li className="rounded-[14px] border border-line bg-white">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-3 px-3.5 py-3 text-left sm:px-4">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full text-[10px] font-bold tracking-[0.04em]" style={{ background: s.tint, color: s.color }} aria-hidden="true">{s.short}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold text-ink">{name}</span>
          <span className="block text-[12px] text-muted">
            {entries.length} event{entries.length === 1 ? '' : 's'}{total ? ` · ${fmtMs(total)}` : ''}{failed ? ` · ${failed} failed` : ''}{running ? ' · working…' : ''}
          </span>
        </span>
        <ChevronDown size={16} strokeWidth={1.75} className={`shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <ol className="max-h-80 overflow-auto border-t border-line px-2 py-1.5 sm:px-3">
          {entries.map((e) => <TraceEntry key={e.id} e={e} />)}
        </ol>
      )}
    </li>
  );
}

const ORDER = ['director', 'user', 'whatsapp', 'style', 'story', 'graphics', 'sound', 'editor', 'critic'];

/** Tool-call trace: an expandable timeline grouped by agent (latest run first, earlier runs below). */
export function TraceTimeline({ trace, team }) {
  const [runFilter, setRunFilter] = useState('current');
  const groups = useMemo(() => {
    const list = runFilter === 'current' && team?.runId ? trace.filter((e) => e.run === team.runId) : trace;
    const by = {};
    for (const e of list) (by[e.agent] ||= []).push(e);
    return ORDER.filter((a) => by[a]).map((a) => ({ agent: a, entries: by[a] })).concat(Object.keys(by).filter((a) => !ORDER.includes(a)).map((a) => ({ agent: a, entries: by[a] })));
  }, [trace, team?.runId, runFilter]);
  const runs = new Set(trace.map((e) => e.run)).size;
  const tools = trace.filter((e) => e.kind === 'tool').length;
  if (!trace.length) return <p className="rounded-[14px] border border-dashed border-line px-4 py-5 text-center text-[13px] text-muted">The trace fills in as the agents work.</p>;
  return (
    <div>
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted">
        <span>{tools} tool call{tools === 1 ? '' : 's'} · click an agent, then a call, to see its input and what it observed</span>
        {runs > 1 && (
          <button type="button" className="font-medium text-blue hover:underline" onClick={() => setRunFilter((f) => (f === 'current' ? 'all' : 'current'))}>
            {runFilter === 'current' ? 'Show earlier runs too' : 'Show this run only'}
          </button>
        )}
      </div>
      <ul className="space-y-2">
        {groups.map((g) => (
          <AgentGroup key={g.agent} agent={g.agent} name={team?.agents?.[g.agent]?.name || g.agent} entries={g.entries} defaultOpen={g.entries.some((e) => e.status === 'running')} />
        ))}
      </ul>
    </div>
  );
}

/** The whole panel shown while the team works. */
const CHECK_TONE = { good: 'bg-[#E6F6F1] text-[#0F6B53]', needs_work: 'bg-[#FFF4E5] text-[#9A5B00]', missing: 'bg-[#FDECEA] text-danger' };
const CHECK_LABEL = { good: 'Good', needs_work: 'Needs work', missing: 'Missing' };

/** Every output of the run, labelled with the agent that produced it. */
export function AgentOutputs({ team, title = 'Who made what' }) {
  const outs = team?.outputs || [];
  if (!outs.length) return null;
  const order = ['style', 'story', 'graphics', 'sound', 'plan', 'quality', 'fix'];
  const sorted = [...outs].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  return (
    <div data-testid="agent-outputs">
      <h4 className="text-[12px] font-semibold tracking-[0.06em] text-muted uppercase">{title}</h4>
      <ul className="mt-2 grid gap-2 sm:grid-cols-2">
        {sorted.map((o) => (
          <li key={o.key} className="min-w-0 rounded-[12px] border border-line bg-white px-3.5 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[14px] font-semibold text-ink">{o.title}</span>
              <AgentBadge agent={o.agent} name={`by ${o.agentName}`} size="sm" />
            </div>
            {o.summary && <p className="mt-1 text-[12.5px] leading-snug text-muted [overflow-wrap:anywhere]">{o.summary}</p>}
            {o.file && <p className="mt-1 font-mono text-[11px] text-faint">{o.file}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The Critic's quality report: score, summary and each check. All text is plain (React escapes it). */
export function CriticReport({ quality, team }) {
  if (!quality) return null;
  const name = team?.agents?.critic?.name || 'Critic';
  return (
    <div className="rounded-[14px] border border-line bg-white px-4 py-4" data-testid="critic-report">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-[15px] font-semibold text-ink">
          Quality report <AgentBadge agent="critic" name={`by ${name}`} size="sm" />
        </span>
        {Number.isFinite(quality.score) && <span className="font-display text-[22px] font-bold text-ink tabular-nums">{quality.score}<span className="text-[13px] font-medium text-muted">/100</span></span>}
      </div>
      {quality.summary && <p className="mt-1 text-[13px] leading-snug text-muted [overflow-wrap:anywhere]">{quality.summary}</p>}
      {quality.checks?.length > 0 && (
        <ul className="mt-2 divide-y divide-line">
          {quality.checks.map((c, i) => (
            <li key={i} className="flex items-start justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="text-[13.5px] font-medium text-ink [overflow-wrap:anywhere]">{c.aspect}</p>
                {c.note && <p className="text-[12.5px] leading-snug text-muted [overflow-wrap:anywhere]">{c.note}</p>}
              </div>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${CHECK_TONE[c.status] || 'bg-canvas text-muted'}`}>{CHECK_LABEL[c.status] || c.status}</span>
            </li>
          ))}
        </ul>
      )}
      {team?.outputs?.some((o) => o.key === 'fix') && (
        <p className="mt-2 text-[12.5px] text-muted">
          Final fix applied by <AgentBadge agent="editor" name={team.agents?.editor?.name || 'Editor'} size="sm" />: {team.outputs.find((o) => o.key === 'fix').summary}
        </p>
      )}
    </div>
  );
}

/** Result screen: what each agent produced, the Critic's report, and the full plan + trace on request. */
export function TeamResult({ job, trace = [] }) {
  const [open, setOpen] = useState(false);
  if (!job?.team) return null;
  return (
    <section className="mt-8 rounded-[16px] border border-line bg-canvas/60 px-4 py-5 sm:px-6" aria-labelledby="team-result-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="team-result-title" className="flex items-center gap-2 text-[15px] font-semibold text-ink">
          <Users size={17} strokeWidth={1.75} className="text-blue" aria-hidden="true" /> Made by the agent team
        </h3>
        <TurnBudget team={job.team} />
      </div>
      <div className="mt-4 space-y-4">
        <CriticReport quality={job.quality} team={job.team} />
        <AgentOutputs team={job.team} />
      </div>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="mt-4 flex items-center gap-1.5 text-[13px] font-medium text-blue underline-offset-4 hover:underline">
        {open ? 'Hide the plan and tool-call trace' : 'Show the plan and tool-call trace'}
        <ChevronDown size={14} strokeWidth={2} className={`transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div className="mt-3">
          <AgentTeam job={job} trace={trace} defaultTraceOpen />
        </div>
      )}
    </section>
  );
}

export default function AgentTeam({ job, trace = [], defaultTraceOpen = false }) {
  const team = job?.team;
  const [traceOpen, setTraceOpen] = useState(defaultTraceOpen);
  if (!team) return null;
  return (
    <section aria-labelledby="agent-team-title" className="rounded-[18px] border border-line bg-canvas/60 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 id="agent-team-title" className="flex items-center gap-2 font-display text-[18px] font-bold tracking-[-0.02em] text-ink">
            <Users size={18} strokeWidth={1.75} aria-hidden="true" /> Agent team
          </h3>
          <p className="mt-1 max-w-[460px] text-[13px] leading-snug text-muted">
            {team.kind === 'revision' ? 'The Editor is applying your change.' : 'The Director plans the steps and hands each one to a specialist agent.'}
          </p>
        </div>
        <TurnBudget team={team} />
      </div>
      <div className="mt-4">
        <PlanView team={team} />
      </div>
      {team.outputs?.length > 0 && (
        <div className="mt-4">
          <AgentOutputs team={team} />
        </div>
      )}
      <div className="mt-4">
        <button type="button" onClick={() => setTraceOpen((o) => !o)} aria-expanded={traceOpen} className="flex w-full items-center justify-between rounded-[12px] px-1 py-2 text-left text-[14px] font-semibold text-ink">
          <span className="flex items-center gap-2"><Wrench size={16} strokeWidth={1.75} aria-hidden="true" /> Tool-call trace</span>
          <ChevronDown size={16} strokeWidth={1.75} className={`text-muted transition-transform ${traceOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
        {traceOpen && <TraceTimeline trace={trace} team={team} />}
      </div>
    </section>
  );
}
