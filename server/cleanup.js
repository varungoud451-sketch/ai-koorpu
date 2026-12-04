// Deletes job folders older than JOB_TTL_HOURS (default 2 h), skipping jobs that are still working
// and jobs whose emailed/WhatsApp watch link (48 h) has not expired yet.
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
      // Jobs that sent a watch link keep their result until the link expires (48 h).
      if (job?.watchExp && now < job.watchExp) continue;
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
