import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import { config, WEB_DIST } from './config.js';
import { createJob, getJob, getLogs, publicJob, jobDir, bus } from './jobs.js';
import { receiveUpload, UploadError } from './upload.js';
import { startEdit } from './worker.js';
import { startCleanup } from './cleanup.js';

const app = express();
app.use(express.json({ limit: '100kb' }));

// Look up the job for any /api/jobs/:id route.
function withJob(req, res, next) {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found. It may have expired.' });
  req.job = job;
  next();
}

app.get('/api/health', (_req, res) => res.json({ ok: true }));

// Upload reference + footage, then queue the edit.
app.post('/api/jobs', async (req, res) => {
  const id = crypto.randomUUID();
  const dir = jobDir(id);
  fs.mkdirSync(dir, { recursive: true });
  try {
    const files = await receiveUpload(req, dir);
    createJob(id, files);
    startEdit(id);
    res.status(201).json({ jobId: id });
  } catch (err) {
    fs.rm(dir, { recursive: true, force: true }, () => {});
    const status = err instanceof UploadError ? err.status : 500;
    if (status === 500) console.error(err);
    if (!res.headersSent) res.status(status).json({ error: err.message || 'Upload failed.' });
  }
});

app.get('/api/jobs/:id', withJob, (req, res) => res.json(publicJob(req.job)));

// Server-Sent Events: replays recent log lines, then streams new ones and status changes.
app.get('/api/jobs/:id/events', withJob, (req, res) => {
  const { id } = req.job;
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.flushHeaders();

  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  send('status', publicJob(req.job));
  for (const entry of getLogs(id)) send('log', entry);

  const onLog = (entry) => send('log', entry);
  const onStatus = (job) => send('status', job);
  bus.on(`log:${id}`, onLog);
  bus.on(`status:${id}`, onStatus);
  const ping = setInterval(() => res.write(': ping\n\n'), 20000);

  req.on('close', () => {
    clearInterval(ping);
    bus.off(`log:${id}`, onLog);
    bus.off(`status:${id}`, onStatus);
  });
});

// The finished edit. ?inline=1 streams it for a <video> tag; otherwise it downloads.
app.get('/api/jobs/:id/result', withJob, (req, res) => {
  const { job } = req;
  const version = Number(req.query.v) || job.version;
  const file = path.join(jobDir(job.id), `output_v${version}.mp4`);
  if (job.version < 1 || !fs.existsSync(file)) return res.status(404).json({ error: 'The edit is not ready yet.' });
  if (req.query.inline) return res.sendFile(file);
  res.download(file, `ai-koorpu-edit-v${version}.mp4`);
});

// The uploaded reference, for side-by-side playback.
app.get('/api/jobs/:id/reference', withJob, (req, res) => {
  res.sendFile(path.join(jobDir(req.job.id), req.job.files.reference.path));
});

// Frontend build (Phase 2).
if (fs.existsSync(WEB_DIST)) {
  app.use(express.static(WEB_DIST));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(WEB_DIST, 'index.html')));
} else {
  app.get('/', (_req, res) => res.type('text').send('AI Koorpu API is running. The web app has not been built yet.'));
}

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

app.listen(config.port, () => {
  console.log(`AI Koorpu running at http://localhost:${config.port}`);
  console.log(`Claude Code: ${config.claudeBin}`);
  startCleanup();
});
