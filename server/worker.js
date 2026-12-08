// Runs Claude Code headless (claude -p) inside a job folder and turns its output into status + log lines.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { config, PROMPTS_DIR, ROOT, ffPath } from './config.js';
import { recordCompletedEdit, getStylePrefs, addStylePrefs } from './users.js';
import { briefSection, styleMemorySection, cleanChecklist, cleanReview, cleanSkillReview } from './notes.js';
import { jobDir, getJob, updateJob, advanceStage, bumpProgress, addLog, OUTPUT_LENGTHS } from './jobs.js';
import { prepareMedia } from './media.js';
import { scanReference } from './refscan.js';
import { searchRequests, downloadSelections, sanitizeRequests, writeManifest, writeCredits, configuredSources } from './assets.js';
import { fallbackGraphic } from './graphics.js';
import { applyWatermark, cleanSource } from './watermark.js';
import { musicPromptText } from './music.js';
import * as A from './agents.js';
import { runTeamEdit } from './team.js';

// Only what the edit needs: ffmpeg/ffprobe (network-guarded, see server/bin), the local plan builder,
// a few harmless shell helpers, and file tools in the job folder. No web tools, no curl.
const ALLOWED_TOOLS = [
  'Bash(ffmpeg:*)',
  'Bash(ffprobe:*)',
  'Bash(koorpu-build:*)',
  'Bash(mkdir:*)',
  'Bash(ls:*)',
  // File tools are limited to the job folder (the agent's working directory). Glob/Grep are not pre-allowed:
  // inside the folder they need no permission, and anywhere else headless mode refuses them.
  'Read(./**)',
  'Edit(./**)', // Edit rules also cover Write
  'TodoWrite',
];
// The Critic only reads, looks at frames and writes its review.
const CRITIC_TOOLS = ['Bash(ffmpeg:*)', 'Bash(ffprobe:*)', 'Bash(mkdir:*)', 'Bash(ls:*)', 'Read(./**)', 'Edit(./brief_review.json)'];
const CRITIC_TIMEOUT_MS = 6 * 60 * 1000;
const SKILL_CRITIC_TOOLS = ['Bash(ffmpeg:*)', 'Bash(ffprobe:*)', 'Bash(mkdir:*)', 'Bash(ls:*)', 'Read(./**)', 'Edit(./skill_review.json)'];
const DISALLOWED_TOOLS = ['WebFetch', 'WebSearch', 'Task', 'NotebookEdit'];

// Upper bound of auto-progress inside each stage, so the bar keeps moving without jumping ahead.
const STAGE_CEILING = { queued: 3, preparing: 11, analysing_reference: 29, reading_footage: 47, planning: 61, fetching_assets: 69, rendering: 97 };

// ---------- simple one-at-a-time queue ----------
let chain = Promise.resolve();
export function enqueue(task) {
  const run = chain.then(task, task);
  chain = run.catch(() => {});
  return run;
}

// ---------- prompt ----------
/** {{STYLE_SOURCE}}: a reference video to analyse, or the user's Style Skill (style_profile.json already in the folder). */
function styleSourceText(job) {
  if (!job.skill) return 'A reference video (path above). Analyse it in Step A.';
  return [
    `The user chose their own Style Skill "${String(job.skill.name).replace(/[`"{}]/g, '')}" instead of a reference video. There is NO reference video.`,
    '`style_profile.json` is already in this folder: it was learned from their own example videos and brand kit.',
    'SKIP Step A (do not rewrite `style_profile.json`): Read it and follow it closely. Its brand colours, font, caption case',
    'and handle always win over your own taste. Then continue with Step B.',
  ].join('\n');
}

function buildPrompt(file, job, extra = {}) {
  let text = fs.readFileSync(path.join(PROMPTS_DIR, file), 'utf8');
  const vars = {
    FONT_FILE: ffPath(config.fontFile),
    REFERENCE: job.files.reference?.path || '(none: this edit uses the Style Skill in style_profile.json)',
    STYLE_SOURCE: styleSourceText(job),
    FOOTAGE_LIST: job.files.footage.map((f) => `- ${f.path}`).join('\n'),
    STYLE_MEMORY: styleMemorySection(job.owner ? getStylePrefs(job.owner) : []),
    // Background music the user chose (server/music.js); koorpu-build mixes it even if a custom prompt leaves this out.
    MUSIC: musicPromptText(job.id),
    ...extra,
  };
  let usedAny = false;
  for (const [k, v] of Object.entries(vars)) {
    if (k !== 'MUSIC' && text.includes(`{{${k}}}`)) usedAny = true;
    text = text.replaceAll(`{{${k}}}`, v);
  }
  // A custom prompt without placeholders still gets told where the files are.
  if (!usedAny) {
    text += `\n\n## Job files\nReference video: ${vars.REFERENCE}\nRaw footage:\n${vars.FOOTAGE_LIST}\n` +
      'Write plan.json and render output.mp4 in the current folder.\n';
  }
  // The user's editing note goes in last, fenced as untrusted data (see server/notes.js).
  const brief = briefSection(job.brief?.text || '');
  if (text.includes('{{USER_BRIEF}}')) text = text.replaceAll('{{USER_BRIEF}}', brief);
  else if (job.brief?.text) text += `\n\n## The user's notes\n${brief}\n`;
  return text;
}

