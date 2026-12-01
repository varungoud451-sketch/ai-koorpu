// Job state: kept in memory, mirrored to jobs/<id>/job.json so it survives restarts.
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { JOBS_DIR } from './config.js';

export const STAGES = [
  { key: 'queued', label: 'Queued', progress: 2 },
  { key: 'analysing_reference', label: 'Analysing reference', progress: 10 },
  { key: 'reading_footage', label: 'Reading footage', progress: 35 },
  { key: 'planning', label: 'Planning edit', progress: 55 },
  { key: 'rendering', label: 'Rendering', progress: 70 },
  { key: 'done', label: 'Done', progress: 100 },
];
const STAGE_INDEX = Object.fromEntries(STAGES.map((s, i) => [s.key, i]));

const jobs = new Map();
const logs = new Map(); // id -> recent log lines
const MAX_LOG_LINES = 1000;
export const bus = new EventEmitter();
bus.setMaxListeners(0);

export const jobDir = (id) => path.join(JOBS_DIR, id);
const jobFile = (id) => path.join(jobDir(id), 'job.json');

export function createJob(id, files, status = 'queued') {
  const now = Date.now();
  const job = {
    id,
    status, // draft (still uploading) | queued | running | done | error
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
    if (job.status === 'running' || job.status === 'queued') {
      Object.assign(job, { status: 'error', error: 'The server restarted during this edit. Please start again.' });
    }
    jobs.set(id, job);
    return job;
  } catch {
    return null;
  }
}

export function updateJob(id, patch) {
  const job = getJob(id);
  if (!job) return null;
  Object.assign(job, patch, { updatedAt: Date.now() });
  save(job);
  bus.emit(`status:${id}`, publicJob(job));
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
    version,
    revisions,
    createdAt,
    updatedAt,
    reference: files.reference ? { name: files.reference.name, size: files.reference.size } : null,
    footage: files.footage.map((f) => ({ name: f.name, size: f.size })),
  };
}

function save(job) {
  fs.writeFileSync(jobFile(job.id), JSON.stringify(job, null, 2));
}
