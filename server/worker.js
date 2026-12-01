// Runs Claude Code headless (claude -p) inside a job folder and turns its output into status + log lines.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { config, PROMPTS_DIR } from './config.js';
import { jobDir, getJob, updateJob, advanceStage, bumpProgress, addLog } from './jobs.js';

// Only what the edit needs: ffmpeg/ffprobe, a few harmless shell helpers, and file tools in the job folder.
const ALLOWED_TOOLS = [
  'Bash(ffmpeg:*)',
  'Bash(ffprobe:*)',
  'Bash(mkdir:*)',
  'Bash(ls:*)',
  'Read',
  'Write',
  'Edit',
  'Glob',
  'Grep',
  'TodoWrite',
];
const DISALLOWED_TOOLS = ['WebFetch', 'WebSearch', 'Task', 'NotebookEdit'];

// Upper bound of auto-progress inside each stage, so the bar keeps moving without jumping ahead.
const STAGE_CEILING = { queued: 9, analysing_reference: 34, reading_footage: 54, planning: 69, rendering: 97 };

// ---------- simple one-at-a-time queue ----------
let chain = Promise.resolve();
export function enqueue(task) {
  const run = chain.then(task, task);
  chain = run.catch(() => {});
  return run;
}

// ---------- prompt ----------
function buildPrompt(file, job, extra = {}) {
  let text = fs.readFileSync(path.join(PROMPTS_DIR, file), 'utf8');
  const vars = {
    REFERENCE: job.files.reference.path,
    FOOTAGE_LIST: job.files.footage.map((f) => `- ${f.path}`).join('\n'),
    ...extra,
  };
  let usedAny = false;
  for (const [k, v] of Object.entries(vars)) {
    if (text.includes(`{{${k}}}`)) usedAny = true;
    text = text.replaceAll(`{{${k}}}`, v);
  }
  // A custom prompt without placeholders still gets told where the files are.
  if (!usedAny) {
    text += `\n\n## Job files\nReference video: ${vars.REFERENCE}\nRaw footage:\n${vars.FOOTAGE_LIST}\n` +
      'Write plan.json and render output.mp4 in the current folder.\n';
  }
  return text;
}

// ---------- spawn claude ----------
function childEnv() {
  const env = { ...process.env };
  // Don't leak settings from any Claude Code session that started this server.
  for (const k of Object.keys(env)) if (k.startsWith('CLAUDE')) delete env[k];
  if (!env.ANTHROPIC_API_KEY) delete env.ANTHROPIC_API_KEY;
  if (config.gitBash) env.CLAUDE_CODE_GIT_BASH_PATH = config.gitBash;
  env.CLAUDE_CONFIG_DIR = config.claudeConfigDir;
  return env;
}

function killTree(child) {
  if (!child.pid) return;
  if (process.platform === 'win32') execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], () => {});
  else child.kill('SIGKILL');
}

function summariseTool(name, input = {}) {
  if (name === 'Bash') return `$ ${String(input.command || '').replace(/\s+/g, ' ').slice(0, 300)}`;
  if (input.file_path) return `${name} ${path.basename(input.file_path)}`;
  if (input.pattern) return `${name} ${input.pattern}`;
  return name;
}

