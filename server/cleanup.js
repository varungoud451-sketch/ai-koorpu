// Deletes job folders older than JOB_TTL_HOURS (default 2 h), skipping jobs that are still working.
import fs from 'node:fs';
import path from 'node:path';
import { config, JOBS_DIR } from './config.js';
import { getJob, forgetJob } from './jobs.js';

export function cleanupOldJobs() {
  const now = Date.now();
  for (const name of fs.readdirSync(JOBS_DIR)) {
    const dir = path.join(JOBS_DIR, name);
    try {
      const stat = fs.statSync(dir);
      if (!stat.isDirectory()) continue;
      const job = getJob(name);
      if (job && ['running', 'queued', 'awaiting_approval'].includes(job.status)) continue;
      const age = now - (job?.updatedAt || stat.mtimeMs);
      if (age > config.jobTtlMs) {
        fs.rmSync(dir, { recursive: true, force: true });
        forgetJob(name);
        console.log(`[cleanup] removed job ${name}`);
      }
    } catch (err) {
      console.warn(`[cleanup] ${name}: ${err.message}`);
    }
  }
}

export function startCleanup() {
  cleanupOldJobs();
  setInterval(cleanupOldJobs, 10 * 60 * 1000).unref();
}
