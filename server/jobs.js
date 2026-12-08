// Job state: kept in memory, mirrored to jobs/<id>/job.json so it survives restarts.
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { JOBS_DIR } from './config.js';
import { publicTeam } from './agents.js';

export const STAGES = [
  { key: 'queued', label: 'Queued', progress: 2 },
  { key: 'preparing', label: 'Transcribing audio', progress: 4 },
  { key: 'analysing_reference', label: 'Analysing reference', progress: 12 },
  { key: 'reading_footage', label: 'Reading footage', progress: 30 },
  { key: 'planning', label: 'Planning edit', progress: 48 },
  { key: 'fetching_assets', label: 'Finding assets', progress: 62 },
  { key: 'rendering', label: 'Rendering', progress: 70 },
  { key: 'done', label: 'Done', progress: 100 },
];

export const OUTPUT_LENGTHS = { footage: null, 60: 60, 90: 90, 180: 180 };
export function normaliseOptions(raw = {}) {
  const len = String(raw.outputLength ?? 'footage');
  return {
    outputLength: len in OUTPUT_LENGTHS ? len : 'footage',
    allowInternet: raw.allowInternet === true || raw.allowInternet === 'true' || raw.allowInternet === '1',
    // "Review the plan before rendering": the Director pauses after the Editor's plan for the user's approval.
    reviewPlan: raw.reviewPlan === true || raw.reviewPlan === 'true' || raw.reviewPlan === '1',
  };
}
const STAGE_INDEX = Object.fromEntries(STAGES.map((s, i) => [s.key, i]));

const jobs = new Map();
const logs = new Map(); // id -> recent log lines
const MAX_LOG_LINES = 1000;
export const bus = new EventEmitter();
bus.setMaxListeners(0);

export const jobDir = (id) => path.join(JOBS_DIR, id);
const jobFile = (id) => path.join(jobDir(id), 'job.json');

export function createJob(id, files, status = 'queued', options = {}, owner = null) {
  const now = Date.now();
  const job = {
    id,
    status, // draft (still uploading) | queued | running | awaiting_approval | done | error
    owner, // user id that may see and change this job
    options: normaliseOptions(options),
    assetRequests: [],
    assets: [],
    stage: 'queued',
    progress: 2,
    error: null,
    files,
    version: 0,
    revisions: 0,
    createdAt: now,
    updatedAt: now,
  };
  jobs.set(id, job);
  save(job);
  return job;
}

export function getJob(id) {
  if (!/^[a-z0-9-]{8,64}$/i.test(id)) return null;
  if (jobs.has(id)) return jobs.get(id);
  try {
    const job = JSON.parse(fs.readFileSync(jobFile(id), 'utf8'));
    // A job that was mid-run when the server stopped can't resume.
    job.options = normaliseOptions(job.options);
    if (job.status === 'running' || job.status === 'queued') {
      Object.assign(job, { status: 'error', error: 'The server restarted during this edit. Please start again.' });
    }
    jobs.set(id, job);
    return job;
  } catch {
    return null;
  }
}

const statusListeners = [];
/** fn(job, previousStatus) runs after a job's status changes (used by notifications). Errors are contained. */
export const onStatusChange = (fn) => statusListeners.push(fn);

export function updateJob(id, patch) {
  const job = getJob(id);
  if (!job) return null;
  const prev = job.status;
  Object.assign(job, patch, { updatedAt: Date.now() });
  save(job);
  bus.emit(`status:${id}`, publicJob(job));
  if (job.status !== prev) {
    for (const fn of statusListeners) {
      try {
        fn(job, prev);
      } catch (err) {
        console.warn(`[jobs] status listener failed: ${err.message}`);
      }
    }
  }
  return job;
}

// Move forward only: stage markers can arrive out of order.
export function advanceStage(id, stage) {
  const job = getJob(id);
  if (!job || !(stage in STAGE_INDEX)) return;
  if (STAGE_INDEX[stage] <= STAGE_INDEX[job.stage]) return;
  updateJob(id, { stage, progress: Math.max(job.progress, STAGES[STAGE_INDEX[stage]].progress) });
}

export function bumpProgress(id, max) {
  const job = getJob(id);
  if (job && job.progress < max) updateJob(id, { progress: job.progress + 1 });
}