// Guess the stage from what the agent is doing, in case it doesn't print STAGE markers.
function stageFromTool(name, input = {}) {
  const cmd = String(input.command || '');
  const file = String(input.file_path || '');
  if (name === 'Write' && /plan\.json$/i.test(file)) return 'planning';
  if (/ffmpeg/.test(cmd) && /output\.mp4/.test(cmd)) return 'rendering';
  if (/footage\//.test(cmd)) return 'reading_footage';
  if (/reference\./.test(cmd)) return 'analysing_reference';
  return null;
}

/**
 * Runs claude -p in the job folder. Resolves { ok, result, error }.
 */
export function runClaude(jobId, prompt) {
  return new Promise((resolve) => {
    const cwd = jobDir(jobId);
    const args = [
      '-p',
      '--output-format', 'stream-json',
      '--verbose',
      '--allowedTools', ...ALLOWED_TOOLS,
      '--disallowedTools', ...DISALLOWED_TOOLS,
    ];
    if (config.claudeModel) args.push('--model', config.claudeModel);

    addLog(jobId, '▸ Starting Claude Code…');
    let child;
    try {
      child = spawn(config.claudeBin, args, { cwd, env: childEnv(), windowsHide: true });
    } catch (err) {
      return resolve({ ok: false, error: `Could not start Claude Code: ${err.message}` });
    }

    let finalResult = null;
    let finalError = null;
    let stderr = '';
    let buf = '';
    let settled = false;

    const timer = setTimeout(() => {
      addLog(jobId, `✕ Timed out after ${config.jobTimeoutMs / 60000} minutes.`);
      finalError = `The edit took longer than ${config.jobTimeoutMs / 60000} minutes and was stopped.`;
      killTree(child);
    }, config.jobTimeoutMs);

    const handleEvent = (evt) => {
      if (evt.type === 'assistant') {
        for (const block of evt.message?.content || []) {
          if (block.type === 'text' && block.text) {
            for (const m of block.text.matchAll(/STAGE:\s*([a-z_]+)/gi)) advanceStage(jobId, m[1].toLowerCase());
            block.text.split('\n').forEach((l) => addLog(jobId, l));
          } else if (block.type === 'tool_use') {
            addLog(jobId, summariseTool(block.name, block.input));
            const s = stageFromTool(block.name, block.input);
            if (s) advanceStage(jobId, s);
            const job = getJob(jobId);
            if (job) bumpProgress(jobId, STAGE_CEILING[job.stage] ?? 97);
          }
        }
      } else if (evt.type === 'user') {
        for (const block of evt.message?.content || []) {
          if (block.type === 'tool_result' && block.is_error) {
            const msg = Array.isArray(block.content) ? block.content.map((c) => c.text || '').join(' ') : String(block.content || '');
            addLog(jobId, `  ! ${msg.replace(/\s+/g, ' ').slice(0, 300)}`);
          }
        }
      } else if (evt.type === 'result') {
        finalResult = evt.result || '';
        if (evt.is_error || evt.subtype !== 'success') finalError = finalError || finalResult || `Claude Code stopped (${evt.subtype}).`;
      }
    };

    child.stdout.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        try {
          handleEvent(JSON.parse(line));
        } catch {
          addLog(jobId, line);
        }
      }
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
      chunk.toString('utf8').split('\n').forEach((l) => addLog(jobId, l));
    });

    const finish = (code, err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) return resolve({ ok: false, error: `Could not start Claude Code: ${err.message}` });
      if (/not logged in|please run \/login|invalid api key/i.test(stderr + (finalResult || ''))) {
        return resolve({ ok: false, error: 'Claude Code is not signed in. See the README to sign in.' });
      }
      if (code !== 0 && !finalError) finalError = `Claude Code exited with code ${code}. ${stderr.slice(-300)}`.trim();
      resolve({ ok: !finalError, result: finalResult, error: finalError });
    };
    child.on('error', (err) => finish(null, err));
    child.on('close', (code) => finish(code));

    child.stdin.end(prompt);
  });
}

// ---------- output check ----------
export function probeDuration(file) {
  return new Promise((resolve) => {
    execFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], (err, out) => {
      resolve(err ? 0 : Number.parseFloat(out) || 0);
    });
  });
}

