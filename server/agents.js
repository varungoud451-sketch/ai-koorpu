// The agent team behind an edit (Theme 3: multi-agent collaboration).
//
//   Director        server-side orchestrator: writes the plan, runs the tools, enforces the turn budget, replans on failure
//   Style Analyst   reference → style_profile.json (+ ref_breakdown.json)
//   Story Editor    transcripts → story_outline.json (+ brief_checklist.json, caption word fixes)
//   Graphics Designer  → graphics_plan.json (+ asset_requests.json when internet B-roll is allowed)
//   Sound Designer  → sound_plan.json
//   Editor          merges every agent's output into plan.json; later applies the Critic's fix (1 pass)
//   Critic          checks the render → quality_report.json (+ brief_review.json for the user's notes)
//
// Everything the team does is recorded per job:
//   job.team         the Director's plan (steps with owner and status), replans, turn budget, outputs with attribution
//   trace.json       every tool call (Claude's and the server's) with input, "Observed:" output, duration, status,
//                    plus approvals, fallbacks and replans. Streamed live to the browser.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config, DATA_DIR } from './config.js';
import { jobDir, getJob, updateJob, bus } from './jobs.js';

export const AGENTS = {
  director: { name: 'Director', does: 'Plans the steps, runs the tools, keeps the turn budget and replans when a step fails.' },
  style: { name: 'Style Analyst', does: 'Studies the reference shot by shot and writes the style profile.' },
  story: { name: 'Story Editor', does: 'Reads the transcripts and picks the hook, the cuts and the order.' },
  graphics: { name: 'Graphics Designer', does: 'Designs captions, looks, overlays, graphics and B-roll.' },
  sound: { name: 'Sound Designer', does: 'Plans music level, ducking, sound effects and loudness.' },
  editor: { name: 'Editor', does: 'Assembles every agent\'s work into one edit plan, and applies the Critic\'s fix.' },
  critic: { name: 'Critic', does: 'Checks the finished video against the reference and your notes.' },
  user: { name: 'You', does: 'Approves risky actions and answers questions.' },
  whatsapp: { name: 'WhatsApp Concierge', does: 'Tells you on WhatsApp when the edit is ready, failed or needs approval, and takes your replies.' },
};

// What each agent produces (shown with its author in the Agent team panel and on the result screen).
export const OUTPUTS = {
  style: { agent: 'style', title: 'Style profile', file: 'style_profile.json' },
  story: { agent: 'story', title: 'Story outline', file: 'story_outline.json' },
  graphics: { agent: 'graphics', title: 'Graphics plan', file: 'graphics_plan.json' },
  sound: { agent: 'sound', title: 'Sound plan', file: 'sound_plan.json' },
  plan: { agent: 'editor', title: 'Edit plan', file: 'plan.json' },
  quality: { agent: 'critic', title: 'Quality report', file: 'quality_report.json' },
  fix: { agent: 'editor', title: 'Final fix', file: 'fix_report.json' },
};

// ---------- risk levels for planned actions ----------
// low: runs on its own · medium: needs the user's explicit approval or consent · high: needs a typed confirmation.
export const RISK = {
  transcribe: 'low',
  analyse: 'low',
  render: 'low',
  plan_review: 'low',
  transcript_confirm: 'low',
  asset_download: 'medium',
  notify_email: 'medium',
  notify_whatsapp: 'medium',
  delete_account: 'high',
};
export const riskOf = (action) => RISK[action] || 'medium';

// ---------- limits (from .env) ----------
export const limits = () => ({
  maxTurns: config.agents.maxTurns,
  perAgent: config.agents.maxTurnsPerAgent,
  fixPasses: config.agents.criticFixPasses,
});

// ---------- the Director's plan ----------