export function addLog(id, line) {
  const text = String(line).trimEnd();
  if (!text) return;
  const entry = { t: Date.now(), line: text };
  const list = logs.get(id) || [];
  list.push(entry);
  if (list.length > MAX_LOG_LINES) list.splice(0, list.length - MAX_LOG_LINES);
  logs.set(id, list);
  fs.appendFile(path.join(jobDir(id), 'run.log'), text + '\n', () => {});
  bus.emit(`log:${id}`, entry);
}

export const getLogs = (id) => logs.get(id) || [];

export function forgetJob(id) {
  jobs.delete(id);
  logs.delete(id);
}

export function publicJob(job) {
  const { id, status, stage, progress, error, version, revisions, createdAt, updatedAt, files } = job;
  return {
    id,
    status,
    stage,
    stageLabel: STAGES[STAGE_INDEX[stage]]?.label || stage,
    progress,
    error,
    // Speech-to-text progress { done, total, fraction, elapsed, eta } while preparing, and when the log last moved
    // (the UI warns after 3 minutes of silence).
    prep: status === 'running' && stage === 'preparing' ? job.prep || null : null,
    lastLogAt: (logs.get(id) || []).at(-1)?.t || null,
    serverNow: Date.now(),
    canRetry: !version && status === 'error',
    // Free edits carry the "AI Koorpu" watermark (added by the server after rendering).
    watermark: Boolean(job.watermark),
    // Background music chosen in the Studio: { source: 'generated' | 'track', name, bpm, duration } or null.
    music: job.music || null,
    // Style Skill used instead of a reference: { id, name, version, reviewing, review: { score, items } } or null.
    skill: job.skill ? { id: job.skill.id, name: job.skill.name, version: job.skill.version, reviewing: Boolean(job.skill.reviewing), review: job.skill.review || null } : null,
    // Per-channel notification result (addresses masked), e.g. { email: { status: 'sent', to: 'a***@gmail.com' } }.
    notifications: job.notifications || null,
    // The editing note (plain text) with the Director's checklist and the Critic's review:
    // { text, checklist: [{ id, request, conflict }], review: [{ id, request, status, reason }], reviewing }.
    brief: job.brief ? { text: job.brief.text, checklist: job.brief.checklist || null, review: job.brief.review || null, reviewing: Boolean(job.brief.reviewing) } : null,
    version,
    outputSeconds: job.outputSeconds ?? null,
    revisions,
    createdAt,
    updatedAt,
    reference: files.reference ? { name: files.reference.name, size: files.reference.size } : null,
    footage: files.footage.map((f) => ({ name: f.name, size: f.size })),
    options: job.options || normaliseOptions(),
    // Shown on the approval card while the job waits for the user.
    assetRequests: status === 'awaiting_approval' ? job.assetRequests || [] : [],
    // Up to 3 candidates per request (thumbnails are served locally from /thumbs; no download URLs exposed).
    assetOptions: status === 'awaiting_approval'
      ? (job.assetOptions || []).map(({ request, candidates }) => ({
          request,
          candidates: candidates.map(({ title, thumb, provider, creator, license, license_url, source_url, type }) => ({
            title, thumb, provider, creator, license, license_url, source_url, type,
          })),
        }))
      : [],
    approvalDeadline: status === 'awaiting_approval' ? job.approvalDeadline || null : null,
    // The agent team: the Director's plan (steps, owner, status), replans, turn budget and attributed outputs.
    team: publicTeam(job),
    // What the paused run is waiting for: { kind: asset_download | plan_review | transcript_confirm, risk, deadline, ... }.
    pending: status === 'awaiting_approval' && job.pending ? job.pending : null,
    // The Critic's quality report: { score, summary, checks: [{ aspect, status, note }], by: 'critic' }.
    quality: job.quality || null,
    assetSources: job.assetSources || [],
    // Credits for the result screen.
    assets: (job.assets || []).map(({ id, type, query, title, provider, source_url, creator, license, license_url }) => ({
      id, type, query, title, provider, sourceUrl: source_url, creator, license, licenseUrl: license_url,
    })),
  };
}

function save(job) {
  fs.writeFileSync(jobFile(job.id), JSON.stringify(job, null, 2));
}