// ---------- spawn claude ----------
// Environment variables the agent processes never see (only ANTHROPIC_API_KEY is passed through).
export const AGENT_HIDDEN_ENV = /SECRET|PASS(WORD)?$|_PASS|TOKEN|WEBHOOK|API_KEY|ACCESS_KEY|KEY_ID|CLIENT_ID|SMTP_|RAZORPAY|UPI_ID|ADMIN_EMAILS|PAYMENTS_EMAIL/i;

export function childEnv(extra = {}) {
  const env = { ...process.env };
  // Don't leak settings from any Claude Code session that started this server.
  for (const k of Object.keys(env)) if (k.startsWith('CLAUDE')) delete env[k];
  if (!env.ANTHROPIC_API_KEY) delete env.ANTHROPIC_API_KEY;
  // The agents only need the Anthropic key: never hand them the app's other secrets (email password, OAuth and
  // payment secrets, stock-media keys, the Sheet webhook, the session secret).
  for (const k of Object.keys(env)) if (k !== 'ANTHROPIC_API_KEY' && AGENT_HIDDEN_ENV.test(k)) delete env[k];
  if (config.gitBash) env.CLAUDE_CODE_GIT_BASH_PATH = config.gitBash;
  env.CLAUDE_CONFIG_DIR = config.claudeConfigDir;
  // Guarded ffmpeg/ffprobe and koorpu-build come first on the agent's PATH.
  const pathKey = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
  env[pathKey] = `${path.join(ROOT, 'server', 'bin')}${path.delimiter}${env[pathKey] || ''}`;
  env.KOORPU_FFMPEG = config.ffmpegPath;
  env.KOORPU_FFPROBE = config.ffprobePath;
  env.KOORPU_NODE = process.execPath.replace(/\\/g, '/');
  // Plain C:/... paths: Git Bash rewrites pre-escaped 'C\:/...' values as Unix path lists. build.js escapes them.
  // Plain C:/... paths: Git Bash rewrites pre-escaped "C\:/..." values as Unix path lists. build.js escapes them.
  env.KOORPU_FONT_FILE = String(config.fontFile).replace(/\\/g, '/');
  env.KOORPU_FONTS_DIR = String(config.fontsDir).replace(/\\/g, '/');
  return Object.assign(env, extra);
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
  if (/koorpu-build\s+--render/.test(cmd) || (/ffmpeg/.test(cmd) && /output\.mp4/.test(cmd))) return 'rendering';
  if (/transcript\//.test(file)) return 'reading_footage';
  if (/footage\//.test(cmd)) return 'reading_footage';
  if (/reference\./.test(cmd)) return 'analysing_reference';
  return null;
}

/**
 * Runs claude -p in the job folder. Resolves { ok, result, error }.
 */
export function runClaude(jobId, prompt, { resume, tools = ALLOWED_TOOLS, quiet = false, timeoutMs = config.jobTimeoutMs, cwd: workDir, log: logFn, agent = null, env: extraEnv = {} } = {}) {
  return new Promise((resolve) => {
    // Normally a job folder; Style Skill training passes its own folder and log (it is not a job).
    const cwd = workDir || jobDir(jobId);
    const log = logFn || ((line) => addLog(jobId, line));
    const args = [
      '-p',
      '--output-format', 'stream-json',
      '--verbose',
      '--allowedTools', ...tools,
      '--disallowedTools', ...DISALLOWED_TOOLS,
    ];
    if (config.claudeModel) args.push('--model', config.claudeModel);
    if (resume) args.push('--resume', resume); // continue the planning session (keeps its context)
    let sessionId = null;

    log('▸ Starting Claude Code…');
    let child;
    try {
      child = spawn(config.claudeBin, [...config.claudeBinArgs, ...args], { cwd, env: childEnv(extraEnv), windowsHide: true });
      claudeChildren.set(jobId, child);
    } catch (err) {
      return resolve({ ok: false, error: `Could not start Claude Code: ${err.message}` });
    }

    let finalResult = null;
    let finalError = null;
    let stderr = '';
    let buf = '';
    let settled = false;
    // Agent runs: every tool call goes into the job's trace (tool_use → running, tool_result → "Observed: …").
    const toolIds = new Map();

    const timer = setTimeout(() => {
      log(`✕ Timed out after ${timeoutMs / 60000} minutes.`);
      finalError = `The edit took longer than ${timeoutMs / 60000} minutes and was stopped.`;
      killTree(child);
    }, timeoutMs);

    const handleEvent = (evt) => {
      if (evt.session_id) sessionId = evt.session_id;
      if (evt.type === 'assistant') {
        for (const block of evt.message?.content || []) {
          if (block.type === 'text' && block.text) {
            if (!quiet) for (const m of block.text.matchAll(/STAGE:\s*([a-z_]+)/gi)) advanceStage(jobId, m[1].toLowerCase());
            block.text.split('\n').forEach((l) => log(l));
          } else if (block.type === 'tool_use') {
            log(summariseTool(block.name, block.input));
            if (agent && !workDir) toolIds.set(block.id, A.trace(jobId, { agent, tool: A.classifyTool(block.name, block.input), input: A.toolInputSummary(block.name, block.input), status: 'running' }));
            if (quiet) continue;
            const s = stageFromTool(block.name, block.input);
            if (s) advanceStage(jobId, s);
            const job = workDir ? null : getJob(jobId);
            if (job) bumpProgress(jobId, STAGE_CEILING[job.stage] ?? 97);
          }
        }
      } else if (evt.type === 'user') {
        for (const block of evt.message?.content || []) {
          if (block.type === 'tool_result' && toolIds.has(block.tool_use_id)) {
            A.traceEnd(jobId, toolIds.get(block.tool_use_id), { status: block.is_error ? 'error' : 'ok', output: `Observed: ${A.toolResultSummary(block.content)}` });
            toolIds.delete(block.tool_use_id);
          }
          if (block.type === 'tool_result' && block.is_error) {
            const msg = Array.isArray(block.content) ? block.content.map((c) => c.text || '').join(' ') : String(block.content || '');
            log(`  ! ${msg.replace(/\s+/g, ' ').slice(0, 300)}`);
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
          log(line);
        }
      }
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
      chunk.toString('utf8').split('\n').forEach((l) => log(l));
    });

    const finish = (code, err) => {
      if (settled) return;
      settled = true;
      if (claudeChildren.get(jobId) === child) claudeChildren.delete(jobId);
      clearTimeout(timer);
      for (const id of toolIds.values()) A.traceEnd(jobId, id, { status: 'error', output: 'Observed: no result (the agent stopped)' });
      toolIds.clear();
      if (err) return resolve({ ok: false, error: `Could not start Claude Code: ${err.message}` });
      if (/not logged in|please run \/login|invalid api key/i.test(stderr + (finalResult || ''))) {
        return resolve({ ok: false, error: 'Claude Code is not signed in. See the README to sign in.' });
      }
      if (code !== 0 && !finalError) finalError = `Claude Code exited with code ${code}. ${stderr.slice(-300)}`.trim();
      resolve({ ok: !finalError, result: finalResult, error: finalError, sessionId });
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

// ---------- prompt text for the job options ----------

export function outputLengthText(len) {
  const limit = OUTPUT_LENGTHS[len];
  if (!limit) {
    return 'Follow my footage (default): NO artificial limit. The length comes from the meaningful content of the raw footage ' +
      'after removing dead air, fillers, retakes and mistakes. Never shorten it to match the reference.';
  }
  const label = limit === 180 ? '3 minutes' : `${limit} seconds`;
  return `Up to ${label}: the final edit must be at most ${limit} seconds. If the cleaned-up footage is longer, keep the ` +
    'strongest moments (the hook, the key points, the call to action) in story order and drop weaker or repeated parts. ' +
    'If it is already shorter, do not pad it.';
}

export function assetModeText(allowInternet) {
  if (!allowInternet) {
    return 'NOT allowed. Do not write asset_requests.json. For B-roll slots use cutaways from the raw footage, punch-ins, ' +
      'or animated graphics (`broll.source.type`: "footage" or "graphic"). Complete Steps A-D and render.';
  }
  return [
    'Allowed WITH the user\'s approval. You still have NO internet access yourself; the server fetches approved files later.',
    '- In Step C, wherever the reference style calls for B-roll or an image that the raw footage cannot provide, add a request to',
    '  `asset_requests.json`: an array of `{ "id": "a1", "type": "image" | "video", "query": "short stock-search phrase",',
    '  "purpose": "why it helps, in plain words", "start_time": <output seconds>, "duration": <seconds> }`.',
    '  Use simple, literal search phrases ("man stretching at office desk"), at most 12 requests, only where they truly help.',
    '  Write `[]` if nothing is needed.',
    '- Also put those slots in `plan.json` `broll` with a fallback source (footage cutaway or graphic), so the plan works even with no assets.',
    '- Then STOP after Step C: do NOT render. Print `STAGE: awaiting_assets` and finish with one line saying how many assets you requested.',
  ].join('\n');
}

export function transcriptsText(index) {
  const lines = ['- `transcript/index.json`: duration, audio, word count and pause ranges for every file'];
  for (const it of index?.items || []) {
    if (it.text) lines.push(`- \`${it.text}\` (lines with times) and \`${it.words}\` (word times) for \`${it.file}\`${it.language ? `, language: ${it.language}` : ''}`);
    else lines.push(`- no transcript for \`${it.file}\`${it.hasAudio ? ' (speech model unavailable)' : ' (no audio track)'}`);
  }
  return lines.join('\n');
}

// ---------- the first edit ----------

const approvalTimers = new Map();

async function completeIfRendered(jobId, res) {
  if (await finishFirstEdit(jobId, { reviewNotes: true })) return true;
  const reason = res.error || 'The AI finished without producing output.mp4.';
  addLog(jobId, `✕ ${reason}`);
  updateJob(jobId, { status: 'error', error: reason });
  return false;
}

/** A first edit rendered output.mp4: keep v1, add the watermark (free edits), mark done, then the reviews. */
export async function finishFirstEdit(jobId, { reviewNotes = false } = {}) {
  const out = path.join(jobDir(jobId), 'output.mp4');
  const duration = fs.existsSync(out) ? await probeDuration(out) : 0;
  if (duration > 0) {
    // Keep each version so later revisions can be compared or rolled back.
    fs.copyFileSync(out, path.join(jobDir(jobId), 'output_v1.mp4'));
    addLog(jobId, `✓ Rendered output.mp4 (${duration.toFixed(1)}s)`);
    if (getJob(jobId)?.watermark) {
      try {
        addLog(jobId, '▸ Adding the AI Koorpu watermark (free edit)…');
        await applyWatermark(jobDir(jobId), 1);
      } catch (err) {
        addLog(jobId, `✕ ${err.message}`);
        updateJob(jobId, { status: 'error', error: 'The edit was made, but adding the watermark failed. Please try again.' });
        return false;
      }
    }
    advanceStage(jobId, 'done');
    const done = updateJob(jobId, { status: 'done', progress: 100, version: 1, error: null, outputSeconds: Math.round(duration * 10) / 10 });
    // A free edit is used up only when an edit actually succeeds.
    if (done?.owner) recordCompletedEdit(done.owner, jobId);
    if (reviewNotes) await reviewBrief(jobId);
    await reviewSkill(jobId);
    return true;
  }
  return false;
}

// ---------- editing notes: the Director's checklist and the Critic's review ----------

/** Reads (once) the checklist the Director wrote for the user's note, cleans it, and remembers style preferences. */
export function loadChecklist(jobId) {
  const job = getJob(jobId);
  if (!job?.brief?.text || job.brief.checklist) return;
  const file = path.join(jobDir(jobId), 'brief_checklist.json');
  let raw = null;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    raw = null;
  }
  const { items, stylePrefs } = cleanChecklist(raw);
  // Keep only the cleaned version on disk, so the Critic reads exactly what the user will see.
  try {
    fs.writeFileSync(file, JSON.stringify({ items }, null, 2));
  } catch {}
  if (job.owner && stylePrefs.length) addStylePrefs(job.owner, stylePrefs);
  updateJob(jobId, { brief: { ...job.brief, checklist: items } });
  addLog(jobId, items.length ? `▸ Your notes became ${items.length} request${items.length === 1 ? '' : 's'} to check.` : '  ! No checklist was written for your notes.');
}

/** The Critic: a short separate run that checks each request against the finished edit (Done / Partly / Not possible). */
async function reviewBrief(jobId) {
  loadChecklist(jobId);
  const job = getJob(jobId);
  const items = job?.brief?.checklist;
  if (!items?.length) return;
  const file = path.join(jobDir(jobId), 'brief_review.json');
  fs.rmSync(file, { force: true });
  updateJob(jobId, { brief: { ...job.brief, reviewing: true } });
  addLog(jobId, '▸ Checking your requests against the finished edit…');
  try {
    const prompt = buildPrompt('critic.md', job, {
      OUTPUT_SECONDS: String(job.outputSeconds ?? 'unknown'),
      OUTPUT_LENGTH: outputLengthText(job.options?.outputLength),
    });
    await runClaude(jobId, prompt, { tools: CRITIC_TOOLS, quiet: true, timeoutMs: CRITIC_TIMEOUT_MS, agent: 'critic' });
  } catch (err) {
    addLog(jobId, `  ! request check failed: ${err.message}`);
  }
  let raw = null;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    raw = null;
  }
  const review = cleanReview(raw, items);
  updateJob(jobId, { brief: { ...getJob(jobId).brief, review, reviewing: false } });
  const n = (s) => review.filter((r) => r.status === s).length;
  addLog(jobId, `✓ Requests checked: ${n('done')} done, ${n('partly')} partly, ${n('not_possible')} not possible${n('unchecked') ? `, ${n('unchecked')} not checked` : ''}.`);
}

/** Style Skill score: a short separate run that rates the finished edit against the skill (0–100 + aspects). */
async function reviewSkill(jobId) {
  const job = getJob(jobId);
  if (!job?.skill) return;
  const file = path.join(jobDir(jobId), 'skill_review.json');
  fs.rmSync(file, { force: true });
  // With the agent team this is the Critic's second turn; it is skipped when the budget is used up.
  if (job.team?.kind === 'edit') {
    const turn = A.takeTurn(jobId, 'critic');
    if (!turn.ok) {
      A.replan(jobId, `${turn.reason}: the Style Skill score was skipped.`);
      return;
    }
  }
  updateJob(jobId, { skill: { ...job.skill, reviewing: true, review: null } });
  addLog(jobId, `▸ Scoring the edit against your Style Skill "${job.skill.name}"…`);
  try {
    const prompt = fs.readFileSync(path.join(PROMPTS_DIR, 'skill-critic.md'), 'utf8')
      .replaceAll('{{SKILL_NAME}}', String(job.skill.name).replace(/[`"{}]/g, ''))
      .replaceAll('{{OUTPUT_SECONDS}}', String(job.outputSeconds ?? 'unknown'));
    await runClaude(jobId, prompt, { tools: SKILL_CRITIC_TOOLS, quiet: true, timeoutMs: CRITIC_TIMEOUT_MS, agent: 'critic' });
  } catch (err) {
    addLog(jobId, `  ! skill check failed: ${err.message}`);
  }
  let raw = null;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    raw = null;
  }
  const review = cleanSkillReview(raw);
  updateJob(jobId, { skill: { ...getJob(jobId).skill, review, reviewing: false }, ...(review.score != null ? { quality: { ...(getJob(jobId).quality || {}), score: review.score } } : {}) });
  addLog(jobId, review.score != null ? `✓ Style Skill score: ${review.score}/100.` : '  ! The Style Skill score could not be worked out.');
}

/**
 * Moves an MP4/MOV index (moov) to the front, without re-encoding, so the reference plays at once in the browser
 * even over a slow public link. Skips files that are already streamable; any problem leaves the file as it was.
 */
export function makeStreamable(dir, rel) {
  const file = path.join(dir, rel);
  if (!/\.(mp4|mov|m4v)$/i.test(rel) || !fs.existsSync(file)) return Promise.resolve();
  try {
    // Top-level boxes: if "moov" comes before "mdat" the file already streams.
    const fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(16);
    let pos = 0;
    const size = fs.fstatSync(fd).size;
    let order = '';
    for (let i = 0; i < 20 && pos + 8 <= size; i++) {
      fs.readSync(fd, head, 0, 16, pos);
      let len = head.readUInt32BE(0);
      const type = head.toString('latin1', 4, 8);
      if (len === 1) len = Number(head.readBigUInt64BE(8));
      if (type === 'moov' || type === 'mdat') {
        order = type;
        break;
      }
      if (len < 8) break;
      pos += len;
    }
    fs.closeSync(fd);
    if (order !== 'mdat') return Promise.resolve();
  } catch {
    return Promise.resolve();
  }
  const tmp = `${file}.faststart${path.extname(rel)}`;
  return new Promise((resolve) => {
    execFile(config.ffmpegPath, ['-v', 'error', '-y', '-i', file, '-map', '0', '-c', 'copy', '-movflags', '+faststart', tmp], { windowsHide: true, timeout: 120000 }, (err) => {
      try {
        if (!err && fs.statSync(tmp).size > 0) fs.renameSync(tmp, file);
        else fs.rmSync(tmp, { force: true });
      } catch {
        fs.rmSync(tmp, { force: true });
      }
      resolve();
    });
  });
}

/** Step 1: transcribe, analyse, plan (and render unless internet assets may be requested). */
export function startEdit(jobId) {
  // The agent team (default): the Director runs the steps and takes queue slots itself.
  if (config.agentMode === 'team') return runTeamEdit(jobId);
  return enqueue(async () => {
    const job = getJob(jobId);
    if (!job) return;
    if (retrying.has(jobId) && !controllers.has(jobId)) retrying.delete(jobId);
    const dir = jobDir(jobId);
    // A retry starts the notes' checklist and review afresh.
    updateJob(jobId, { status: 'running', assetSources: configuredSources(), ...(job.brief ? { brief: { text: job.brief.text, checklist: null, review: null } } : {}) });
    advanceStage(jobId, 'preparing');

    const controller = new AbortController();
    controllers.set(jobId, controller);
    try {
      if (job.files.reference) await makeStreamable(dir, job.files.reference.path);
      addLog(jobId, '▸ Preparing media (speech-to-text, pause detection, frame-by-frame reference scan)…');
      // The reference scan runs next to the speech-to-text; the editor reads its shot list and contact sheets in Step A.
      const scan = job.files.reference
        ? scanReference(dir, job.files.reference.path, (l) => addLog(jobId, l), { signal: controller.signal }).catch((err) => {
          if (!controller.signal.aborted) addLog(jobId, `  ! reference scan skipped: ${err.message}`);
          return null;
        })
        : Promise.resolve(null);
      const start = STAGES_START.preparing;
      const index = await prepareMedia(dir, job, (l) => addLog(jobId, l), {
        signal: controller.signal,
        // The bar moves with clips done (weighted by length) inside the "preparing" share of the scale.
        onProgress: (p) => updateJob(jobId, { prep: p, progress: Math.max(getJob(jobId)?.progress ?? 0, Math.round(start + p.fraction * (STAGE_CEILING.preparing - start))) }),
      }).catch((err) => {
        if (err.cancelled) throw err;
        addLog(jobId, `  ! media prep skipped: ${err.message}`);
        return null;
      });
      await scan;
      if (controller.signal.aborted) throw Object.assign(new Error('Cancelled'), { cancelled: true });
      updateJob(jobId, { prep: null });
      advanceStage(jobId, 'analysing_reference');

      const { allowInternet, outputLength } = job.options;
      const prompt = buildPrompt('edit.md', job, {
        OUTPUT_LENGTH: outputLengthText(outputLength),
        ASSET_MODE: assetModeText(allowInternet),
        TRANSCRIPTS: transcriptsText(index),
      });
      const res = await runClaude(jobId, prompt, { agent: 'editor' });
      if (controller.signal.aborted) throw Object.assign(new Error('Cancelled'), { cancelled: true });
      updateJob(jobId, { sessionId: res.sessionId || null });
      loadChecklist(jobId);

      if (!allowInternet) return completeIfRendered(jobId, res);

      // Internet allowed: the agent stopped after planning. Ask the user before fetching anything.
      if (!fs.existsSync(path.join(dir, 'plan.json'))) {
        return completeIfRendered(jobId, { error: res.error || 'The AI did not produce a plan.' });
      }
      let requests = [];
      try {
        requests = sanitizeRequests(JSON.parse(fs.readFileSync(path.join(dir, 'asset_requests.json'), 'utf8')));
      } catch {
        requests = [];
      }
      if (!requests.length) {
        addLog(jobId, '▸ No internet assets requested; finishing with your footage.');
        return finishEdit(jobId, { manifest: [], fallbacks: [] }, { inQueue: true });
      }
      // Search now (server side) so the user can choose between real thumbnails. Nothing full-size is downloaded yet.
      advanceStage(jobId, 'fetching_assets');
      addLog(jobId, `▸ ${requests.length} asset${requests.length === 1 ? '' : 's'} requested. Searching ${configuredSources().join(', ')}…`);
      const options = await searchRequests(dir, requests, {
        log: (l) => {
          addLog(jobId, l);
          bumpProgress(jobId, STAGE_CEILING.fetching_assets);
        },
      }).catch((err) => {
        addLog(jobId, `  ! search failed: ${err.message}`);
        return requests.map((request) => ({ request, candidates: [] }));
      });
      const deadline = Date.now() + config.approvalTimeoutMs;
      addLog(jobId, '▸ Waiting for your approval…');
      updateJob(jobId, { status: 'awaiting_approval', assetRequests: requests, assetOptions: options, approvalDeadline: deadline });
      approvalTimers.set(jobId, setTimeout(() => {
        addLog(jobId, '▸ No answer within 10 minutes; editing without internet assets.');
        answerApproval(jobId, false);
      }, config.approvalTimeoutMs));
    } catch (err) {
      if (err.cancelled) {
        addLog(jobId, '✕ Cancelled.');
        if (!retrying.has(jobId)) updateJob(jobId, { status: 'error', error: 'Cancelled. Press Retry to start again (finished clips are not transcribed twice).', cancelled: true, prep: null });
      } else {
        addLog(jobId, `✕ ${err.message}`);
        updateJob(jobId, { status: 'error', error: err.message, prep: null });
      }
    } finally {
      controllers.delete(jobId);
    }
  });
}

// ---------- cancel / retry ----------
export const controllers = new Map(); // jobId → AbortController of the running first edit
const STAGES_START = { preparing: 4 };
const claudeChildren = new Map(); // jobId → running Claude Code process
export const retrying = new Set(); // jobs whose cancelled run must not overwrite the queued retry

/** Stops a running first edit (speech-to-text or Claude). Returns false if there is nothing to stop. */
export function cancelJob(jobId) {
  const c = controllers.get(jobId);
  if (!c) return false;
  addLog(jobId, '▸ Cancelling…');
  c.abort();
  A.cancelWait(jobId);
  const child = claudeChildren.get(jobId);
  if (child) killTree(child);
  return true;
}

/**
 * Starts a failed or stuck first edit again in the same folder (uploads and cached transcripts are kept).
 * A running job is cancelled first; the new run waits in the queue behind it.
 */
export function retryJob(jobId) {
  const job = getJob(jobId);
  if (!job || job.version) return false; // only first edits that never finished
  // Failed jobs, or a first edit that is running right now (stuck); never a job still waiting in the queue.
  if (!(job.status === 'error' || (['running', 'awaiting_approval'].includes(job.status) && controllers.has(jobId)))) return false;
  if (cancelJob(jobId)) retrying.add(jobId);
  const stale = ['output.mp4', 'plan.json', 'asset_requests.json', 'story_outline.json', 'graphics_plan.json', 'sound_plan.json', 'quality_report.json', 'fix_report.json', 'brief_review.json'];
  for (const f of stale) fs.rmSync(path.join(jobDir(jobId), f), { force: true });
  updateJob(jobId, { status: 'queued', stage: 'queued', progress: 2, error: null, cancelled: false, sessionId: null, prep: null, pending: null, quality: null });
  addLog(jobId, '▸ Retrying…');
  startEdit(jobId);
  return true;
}

/**
 * The user's answer on the approval card (or the 10-minute timeout).
 * selections: { [requestId]: { candidate: n } | { url } | 'skip' }. Returns false if the job isn't waiting.
 */
export function answerApproval(jobId, approve, selections = {}) {
  const job = getJob(jobId);
  if (!job || job.status !== 'awaiting_approval') return false;
  // Agent team: the Director is waiting for this answer.
  if (A.waitingFor(jobId) === 'asset_download') {
    const chosen = Object.values(selections || {}).filter((s) => s && s !== 'skip').length;
    return A.answerWait(jobId, 'asset_download', { approve: Boolean(approve), selections, summary: approve ? `approved, ${chosen} chosen` : 'skipped' });
  }
  if (A.waitingFor(jobId)) return false;
  clearTimeout(approvalTimers.get(jobId));
  approvalTimers.delete(jobId);
  const options = job.assetOptions || (job.assetRequests || []).map((request) => ({ request, candidates: [] }));
  updateJob(jobId, { status: 'queued', approvalDeadline: null });
  enqueue(async () => {
    const dir = jobDir(jobId);
    let result;
    if (approve) {
      updateJob(jobId, { status: 'running' });
      const chosen = Object.values(selections).filter((s) => s && s !== 'skip').length;
      addLog(jobId, `▸ Approved. Downloading ${chosen} chosen asset${chosen === 1 ? '' : 's'}…`);
      result = await downloadSelections(dir, options, selections, {
        log: (l) => {
          addLog(jobId, l);
          bumpProgress(jobId, STAGE_CEILING.fetching_assets);
        },
      }).catch((err) => {
        addLog(jobId, `  ! downloads failed: ${err.message}`);
        return null;
      });
    } else {
      addLog(jobId, '▸ Skipped internet assets; using generated graphics for those moments.');
    }
    if (!result) {
      writeManifest(dir, []);
      writeCredits(dir, []);
      result = { manifest: [], fallbacks: options.map(({ request }, i) => ({ id: request.id, start_time: request.start_time, duration: request.duration, source: fallbackGraphic(request, i) })) };
    }
    await finishEdit(jobId, result, { inQueue: true });
  });
  return true;
}

/** Step 2 (internet mode): use the approved assets, then render. Never fails because of assets. */
async function finishEdit(jobId, { manifest, fallbacks }, { inQueue } = {}) {
  const run = async () => {
    const job = getJob(jobId);
    const dir = jobDir(jobId);
    writeManifest(dir, manifest);
    if (!fs.existsSync(path.join(dir, 'credits.txt'))) writeCredits(dir, manifest);
    updateJob(jobId, { status: 'running', assets: manifest, assetRequests: [], assetOptions: null });
    advanceStage(jobId, 'rendering');
    const parts = [];
    parts.push(manifest.length
      ? `${manifest.length} approved asset(s) are available (use ONLY these files):\n${manifest.map((m) => `- ${m.id} (${m.type}): ${m.file}, for "${m.purpose || m.query}" at ~${m.start_time}s for ${m.duration}s`).join('\n')}`
      : 'No downloaded assets are available (the user skipped, or nothing usable was found).');
    if (fallbacks.length) {
      parts.push(`These requested slots have no file. Fill each with this generated graphic as its broll source, exactly as given (keep the timing; plan.graphics sets its colours):\n${fallbacks
        .map((f) => `- ${f.id} at ~${f.start_time}s for ${f.duration}s: ${JSON.stringify(f.source)}`).join('\n')}`);
    }
    const summary = parts.join('\n\n');
    const prompt = buildPrompt('finish.md', job, { ASSET_SUMMARY: summary });
    let res = await runClaude(jobId, prompt, { resume: job.sessionId });
    if (!res.ok && job.sessionId && !fs.existsSync(path.join(dir, 'output.mp4'))) {
      addLog(jobId, '  ! could not resume the planning session; continuing in a fresh one');
      res = await runClaude(jobId, prompt);
    }
    return completeIfRendered(jobId, res);
  };
  return inQueue ? run() : enqueue(run);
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
    // Start from the unmarked render, so a free edit's watermark never stacks.
    fs.copyFileSync(cleanSource(dir, v), out);
    const before = fs.statSync(out).mtimeMs;

    updateJob(jobId, { status: 'running' });
    advanceStage(jobId, 'planning');
    addLog(jobId, `— Revision for v${v + 1}: "${message}"`);
    // The revision is a short run of its own: one Editor turn from a fresh budget, traced like the first edit.
    A.startRun(jobId, 'revision', [{ id: 'revise', title: `Change the edit as you asked (v${v + 1})`, agent: 'editor' }]);
    const turn = A.takeTurn(jobId, 'editor');
    A.setStep(jobId, 'revise', { status: 'running' });
    A.trace(jobId, { agent: 'editor', kind: 'turn', tool: `Editor · turn ${turn.turn || 1}/${config.agents.maxTurns}`, input: 'revise.md (your chat message is passed as untrusted data)', output: `Allowed tools: ${ALLOWED_TOOLS.join(', ')}`, status: 'ok' });

    try {
      const prompt = buildPrompt('revise.md', job, {
        VERSION: String(v),
        MESSAGE: message.replace(/\n+/g, ' '),
        HISTORY: history.length ? history.map((h) => `- v${h.version}: "${h.message}"`).join('\n') : '- (none)',
      });
      const res = await runClaude(jobId, prompt, { agent: 'editor' });
      const changed = fs.existsSync(out) && fs.statSync(out).mtimeMs > before;
      const duration = changed ? await probeDuration(out) : 0;
      if (!(duration > 0)) throw new Error(res.error || 'The AI did not produce a new version. Try rephrasing your request.');

      const version = v + 1;
      fs.copyFileSync(out, path.join(dir, `output_v${version}.mp4`));
      if (job.watermark) {
        addLog(jobId, '▸ Adding the AI Koorpu watermark (free edit)…');
        await applyWatermark(dir, version);
      }
      const reply = extractReply(res.result);
      fs.writeFileSync(path.join(dir, 'chat.json'), JSON.stringify([...history, { version, message, reply }], null, 2));
      addLog(jobId, `✓ Rendered v${version} (${duration.toFixed(1)}s)`);
      A.setStep(jobId, 'revise', { status: 'done', note: `v${version}, ${duration.toFixed(1)} s` });
      A.recordOutput(jobId, 'plan', `v${version}: ${reply.slice(0, 200)}`);
      advanceStage(jobId, 'done');
      updateJob(jobId, { status: 'done', progress: 100, version, revisions: job.revisions + 1 });
      return { reply, version };
    } catch (err) {
      // Roll back to the last good version.
      if (fs.existsSync(path.join(dir, `plan_v${v}.json`))) fs.copyFileSync(path.join(dir, `plan_v${v}.json`), plan);
      fs.copyFileSync(cleanSource(dir, v), out);
      addLog(jobId, `✕ Revision failed: ${err.message}`);
      A.setStep(jobId, 'revise', { status: 'failed', note: String(err.message).slice(0, 160) });
      updateJob(jobId, { status: 'done', stage: 'done', progress: 100 });
      throw err;
    }
  });
}

export { buildPrompt };