/** Starts a new run (first edit or a revision) with the Director's steps. Trace entries of earlier runs are kept. */
export function startRun(jobId, kind, steps) {
  const lim = limits();
  const team = {
    runId: crypto.randomBytes(4).toString('hex'),
    kind, // 'edit' | 'revision'
    startedAt: Date.now(),
    plan: steps.map((s) => ({ status: 'pending', note: '', ...s })),
    replans: [],
    turns: { used: 0, max: lim.maxTurns, perAgent: {}, perAgentMax: lim.perAgent },
    fixPasses: { used: 0, max: lim.fixPasses },
    outputs: kind === 'edit' ? {} : { ...(getJob(jobId)?.team?.outputs || {}) },
    stopped: null,
  };
  updateJob(jobId, { team });
  trace(jobId, { agent: 'director', kind: 'plan', tool: 'Director plan', input: `${kind === 'edit' ? 'New edit' : 'Revision'}: ${steps.length} steps`, output: steps.map((s, i) => `${i + 1}. ${s.title} (${AGENTS[s.agent]?.name || s.agent})`).join('\n'), status: 'ok' });
  return team;
}

const teamOf = (jobId) => getJob(jobId)?.team || null;

function saveTeam(jobId, team) {
  updateJob(jobId, { team: { ...team } });
}

export function setStep(jobId, id, patch) {
  const team = teamOf(jobId);
  const step = team?.plan.find((s) => s.id === id);
  if (!step) return;
  if (patch.status === 'running' && !step.startedAt) patch.startedAt = Date.now();
  if (['done', 'failed', 'skipped'].includes(patch.status)) patch.endedAt = Date.now();
  Object.assign(step, patch);
  saveTeam(jobId, team);
}

/** Adds a step after `afterId` (or at the end). */
export function addStep(jobId, step, afterId) {
  const team = teamOf(jobId);
  if (!team || team.plan.some((s) => s.id === step.id)) return;
  const i = afterId ? team.plan.findIndex((s) => s.id === afterId) : -1;
  team.plan.splice(i >= 0 ? i + 1 : team.plan.length, 0, { status: 'pending', note: '', ...step });
  saveTeam(jobId, team);
}

export const getStep = (jobId, id) => teamOf(jobId)?.plan.find((s) => s.id === id) || null;

/** The Director changes the plan after a failure. The UI shows "Replanned: <reason>". */
export function replan(jobId, reason, { add, after, skip = [] } = {}) {
  const team = teamOf(jobId);
  if (!team) return;
  team.replans.push({ at: Date.now(), reason });
  for (const id of skip) {
    const s = team.plan.find((x) => x.id === id);
    if (s && s.status === 'pending') Object.assign(s, { status: 'skipped', note: reason, endedAt: Date.now() });
  }
  saveTeam(jobId, team);
  if (add) addStep(jobId, add, after);
  trace(jobId, { agent: 'director', kind: 'replan', tool: 'Replan', input: reason, output: add ? `New step: ${add.title}` : skip.length ? `Skipped: ${skip.join(', ')}` : 'Plan adjusted', status: 'ok' });
}

/**
 * Asks the Director for one more agent turn. Returns { ok: true } or { ok: false, reason } when the global budget
 * (default 12) or this agent's budget (default 2) is used up.
 */
export function takeTurn(jobId, agent) {
  const team = teamOf(jobId);
  if (!team) return { ok: true };
  const t = team.turns;
  const mine = t.perAgent[agent] || 0;
  if (t.used >= t.max) return { ok: false, reason: `Turn budget used up (${t.used}/${t.max})` };
  if (mine >= t.perAgentMax) return { ok: false, reason: `${AGENTS[agent]?.name || agent} has used its ${t.perAgentMax} turns` };
  t.used += 1;
  t.perAgent[agent] = mine + 1;
  saveTeam(jobId, team);
  return { ok: true, turn: t.used };
}

export function useFixPass(jobId) {
  const team = teamOf(jobId);
  if (!team) return false;
  if (team.fixPasses.used >= team.fixPasses.max) return false;
  team.fixPasses.used += 1;
  saveTeam(jobId, team);
  return true;
}