// ---------- the first edit ----------
export function startEdit(jobId) {
  return enqueue(async () => {
    const job = getJob(jobId);
    if (!job) return;
    updateJob(jobId, { status: 'running' });
    advanceStage(jobId, 'analysing_reference');

    const out = path.join(jobDir(jobId), 'output.mp4');
    try {
      const prompt = buildPrompt('edit.md', job);
      const res = await runClaude(jobId, prompt);
      const duration = fs.existsSync(out) ? await probeDuration(out) : 0;

      if (duration > 0) {
        // Keep each version so later revisions can be compared or rolled back.
        fs.copyFileSync(out, path.join(jobDir(jobId), 'output_v1.mp4'));
        addLog(jobId, `✓ Rendered output.mp4 (${duration.toFixed(1)}s)`);
        advanceStage(jobId, 'done');
        updateJob(jobId, { status: 'done', progress: 100, version: 1, error: null });
      } else {
        const reason = res.error || 'The AI finished without producing output.mp4.';
        addLog(jobId, `✕ ${reason}`);
        updateJob(jobId, { status: 'error', error: reason });
      }
    } catch (err) {
      addLog(jobId, `✕ ${err.message}`);
      updateJob(jobId, { status: 'error', error: err.message });
    }
  });
}

// ---------- chat revisions ----------

function readHistory(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'chat.json'), 'utf8'));
  } catch {
    return [];
  }
}

// Pull the short user-facing reply out of the agent's final message.
function extractReply(text = '') {
  const m = /REPLY:\s*([\s\S]+)$/i.exec(text);
  const reply = (m ? m[1] : text.split(/\n\s*\n/).filter(Boolean).pop() || '').replace(/[*`]/g, '').trim();
  return reply.length > 400 ? `${reply.slice(0, 397)}…` : reply || 'Done. Here is the new version.';
}

/**
 * Adjusts plan.json and re-renders in the same job folder. Resolves { reply, version }.
 * On failure the previous version is restored and the promise rejects.
 */
export function startRevision(jobId, message) {
  // Mark it busy right away so a second message can't sneak in while this one waits in the queue.
  updateJob(jobId, { status: 'queued', stage: 'queued', progress: 2, error: null });

  return enqueue(async () => {
    const job = getJob(jobId);
    const dir = jobDir(jobId);
    const v = job.version;
    const out = path.join(dir, 'output.mp4');
    const plan = path.join(dir, 'plan.json');
    const history = readHistory(dir);

    // Snapshot so a failed revision leaves the current version untouched.
    if (fs.existsSync(plan)) fs.copyFileSync(plan, path.join(dir, `plan_v${v}.json`));
    fs.copyFileSync(path.join(dir, `output_v${v}.mp4`), out);
    const before = fs.statSync(out).mtimeMs;

    updateJob(jobId, { status: 'running' });
    advanceStage(jobId, 'planning');
    addLog(jobId, `— Revision for v${v + 1}: "${message}"`);

    try {
      const prompt = buildPrompt('revise.md', job, {
        VERSION: String(v),
        MESSAGE: message.replace(/\n+/g, ' '),
        HISTORY: history.length ? history.map((h) => `- v${h.version}: "${h.message}"`).join('\n') : '- (none)',
      });
      const res = await runClaude(jobId, prompt);
      const changed = fs.existsSync(out) && fs.statSync(out).mtimeMs > before;
      const duration = changed ? await probeDuration(out) : 0;
      if (!(duration > 0)) throw new Error(res.error || 'The AI did not produce a new version. Try rephrasing your request.');

      const version = v + 1;
      fs.copyFileSync(out, path.join(dir, `output_v${version}.mp4`));
      const reply = extractReply(res.result);
      fs.writeFileSync(path.join(dir, 'chat.json'), JSON.stringify([...history, { version, message, reply }], null, 2));
      addLog(jobId, `✓ Rendered v${version} (${duration.toFixed(1)}s)`);
      advanceStage(jobId, 'done');
      updateJob(jobId, { status: 'done', progress: 100, version, revisions: job.revisions + 1 });
      return { reply, version };
    } catch (err) {
      // Roll back to the last good version.
      if (fs.existsSync(path.join(dir, `plan_v${v}.json`))) fs.copyFileSync(path.join(dir, `plan_v${v}.json`), plan);
      fs.copyFileSync(path.join(dir, `output_v${v}.mp4`), out);
      addLog(jobId, `✕ Revision failed: ${err.message}`);
      updateJob(jobId, { status: 'done', stage: 'done', progress: 100 });
      throw err;
    }
  });
}

export { buildPrompt };
