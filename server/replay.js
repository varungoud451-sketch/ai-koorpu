// "Replay a sample run": a real agent-team run recorded with scripts/record-replay.js and kept in replay/.
// Served read-only and public (no sign-in) so judges can see the full run even if live rendering is slow.
// The UI labels it clearly as a replay of a pre-recorded run.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPLAY_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'replay');
const VIDEOS = { output: 'output.mp4', reference: 'reference.mp4' };

export const replayAvailable = () => ['run.json', 'trace.json', 'output.mp4'].every((f) => fs.existsSync(path.join(REPLAY_DIR, f)));

export function replayRoutes(app) {
  app.get('/api/replay', (_req, res) => {
    if (!replayAvailable()) return res.status(404).json({ error: 'No sample run has been recorded on this server yet.' });
    try {
      const run = JSON.parse(fs.readFileSync(path.join(REPLAY_DIR, 'run.json'), 'utf8'));
      const trace = JSON.parse(fs.readFileSync(path.join(REPLAY_DIR, 'trace.json'), 'utf8'));
      res.set('Cache-Control', 'public, max-age=300');
      res.json({ replay: true, ...run, trace });
    } catch {
      res.status(500).json({ error: 'The recorded run could not be read.' });
    }
  });
  app.get('/api/replay/:video', (req, res) => {
    const file = VIDEOS[String(req.params.video).replace(/\.mp4$/, '')];
    if (!file || !fs.existsSync(path.join(REPLAY_DIR, file))) return res.status(404).json({ error: 'Not found.' });
    res.set('Cache-Control', 'public, max-age=3600');
    res.sendFile(path.join(REPLAY_DIR, file));
  });
}