/** Stops the run gracefully: remaining steps are skipped, the reason and what was done are kept for the report. */
export function stopRun(jobId, reason) {
  const team = teamOf(jobId);
  if (!team) return;
  team.stopped = { at: Date.now(), reason, done: team.plan.filter((s) => s.status === 'done').map((s) => s.title) };
  for (const s of team.plan) if (s.status === 'pending' || s.status === 'running') Object.assign(s, { status: 'skipped', note: reason, endedAt: Date.now() });
  saveTeam(jobId, team);
  trace(jobId, { agent: 'director', kind: 'stop', tool: 'Stop', input: reason, output: `Done before stopping: ${team.stopped.done.join('; ') || 'nothing'}`, status: 'error' });
}

/** Records an agent's output with its author, plus a short human summary for the UI. */
export function recordOutput(jobId, key, summary = '') {
  const team = teamOf(jobId);
  const meta = OUTPUTS[key];
  if (!team || !meta) return;
  team.outputs[key] = { ...meta, agentName: AGENTS[meta.agent].name, summary: String(summary).slice(0, 600), at: Date.now() };
  saveTeam(jobId, team);
}

// ---------- trace ----------
const traces = new Map(); // jobId → entries
const MAX_TRACE = 1500;
const saveTimers = new Map();
const traceFile = (jobId) => path.join(jobDir(jobId), 'trace.json');

export function getTrace(jobId) {
  if (traces.has(jobId)) return traces.get(jobId);
  let list = [];
  try {
    list = JSON.parse(fs.readFileSync(traceFile(jobId), 'utf8'));
  } catch {
    list = [];
  }
  traces.set(jobId, list);
  return list;
}

function persist(jobId) {
  clearTimeout(saveTimers.get(jobId));
  saveTimers.set(jobId, setTimeout(() => {
    saveTimers.delete(jobId);
    try {
      fs.writeFileSync(traceFile(jobId), JSON.stringify(getTrace(jobId)));
    } catch {
      /* job folder deleted */
    }
  }, 300));
}

const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/**
 * Adds a trace entry. entry: { agent, tool, input, output, status: running|ok|error|retry, kind: tool|approval|fallback|replan|plan|turn|stop|input }.
 * Returns its id (pass to traceEnd for entries that were 'running').
 */
export function trace(jobId, entry) {
  const list = getTrace(jobId);
  const e = {
    id: `${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`,
    run: teamOf(jobId)?.runId || null,
    t: Date.now(),
    kind: 'tool',
    status: 'ok',
    ms: null,
    attempt: 1,
    ...entry,
    input: clip(entry.input, 400),
    output: entry.output == null ? '' : String(entry.output).slice(0, 1200),
  };
  list.push(e);
  if (list.length > MAX_TRACE) list.splice(0, list.length - MAX_TRACE);
  persist(jobId);
  bus.emit(`trace:${jobId}`, e);
  return e.id;
}

export function traceEnd(jobId, id, patch) {
  const e = getTrace(jobId).find((x) => x.id === id);
  if (!e) return;
  Object.assign(e, patch);
  if (patch.output != null) e.output = String(patch.output).slice(0, 1200);
  if (e.ms == null) e.ms = Date.now() - e.t;
  persist(jobId);
  bus.emit(`trace:${jobId}`, e);
}

export function forgetTrace(jobId) {
  traces.delete(jobId);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const BACKOFF_MS = [1000, 3000];

/**
 * Runs a server-side tool call with the trace around it and retries with backoff (at most 2 retries).
 * fn(attempt) → result; observe(result) → "Observed" text. opts.fallbacks: [fn2, fn3] used for retry 1 and 2
 * instead of repeating fn (e.g. render at lower resolution). Throws the last error.
 */
export async function tool(jobId, { agent = 'director', tool: name, input }, fn, { retries = 2, observe = () => 'done', fallbacks = [], signal, describe = [] } = {}) {
  let lastErr;
  for (let attempt = 1; attempt <= retries + 1; attempt++) {
    if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { cancelled: true });
    const run = attempt === 1 ? fn : fallbacks[attempt - 2] || fn;
    const label = attempt === 1 ? input : `${input} · ${describe[attempt - 2] || `retry ${attempt - 1}`}`;
    const id = trace(jobId, { agent, tool: name, input: label, status: 'running', attempt, kind: attempt > 1 && fallbacks[attempt - 2] ? 'fallback' : 'tool' });
    const t0 = Date.now();
    try {
      const result = await run(attempt);
      traceEnd(jobId, id, { status: 'ok', ms: Date.now() - t0, output: `Observed: ${observe(result)}` });
      return result;
    } catch (err) {
      lastErr = err;
      if (err.cancelled || signal?.aborted) {
        traceEnd(jobId, id, { status: 'error', ms: Date.now() - t0, output: 'Observed: cancelled' });
        throw err;
      }
      const more = attempt <= retries;
      traceEnd(jobId, id, { status: more ? 'retry' : 'error', ms: Date.now() - t0, output: `Observed: ${clip(err.message, 300)}${more ? ` · retrying in ${BACKOFF_MS[attempt - 1] / 1000}s` : ''}` });
      if (more) await sleep(BACKOFF_MS[attempt - 1]);
    }
  }
  throw lastErr;
}

// ---------- Claude's own tool calls → trace ----------

/** Names a Claude tool call the way the trace shows it (ffmpeg, ffprobe, scene detection, loudness measurement…). */
export function classifyTool(name, input = {}) {
  if (name === 'Bash') {
    const cmd = String(input.command || '').trim();
    if (/^koorpu-build\b/.test(cmd)) return /--render/.test(cmd) ? 'renderer (koorpu-build --render)' : 'plan builder (koorpu-build)';
    if (/^ffprobe\b/.test(cmd)) return 'ffprobe';
    if (/^ffmpeg\b/.test(cmd)) {
      if (/ebur128|loudnorm|volumedetect|astats/.test(cmd)) return 'loudness measurement';
      if (/scdet|scene|select=.gt\(scene/.test(cmd)) return 'scene detection';
      if (/-frames:v|tile=|\.jpg|\.png/.test(cmd)) return 'ffmpeg (frame grab)';
      return 'ffmpeg';
    }
    return `shell (${cmd.split(/\s+/)[0] || 'command'})`;
  }
  if (name === 'Read') return /\.(jpe?g|png|webp)$/i.test(String(input.file_path || '')) ? 'look at image' : 'read file';
  if (name === 'Write' || name === 'Edit' || name === 'MultiEdit') return 'write file';
  if (name === 'TodoWrite') return 'to-do list';
  return name;
}

export function toolInputSummary(name, input = {}) {
  if (name === 'Bash') return String(input.command || '').replace(/\s+/g, ' ');
  if (input.file_path) return path.basename(String(input.file_path));
  if (name === 'TodoWrite') return `${(input.todos || []).length} items`;
  return JSON.stringify(input).slice(0, 200);
}

export function toolResultSummary(content) {
  const text = Array.isArray(content)
    ? content.map((c) => (c.type === 'text' ? c.text : c.type === 'image' ? '[image]' : '')).join(' ')
    : String(content ?? '');
  const s = text.replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, 300) : 'no output (success)';
}

// ---------- approvals audit (also for actions outside a job, e.g. deleting an account) ----------
const AUDIT_FILE = path.join(DATA_DIR, 'approvals.log');

/** Logs an approval or rejection: in the job's trace (when there is a job) and in approvals.log. */
export function logApproval({ jobId = null, action, decision, by = 'user', detail = '', channel = 'web' }) {
  const risk = riskOf(action);
  if (jobId) trace(jobId, { agent: 'user', kind: 'approval', tool: `Approval: ${action.replace(/_/g, ' ')}`, input: `${risk} risk · ${detail}`.trim(), output: `Decision: ${decision} (by ${by}, channel ${channel})`, channel, status: decision === 'rejected' || decision === 'timed out' ? 'error' : 'ok', risk });
  try {
    fs.appendFileSync(AUDIT_FILE, `${new Date().toISOString()}  ${action}  risk=${risk}  decision=${decision}  by=${by}  channel=${channel}${jobId ? `  job=${jobId}` : ''}${detail ? `  ${clip(detail, 160)}` : ''}\n`);
  } catch {
    /* audit log is best effort */
  }
}

// ---------- pauses that wait for the user (approvals, "Needs your input") ----------
const waits = new Map(); // jobId → { kind, resolve, timer }

/**
 * Pauses the run until the user answers (or the timeout gives `onTimeout`). The job shows status awaiting_approval
 * with job.pending = { kind, risk, deadline, ...payload }.
 */
export function waitForUser(jobId, kind, payload, { timeoutMs = config.approvalTimeoutMs, onTimeout } = {}) {
  return new Promise((resolve) => {
    const deadline = Date.now() + timeoutMs;
    const risk = riskOf(kind);
    updateJob(jobId, { status: 'awaiting_approval', pending: { kind, risk, deadline, ...payload } });
    const id = trace(jobId, { agent: 'user', kind: kind === 'transcript_confirm' ? 'input' : 'approval', tool: kind === 'transcript_confirm' ? 'Needs your input' : 'Approval needed', input: `${kind.replace(/_/g, ' ')} · ${risk} risk`, status: 'running', risk });
    const timer = setTimeout(() => {
      waits.delete(jobId);
      traceEnd(jobId, id, { status: 'error', output: `Observed: no answer in time · safe default applied: ${onTimeout?.summary || 'skip'}` });
      logApproval({ jobId, action: kind, decision: 'timed out', by: 'timer', detail: `safe default: ${onTimeout?.summary || 'skip'}` });
      updateJob(jobId, { status: 'running', pending: null });
      resolve(onTimeout);
    }, timeoutMs);
    waits.set(jobId, { kind, timer, resolve: (answer) => {
      clearTimeout(timer);
      waits.delete(jobId);
      traceEnd(jobId, id, { status: 'ok', output: `Observed: ${answer?.summary || 'answered'}` });
      updateJob(jobId, { status: 'running', pending: null });
      resolve(answer);
    } });
  });
}

export const waitingFor = (jobId) => waits.get(jobId)?.kind || null;

/** The user's answer to a pause. Returns false if the job is not waiting for this kind of answer. */
export function answerWait(jobId, kind, answer) {
  const w = waits.get(jobId);
  if (!w || w.kind !== kind) return false;
  w.resolve(answer);
  return true;
}

/** Cancels a pause (job cancelled): resolves with { cancelled: true }. */
export function cancelWait(jobId) {
  const w = waits.get(jobId);
  if (!w) return false;
  w.resolve({ cancelled: true, summary: 'cancelled' });
  return true;
}

/** What the browser sees of the team (no file paths outside the job, no secrets). */
export function publicTeam(job) {
  const team = job.team;
  if (!team) return null;
  return {
    runId: team.runId,
    kind: team.kind,
    plan: team.plan.map(({ id, title, agent, status, note, startedAt, endedAt, output }) => ({ id, title, agent, agentName: AGENTS[agent]?.name || agent, status, note, startedAt: startedAt || null, endedAt: endedAt || null, output: output || null })),
    replans: team.replans,
    turns: team.turns,
    fixPasses: team.fixPasses,
    outputs: Object.entries(team.outputs || {}).map(([key, o]) => ({ key, title: o.title, agent: o.agent, agentName: o.agentName, summary: o.summary, file: o.file })),
    stopped: team.stopped,
    agents: AGENTS,
  };
}
