// The Director: runs a first edit with the agent team (see server/agents.js for the roles).
//
//   prep (tools) → [Needs your input: transcript] → Style Analyst → Story Editor → Graphics Designer ∥ Sound Designer
//   → [Approval: internet assets] → Editor (plan.json) → [Approval: review the plan] → render (tools, fallbacks)
//   → Critic (quality report) → Editor final fix (max 1 pass) → render → done
//
// Each agent is its own Claude Code run with its own prompt (prompts/agent-*.md), its own tool allow-list (it may write
// only its own output file) and one turn from the budget. When an agent fails, the Director replans: one more try if
// the budget allows, then a safe default so the edit still finishes. Every tool call is in the trace.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { config, ROOT } from './config.js';
import { getJob, updateJob, addLog, advanceStage, jobDir } from './jobs.js';
import * as A from './agents.js';
import {
  runClaude, buildPrompt, enqueue, probeDuration, outputLengthText, assetModeText, transcriptsText, makeStreamable,
  loadChecklist, finishFirstEdit, childEnv, controllers, retrying,
} from './worker.js';
import { briefSection, cleanReview } from './notes.js';
import { prepareMedia } from './media.js';
import { scanReference } from './refscan.js';
import { searchRequests, downloadSelections, sanitizeRequests, writeManifest, writeCredits, configuredSources } from './assets.js';
import { fallbackGraphic } from './graphics.js';

const BASE = ['Bash(mkdir:*)', 'Bash(ls:*)', 'Read(./**)', 'TodoWrite'];
const FF = ['Bash(ffmpeg:*)', 'Bash(ffprobe:*)'];
/** Tool allow-lists: each agent may write only its own outputs. No web tools for anyone (see worker.js). */
export const AGENT_TOOLS = {
  style: [...BASE, ...FF, 'Edit(./style_profile.json)', 'Edit(./ref_breakdown.json)'],
  story: [...BASE, ...FF, 'Edit(./story_outline.json)', 'Edit(./brief_checklist.json)', 'Edit(./transcript/**)'],
  graphics: (internet) => [...BASE, ...FF, 'Edit(./graphics_plan.json)', ...(internet ? ['Edit(./asset_requests.json)'] : [])],
  sound: ['Bash(ls:*)', 'Read(./**)', ...FF, 'Edit(./sound_plan.json)'],
  editor: [...BASE, 'Bash(koorpu-build:*)', 'Bash(ffprobe:*)', 'Edit(./plan.json)', 'Edit(./transcript/**)'],
  fix: [...BASE, 'Bash(koorpu-build:*)', 'Bash(ffprobe:*)', 'Edit(./plan.json)', 'Edit(./fix_report.json)'],
  critic: [...BASE, ...FF, 'Edit(./quality_report.json)', 'Edit(./brief_review.json)'],
};
const AGENT_TIMEOUT_MS = { style: 8, story: 8, graphics: 7, sound: 5, editor: 10, fix: 7, critic: 6 };
const minutes = (key) => Math.min(config.jobTimeoutMs, (AGENT_TIMEOUT_MS[key] || 8) * 60000);

const cancelled = () => Object.assign(new Error('Cancelled'), { cancelled: true });
const readJson = (dir, f) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  } catch {
    return null;
  }
};
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// ---------- output checks + human summaries ----------
const CHECKS = {
  style: (j) => (isObj(j) ? `${j.aspect || '?'} · shots ~${j.cutRhythm?.avgShotSeconds ?? '?'} s · captions ${j.captions?.style || j.captions?.font || 'standard'}${Array.isArray(j.signatureMoves) ? ` · ${plural(j.signatureMoves.length, 'signature move')}` : ''}` : null),
  story: (j) => (isObj(j) && Array.isArray(j.beats) && j.beats.length ? `${plural(j.beats.length, 'beat')} · ~${Math.round(Number(j.estimatedSeconds) || 0)} s · hook: “${String(j.hook?.text || j.beats[0]?.text || '').slice(0, 80)}”` : null),
  graphics: (j) => (isObj(j) ? `captions ${j.captions?.style || 'standard'} · ${plural((j.looks || []).length, 'look')} · ${plural((j.broll || []).length, 'B-roll item')} · ${plural((j.overlays || []).length, 'overlay')}${(j.graphicShots || []).length ? ` · ${plural(j.graphicShots.length, 'graphic shot')}` : ''}` : null),
  sound: (j) => (isObj(j) ? `${j.lufs ?? -14} LUFS · music ${j.music === 'none' || !j.music ? 'none' : `at ${Math.round((Number(j.music.volume) || 0.18) * 100)}%${j.music.duck !== false ? ', ducked' : ''}`} · ${plural((j.sfx || []).length, 'sound effect')}` : null),
  plan: (j) => (isObj(j) && Array.isArray(j.segments) && j.segments.length ? `${plural(j.segments.length, 'segment')} · ${plural((j.broll || []).length, 'B-roll item')} · ${plural((j.sfx || []).length, 'sound effect')} · captions ${j.captions?.enabled === false ? 'off' : j.captions?.style || 'on'}` : null),
};

// ---------- defaults the Director uses when an agent fails twice ----------
function defaultStyle(dir) {
  const scan = readJson(dir, 'ref/shots.json');
  const w = scan?.width || 1080;
  const h = scan?.height || 1920;
  return {
    aspect: w > h ? '16:9' : w === h ? '1:1' : '9:16', width: w > h ? 1920 : w === h ? 1080 : 1080, height: w > h ? 1080 : w === h ? 1080 : 1920, fps: 30,
    cutRhythm: { avgShotSeconds: scan?.avgShot || 2, pattern: 'a cut on every new sentence' },
    captions: { style: 'standard', font: 'Arial Black', wordsPerCaption: 2, case: 'upper', colors: { primary: '#FFFFFF', highlight: '#FFE14D', outline: '#000000' } },
    loudnessLUFS: -14, source: 'Director default (from the frame scan)',
  };
}
const defaultGraphics = () => ({
  captions: { enabled: true, font: 'Arial Black', size: 84, primary: '#FFFFFF', highlight: '#FFE14D', outline: '#000000', position: 'bottom', wordsPerCaption: 2, case: 'upper', animation: 'pop', highlightMode: 'active-word' },
  looks: [], overlays: [], broll: [], graphicShots: [], theme: { background: '#0B1220', accent: '#FFE14D', color: '#FFFFFF' }, notes: 'Director default',
});
const defaultSound = (jobId) => ({
  lufs: -14, music: readJson(jobDir(jobId), 'music/selection.json')?.file ? { volume: 0.18, start: 0, fadeIn: 1, fadeOut: 2, duck: true, alignBeats: true } : 'none', sfx: [], notes: 'Director default',
});

/**
 * Runs one agent step: a turn from the budget, the agent's own Claude run, a check of its output. On failure the
 * Director replans (one more turn if the budget allows), then uses `fallback` (writes a default and returns its
 * summary) or gives up. Returns { ok, summary, fallback, budget }.
 */
async function agentStep(jobId, step, { agent, prompt, extra = {}, tools, file, check, fallback, outputKey, signal, label }) {
  // Fix turns change the existing plan.json; every other agent starts from an empty output file.
  const fresh = prompt !== 'agent-fix.md';
  const dir = jobDir(jobId);
  const name = A.AGENTS[agent].name;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const turn = A.takeTurn(jobId, agent);
    if (!turn.ok) {
      if (fallback) {
        const summary = fallback();
        A.replan(jobId, `${turn.reason}: ${name} skipped, Director used a default.`);
        A.setStep(jobId, step, { status: 'skipped', note: turn.reason });
        if (outputKey) A.recordOutput(jobId, outputKey, `${summary} (default: ${turn.reason})`);
        return { ok: true, fallback: true, budget: true, summary };
      }
      return { ok: false, budget: true, reason: turn.reason };
    }
    A.setStep(jobId, step, { status: 'running', note: attempt > 1 ? 'second try' : '' });
    A.trace(jobId, { agent, kind: 'turn', tool: `${name} · turn ${turn.turn}/${getJob(jobId).team.turns.max}`, input: `${label} (${prompt})`, output: `Allowed tools: ${tools.join(', ')}`, status: 'ok' });
    addLog(jobId, `▸ ${name}: ${label}${attempt > 1 ? ' (second try)' : ''}…`);
    if (file && fresh) fs.rmSync(path.join(dir, file), { force: true });
    const res = await runClaude(jobId, buildPrompt(prompt, getJob(jobId), extra), { tools, quiet: true, agent, timeoutMs: minutes(agent === 'editor' && prompt === 'agent-fix.md' ? 'fix' : agent), env: agent === 'editor' ? { KOORPU_NO_RENDER: '1' } : {} });
    if (signal?.aborted) throw cancelled();
    const summary = file ? check(readJson(dir, file)) : check(null);
    if (summary) {
      A.setStep(jobId, step, { status: 'done', note: '' });
      if (outputKey) A.recordOutput(jobId, outputKey, summary);
      addLog(jobId, `✓ ${name}: ${summary}`);
      return { ok: true, summary, res };
    }
    const why = res.error ? String(res.error).replace(/\s+/g, ' ').slice(0, 160) : `${file || 'its output'} was missing or invalid`;
    addLog(jobId, `  ! ${name} did not finish: ${why}`);
    if (attempt === 1) {
      const t = getJob(jobId).team.turns;
      const canRetry = t.used < t.max && (t.perAgent[agent] || 0) < t.perAgentMax;
      if (canRetry) {
        A.replan(jobId, `${name} did not produce ${file || 'a result'} (${why}). Asking it once more.`);
        continue;
      }
    }
    if (fallback) {
      const summary2 = fallback();
      A.replan(jobId, `${name} failed (${why}). Director used a safe default so the edit can continue.`);
      A.setStep(jobId, step, { status: 'failed', note: `default used: ${why}` });
      if (outputKey) A.recordOutput(jobId, outputKey, `${summary2} (Director default)`);
      return { ok: true, fallback: true, summary: summary2 };
    }
    A.setStep(jobId, step, { status: 'failed', note: why });
    return { ok: false, reason: why };
  }
  return { ok: false, reason: 'no attempts left' };
}

// ---------- the renderer (a server tool with retries and fallbacks) ----------
function runBuild(dir, extraArgs, signal) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'server', 'tools', 'build.js'), '--render', ...extraArgs], { cwd: dir, env: childEnv(), windowsHide: true, signal });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve({ out, err }) : reject(new Error((err.split('\n').filter((l) => /koorpu-build|error|Error/.test(l)).pop() || err.trim().split('\n').pop() || `exit ${code}`).slice(0, 300)))));
  });
}

async function renderVideo(jobId, signal, label = 'Render the video') {
  const dir = jobDir(jobId);
  const out = path.join(dir, 'output.mp4');
  const attempt = (args) => async () => {
    fs.rmSync(out, { force: true });
    const r = await runBuild(dir, args, signal);
    for (const line of r.out.split('\n').filter((l) => l.startsWith('fallback:'))) {
      A.trace(jobId, { agent: 'director', kind: 'fallback', tool: 'graphics fallback', input: 'Graphics Engine', output: line.replace(/^fallback:\s*/, ''), status: 'ok' });
    }
    const duration = await probeDuration(out);
    if (!(duration > 0)) throw new Error('the render produced no playable output.mp4');
    const size = /Output: (\d+x\d+)/.exec(r.out)?.[1] || '';
    return { duration, size, captions: /Captions: (\d+)/.exec(r.out)?.[1] || '0' };
  };
  return A.tool(jobId, { agent: 'director', tool: 'renderer (koorpu-build --render)', input: label }, attempt([]), {
    retries: 2,
    signal,
    fallbacks: [attempt(['--simple-graphics']), attempt(['--simple-graphics', '--scale', '0.5'])],
    describe: ['retry with simpler graphics', 'retry at lower resolution (half size)'],
    observe: (r) => `output.mp4 ${r.size}, ${r.duration.toFixed(1)} s, ${r.captions} caption events`,
  });
}

// ---------- "Needs your input": low-confidence speech recognition ----------
function parseLines(text) {
  return String(text || '').split(/\r?\n/).map((l) => /^\[(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)\]\s*(.*)$/.exec(l)).filter(Boolean)
    .map((m) => ({ s: Number(m[1]), e: Number(m[2]), text: m[3] })).slice(0, 400);
}

export function lowConfidenceClips(dir, index) {
  const below = config.agents.transcriptConfirmBelow;
  return (index?.items || [])
    .filter((it) => it.role === 'footage' && it.text && it.quality != null && it.quality < below && it.wordCount > 0)
    .map((it) => ({ file: it.file, name: path.basename(it.file), quality: Math.round(it.quality * 100) / 100, englishFallback: Boolean(it.englishFallback), lines: parseLines(fs.readFileSync(path.join(dir, it.text), 'utf8')) }))
    .slice(0, 5);
}

/** Applies the user's corrected lines: new words spread evenly over each line's time span (the original is kept). */
export function applyTranscriptEdits(dir, index, edits = {}) {
  let changed = 0;
  for (const it of index?.items || []) {
    const lines = edits[it.file];
    if (!Array.isArray(lines) || !it.words) continue;
    const jsonFile = path.join(dir, it.words);
    const data = readJson(dir, it.words);
    if (!data?.words) continue;
    const orig = parseLines(fs.readFileSync(path.join(dir, it.text), 'utf8'));
    let words = data.words.slice();
    for (const edit of lines.slice(0, 400)) {
      const line = orig.find((l) => Math.abs(l.s - Number(edit.s)) < 0.01);
      const text = String(edit.text ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 300);
      if (!line || text === line.text) continue;
      const parts = text.split(/\s+/).filter(Boolean);
      const span = Math.max(0.01, line.e - line.s);
      const fresh = parts.map((w, i) => ({ s: Math.round((line.s + (span * i) / parts.length) * 1000) / 1000, e: Math.round((line.s + (span * (i + 1)) / parts.length) * 1000) / 1000, w }));
      words = [...words.filter((w) => w.s < line.s - 0.001 || w.s > line.e + 0.001), ...fresh].sort((a, b) => a.s - b.s);
      changed++;
    }
    if (!changed) continue;
    if (!fs.existsSync(`${jsonFile}.orig`)) fs.copyFileSync(jsonFile, `${jsonFile}.orig`);
    fs.writeFileSync(jsonFile, JSON.stringify({ ...data, words, confirmedByUser: true }));
    const out = [];
    let cur = null;
    for (const wd of words) {
      if (!cur || wd.s - cur.e > 0.6 || cur.text.length > 90) {
        if (cur) out.push(cur);
        cur = { s: wd.s, e: wd.e, text: wd.w };
      } else {
        cur.e = wd.e;
        cur.text += ` ${wd.w}`;
      }
    }
    if (cur) out.push(cur);
    fs.writeFileSync(path.join(dir, it.text), out.map((l) => `[${l.s.toFixed(2)}-${l.e.toFixed(2)}] ${l.text}`).join('\n'));
  }
  return changed;
}

// ---------- plan review ----------
export function planSummary(dir) {
  const plan = readJson(dir, 'plan.json') || {};
  const tl = readJson(dir, 'timeline.json');
  const segs = Array.isArray(plan.segments) ? plan.segments : [];
  const looks = segs.filter((s) => s.look || s.flashIn).length;
  const seconds = tl?.total ?? segs.reduce((n, s) => n + (s.graphic && !s.clip ? Number(s.duration) || 2 : Math.max(0, (Number(s.out) || 0) - (Number(s.in) || 0))), 0);
  return {
    seconds: Math.round(seconds * 10) / 10,
    size: `${plan.width || 1080}×${plan.height || 1920}`,
    segments: segs.length,
    looks,
    captions: plan.captions?.enabled === false ? 'off' : `${plan.captions?.style || 'standard'}${plan.captions?.highlight ? `, highlight ${plan.captions.highlight}` : ''}`,
    broll: (plan.broll || []).length,
    graphics: (plan.broll || []).filter((b) => b.source?.type === 'graphic').length + segs.filter((s) => s.graphic && !s.clip).length,
    overlays: (plan.overlays || []).map((o) => String(o.text || '').slice(0, 40)).filter(Boolean),
    sfx: (plan.sfx || []).length,
    music: plan.audio?.music === 'none' || !plan.audio?.music ? 'none' : `volume ${Math.round((Number(plan.audio.music.volume) || 0.18) * 100)}%`,
    opening: segs.slice(0, 3).map((s) => String(s.note || (s.graphic ? 'graphic shot' : `${path.basename(String(s.clip || ''))} ${s.in}-${s.out}s`)).slice(0, 60)),
    notes: String(plan.notes || '').slice(0, 400),
  };
}

// ---------- the run ----------

/** Runs the whole first edit with the agent team. Pauses for the user release the editing queue. */
export async function runTeamEdit(jobId) {
  const job0 = getJob(jobId);
  if (!job0) return;
  const dir = jobDir(jobId);
  const { allowInternet, outputLength, reviewPlan } = job0.options;
  const steps = [
    { id: 'prep', title: 'Prepare media: speech-to-text, pauses, frame-by-frame reference scan', agent: 'director' },
    { id: 'style', title: job0.skill ? `Use your Style Skill “${job0.skill.name}” as the style profile` : 'Study the reference shot by shot → style profile', agent: 'style', output: 'style' },
    { id: 'story', title: 'Pick the hook, cuts and order → story outline', agent: 'story', output: 'story' },
    { id: 'graphics', title: 'Design captions, looks, overlays and graphics → graphics plan', agent: 'graphics', output: 'graphics' },
    { id: 'sound', title: 'Plan music level, sound effects and loudness → sound plan', agent: 'sound', output: 'sound' },
    ...(allowInternet ? [{ id: 'assets', title: 'Find internet B-roll (needs your approval)', agent: 'director' }] : []),
    { id: 'assemble', title: 'Assemble every agent’s work into one edit plan', agent: 'editor', output: 'plan' },
    ...(reviewPlan ? [{ id: 'review', title: 'Your review of the plan before rendering', agent: 'user' }] : []),
    { id: 'render', title: 'Render the video (retries, simpler graphics or lower resolution if needed)', agent: 'director' },
    { id: 'critic', title: 'Check the video against the reference and your notes → quality report', agent: 'critic', output: 'quality' },
    { id: 'fix', title: `Final fix from the Critic’s report (at most ${A.limits().fixPasses} pass)`, agent: 'editor', output: 'fix' },
  ];
  A.startRun(jobId, 'edit', steps);
  const controller = new AbortController();
  controllers.set(jobId, controller);
  const signal = controller.signal;
  const check = () => {
    if (signal.aborted) throw cancelled();
  };
  let index = null;
  let assetSummary = 'No internet assets: use footage cutaways and graphics only.';

  try {
    // ---- 1. Media prep (server tools) ----
    await enqueue(async () => {
      check();
      retrying.delete(jobId); // an earlier cancelled run has finished by now
      updateJob(jobId, { status: 'running', assetSources: configuredSources(), ...(job0.brief ? { brief: { text: job0.brief.text, checklist: null, review: null } } : {}), quality: null });
      advanceStage(jobId, 'preparing');
      A.setStep(jobId, 'prep', { status: 'running' });
      if (job0.files.reference) await makeStreamable(dir, job0.files.reference.path);
      addLog(jobId, '▸ Director: preparing media (speech-to-text, pause detection, frame-by-frame reference scan)…');
      const scan = job0.files.reference
        ? A.tool(jobId, { tool: 'scene detection (frame-by-frame scan)', input: job0.files.reference.path }, () => scanReference(dir, job0.files.reference.path, (l) => addLog(jobId, l), { signal }), {
          signal,
          observe: (r) => `${plural(r.shots.length, 'shot')}, ${plural(r.sheets.length, 'contact sheet')}; looks: ${[...new Set(r.shots.flatMap((s) => s.tags))].join(', ') || 'normal colour'}`,
        }).catch((err) => {
          if (err.cancelled) throw err;
          addLog(jobId, `  ! reference scan skipped: ${err.message}`);
          return null;
        })
        : Promise.resolve(null);
      index = await A.tool(jobId, { tool: 'Whisper transcription + pause detection', input: `${plural(job0.files.footage.length + (job0.files.reference ? 1 : 0), 'file')}` }, () => prepareMedia(dir, job0, (l) => addLog(jobId, l), {
        signal,
        onProgress: (p) => updateJob(jobId, { prep: p, progress: Math.max(getJob(jobId)?.progress ?? 0, Math.round(4 + p.fraction * 7)) }),
        onTool: (e) => A.trace(jobId, { agent: 'director', ...e }),
      }), {
        retries: 1,
        signal,
        observe: (ix) => (ix.items || []).map((it) => `${path.basename(it.file)}: ${it.wordCount || 0} words${it.quality != null ? `, confidence ${Math.round(it.quality * 100)}%` : ''}`).join(' · ').slice(0, 600),
      }).catch((err) => {
        if (err.cancelled) throw err;
        addLog(jobId, `  ! media prep skipped: ${err.message}`);
        return null;
      });
      await scan;
      check();
      updateJob(jobId, { prep: null });
      A.setStep(jobId, 'prep', { status: 'done' });
    });

    // ---- 1b. Low-confidence transcript → Needs your input ----
    const low = lowConfidenceClips(dir, index);
    if (low.length) {
      A.addStep(jobId, { id: 'confirm', title: 'Needs your input: confirm the transcript (low speech-recognition confidence)', agent: 'user' }, 'prep');
      A.setStep(jobId, 'confirm', { status: 'running' });
      addLog(jobId, `▸ Needs your input: speech recognition is unsure about ${plural(low.length, 'clip')}.`);
      const answer = await A.waitForUser(jobId, 'transcript_confirm', { clips: low }, { onTimeout: { decision: 'keep', summary: 'no answer: kept the transcript as it is' } });
      check();
      if (answer?.cancelled) throw cancelled();
      const changed = answer?.decision === 'confirm' ? applyTranscriptEdits(dir, index, answer.edits || {}) : 0;
      A.logApproval({ jobId, action: 'transcript_confirm', decision: answer?.decision === 'confirm' ? `confirmed (${plural(changed, 'line')} corrected)` : 'kept as is' });
      A.setStep(jobId, 'confirm', { status: 'done', note: changed ? `${plural(changed, 'line')} corrected by you` : 'kept as it is' });
    }

    // ---- 2. Style, story, graphics ∥ sound ----
    await enqueue(async () => {
      check();
      advanceStage(jobId, 'analysing_reference');
      if (job0.skill) {
        A.setStep(jobId, 'style', { status: 'done', note: 'from your Style Skill' });
        A.recordOutput(jobId, 'style', `${CHECKS.style(readJson(dir, 'style_profile.json')) || 'Style Skill profile'} (trained earlier from your examples)`);
      } else {
        await agentStep(jobId, 'style', { agent: 'style', prompt: 'agent-style.md', tools: AGENT_TOOLS.style, file: 'style_profile.json', check: CHECKS.style, outputKey: 'style', signal, label: 'studying the reference shot by shot',
          fallback: () => {
            const p = defaultStyle(dir);
            fs.writeFileSync(path.join(dir, 'style_profile.json'), JSON.stringify(p, null, 2));
            return CHECKS.style(p);
          } });
      }
      check();
      advanceStage(jobId, 'reading_footage');
      const story = await agentStep(jobId, 'story', { agent: 'story', prompt: 'agent-story.md', extra: { OUTPUT_LENGTH: outputLengthText(outputLength), TRANSCRIPTS: transcriptsText(index) }, tools: AGENT_TOOLS.story, file: 'story_outline.json', check: CHECKS.story, outputKey: 'story', signal, label: 'picking the story from the transcripts' });
      if (!story.ok) {
        A.replan(jobId, `Story Editor could not finish (${story.reason}). The Editor will choose the cuts itself from the transcripts.`);
        A.setStep(jobId, 'story', { status: story.budget ? 'skipped' : 'failed', note: 'Editor picks the cuts' });
      }
      loadChecklist(jobId);
      check();
      advanceStage(jobId, 'planning');
      // Graphics and sound only depend on the style and the story: they work at the same time.
      await Promise.all([
        agentStep(jobId, 'graphics', { agent: 'graphics', prompt: 'agent-graphics.md', extra: { ASSET_MODE: assetModeText(allowInternet).replace('In Step C', 'In your plan').replace(/Then STOP after Step C[^\n]*/, 'Your plan must still work without the assets.'), ASSET_FILE_NOTE: allowInternet ? ' and `asset_requests.json`' : '' }, tools: AGENT_TOOLS.graphics(allowInternet), file: 'graphics_plan.json', check: CHECKS.graphics, outputKey: 'graphics', signal, label: 'designing captions, looks and graphics',
          fallback: () => {
            const g = defaultGraphics();
            fs.writeFileSync(path.join(dir, 'graphics_plan.json'), JSON.stringify(g, null, 2));
            return CHECKS.graphics(g);
          } }),
        agentStep(jobId, 'sound', { agent: 'sound', prompt: 'agent-sound.md', tools: AGENT_TOOLS.sound, file: 'sound_plan.json', check: CHECKS.sound, outputKey: 'sound', signal, label: 'planning music, sound effects and loudness',
          fallback: () => {
            const s = defaultSound(jobId);
            fs.writeFileSync(path.join(dir, 'sound_plan.json'), JSON.stringify(s, null, 2));
            return CHECKS.sound(s);
          } }),
      ]);
      check();
    });

    // ---- 3. Internet assets (medium risk: needs approval) ----
    if (allowInternet) {
      let requests = [];
      try {
        requests = sanitizeRequests(readJson(dir, 'asset_requests.json') || []);
      } catch {
        requests = [];
      }
      if (!requests.length) {
        A.setStep(jobId, 'assets', { status: 'skipped', note: 'the Graphics Designer asked for no internet B-roll' });
      } else {
        A.setStep(jobId, 'assets', { status: 'running' });
        advanceStage(jobId, 'fetching_assets');
        const options = await enqueue(() => A.tool(jobId, { tool: 'asset search', input: `${plural(requests.length, 'request')} · ${configuredSources().join(', ')}` }, () => searchRequests(dir, requests, { log: (l) => addLog(jobId, l) }), {
          signal,
          observe: (o) => `${o.reduce((n, x) => n + x.candidates.length, 0)} candidates for ${plural(o.length, 'request')}`,
        }).catch((err) => {
          addLog(jobId, `  ! search failed: ${err.message}`);
          return requests.map((request) => ({ request, candidates: [] }));
        }));
        check();
        updateJob(jobId, { assetRequests: requests, assetOptions: options, approvalDeadline: Date.now() + config.approvalTimeoutMs });
        addLog(jobId, '▸ Approval needed: internet assets (medium risk).');
        const answer = await A.waitForUser(jobId, 'asset_download', { requests: requests.length }, { onTimeout: { approve: false, summary: 'no answer in time: skipped' } });
        check();
        if (answer?.cancelled) throw cancelled();
        A.logApproval({ jobId, action: 'asset_download', decision: answer?.approve ? 'approved' : 'rejected', detail: `${plural(requests.length, 'request')}` });
        let result = null;
        if (answer?.approve) {
          result = await enqueue(() => A.tool(jobId, { tool: 'asset download', input: `${Object.values(answer.selections || {}).filter((s) => s && s !== 'skip').length} chosen files (SSRF guard, 50 MB cap, re-encode)` }, () => downloadSelections(dir, options, answer.selections || {}, { log: (l) => addLog(jobId, l) }), {
            signal,
            observe: (r) => `${plural(r.manifest.length, 'file')} downloaded, ${plural(r.fallbacks.length, 'slot')} use graphics`,
          }).catch((err) => {
            addLog(jobId, `  ! downloads failed: ${err.message}`);
            return null;
          }));
        }
        if (!result) {
          writeManifest(dir, []);
          writeCredits(dir, []);
          result = { manifest: [], fallbacks: options.map(({ request }, i) => ({ id: request.id, start_time: request.start_time, duration: request.duration, source: fallbackGraphic(request, i) })) };
        } else {
          writeManifest(dir, result.manifest);
          writeCredits(dir, result.manifest);
        }
        updateJob(jobId, { assets: result.manifest, assetRequests: [], assetOptions: null, approvalDeadline: null });
        const parts = [result.manifest.length
          ? `${result.manifest.length} approved asset(s) (use ONLY these):\n${result.manifest.map((m) => `- ${m.id} (${m.type}): ${m.file}, for "${m.purpose || m.query}"`).join('\n')}`
          : 'No downloaded assets are available.'];
        if (result.fallbacks.length) parts.push(`Requested slots with no file: use these graphics as their broll source:\n${result.fallbacks.map((f) => `- ${f.id}: ${JSON.stringify(f.source)}`).join('\n')}`);
        assetSummary = parts.join('\n\n');
        A.setStep(jobId, 'assets', { status: 'done', note: answer?.approve ? `${plural(result.manifest.length, 'file')} added` : 'you skipped them' });
      }
    }

    // ---- 4. Editor assembles plan.json ----
    const assemble = await enqueue(async () => {
      check();
      advanceStage(jobId, 'planning');
      return agentStep(jobId, 'assemble', { agent: 'editor', prompt: 'agent-editor.md', extra: { ASSET_SUMMARY: assetSummary, OUTPUT_LENGTH: outputLengthText(outputLength) }, tools: AGENT_TOOLS.editor, file: 'plan.json', check: CHECKS.plan, outputKey: 'plan', signal, label: 'assembling the edit plan' });
    });
    check();
    if (!assemble.ok) {
      A.stopRun(jobId, assemble.budget ? `Stopped: ${assemble.reason}` : `Stopped: the Editor could not write a plan (${assemble.reason})`);
      return failRun(jobId, assemble.budget ? `The agent team stopped: ${assemble.reason}. The style, story, graphics and sound plans were made, but there was no turn left to assemble the edit. Press Retry.` : `The Editor could not assemble the edit plan (${assemble.reason}). Press Retry.`);
    }

    // ---- 5. Optional plan review (approval) ----
    if (reviewPlan) {
      A.setStep(jobId, 'review', { status: 'running' });
      for (let round = 1; round <= 3; round++) {
        const summary = planSummary(dir);
        addLog(jobId, '▸ Approval needed: review the plan before rendering.');
        const answer = await A.waitForUser(jobId, 'plan_review', { summary, round }, { onTimeout: { decision: 'approve', summary: 'no answer in time: rendering as planned' } });
        check();
        if (answer?.cancelled) throw cancelled();
        if (answer?.decision === 'cancel') {
          A.logApproval({ jobId, action: 'plan_review', decision: 'rejected', detail: 'cancelled the edit' });
          A.stopRun(jobId, 'You cancelled the edit at the plan review.');
          return failRun(jobId, 'You cancelled this edit at the plan review. Press Retry to start again.');
        }
        if (answer?.decision !== 'change') {
          A.logApproval({ jobId, action: 'plan_review', decision: 'approved', detail: `round ${round}` });
          break;
        }
        A.logApproval({ jobId, action: 'plan_review', decision: 'changes requested', detail: String(answer.comment || '').slice(0, 160) });
        const fix = await enqueue(() => agentStep(jobId, 'review', {
          agent: 'editor', prompt: 'agent-fix.md', tools: AGENT_TOOLS.fix, file: 'plan.json', check: CHECKS.plan, outputKey: 'plan', signal, label: 'changing the plan as you asked',
          extra: { FIX_REASON: 'The user reviewed the plan before rendering and asked for changes.', FIX_INSTRUCTIONS: briefSection(String(answer.comment || '').slice(0, 600)) },
        }));
        check();
        if (!fix.ok) {
          A.replan(jobId, `Could not apply your change (${fix.reason}); rendering the plan as it is.`);
          break;
        }
        A.setStep(jobId, 'review', { status: 'running', note: `changed (round ${round}); waiting for your approval` });
      }
      A.setStep(jobId, 'review', { status: 'done' });
    }

    // ---- 6. Render, Critic, final fix (one queue slot) ----
    await enqueue(async () => {
      check();
      advanceStage(jobId, 'rendering');
      A.setStep(jobId, 'render', { status: 'running' });
      addLog(jobId, '▸ Director: rendering the video…');
      let rendered = await renderVideo(jobId, signal).catch((err) => {
        if (err.cancelled) throw err;
        return { error: err.message };
      });
      if (rendered.error) {
        // Replan: the Editor gets its fix pass with the render error, then one more render.
        const canFix = A.useFixPass(jobId);
        if (canFix) {
          A.replan(jobId, `Render failed (${rendered.error}). The Editor gets the fix pass with the error, then the Director renders again.`, { add: { id: 'render-fix', title: 'Editor fixes the plan after the failed render', agent: 'editor' }, after: 'render' });
          const fix = await agentStep(jobId, 'render-fix', { agent: 'editor', prompt: 'agent-fix.md', tools: AGENT_TOOLS.fix, file: 'plan.json', check: CHECKS.plan, signal, label: 'fixing the plan after the failed render', extra: { FIX_REASON: 'The render failed.', FIX_INSTRUCTIONS: `The renderer reported: ${rendered.error}\nFix plan.json so it renders.` } });
          if (fix.ok) rendered = await renderVideo(jobId, signal, 'Render again after the fix').catch((err) => ({ error: err.message }));
        }
        if (rendered.error) {
          A.setStep(jobId, 'render', { status: 'failed', note: rendered.error });
          A.stopRun(jobId, `Stopped: the render failed (${rendered.error})`);
          return failRun(jobId, `The video could not be rendered (${rendered.error}). Press Retry.`);
        }
      }
      A.setStep(jobId, 'render', { status: 'done', note: `${rendered.duration.toFixed(1)} s` });
      updateJob(jobId, { progress: 86 });
      addLog(jobId, `✓ Rendered output.mp4 (${rendered.duration.toFixed(1)}s)`);

      // Critic
      const critic = await agentStep(jobId, 'critic', {
        agent: 'critic', prompt: 'agent-critic.md', tools: AGENT_TOOLS.critic, file: 'quality_report.json', outputKey: 'quality', signal, label: 'checking the video',
        extra: { OUTPUT_SECONDS: rendered.duration.toFixed(1), OUTPUT_LENGTH: outputLengthText(outputLength) },
        check: (j) => (isObj(j) && Number.isFinite(Number(j.score)) ? `${Math.round(Number(j.score))}/100 · ${String(j.summary || '').slice(0, 200)}` : null),
      });
      updateJob(jobId, { progress: 92 });
      const report = readJson(dir, 'quality_report.json');
      if (critic.ok && isObj(report)) saveQuality(jobId, report);
      saveBriefReview(jobId);

      // Final fix: at most one pass, only when the Critic asks for one and the budget allows.
      const instructions = Array.isArray(report?.fix?.instructions) ? report.fix.instructions.map((s) => String(s).slice(0, 300)).filter(Boolean).slice(0, 5) : [];
      if (!critic.ok || !report?.fix?.needed || !instructions.length) {
        A.setStep(jobId, 'fix', { status: 'skipped', note: critic.ok ? 'the Critic found nothing that needs a fix' : 'no quality report' });
      } else if (!A.useFixPass(jobId)) {
        A.setStep(jobId, 'fix', { status: 'skipped', note: 'the fix pass was already used' });
      } else {
        fs.copyFileSync(path.join(dir, 'plan.json'), path.join(dir, 'plan_before_fix.json'));
        fs.copyFileSync(path.join(dir, 'output.mp4'), path.join(dir, 'output_before_fix.mp4'));
        const fix = await agentStep(jobId, 'fix', { agent: 'editor', prompt: 'agent-fix.md', tools: AGENT_TOOLS.fix, file: 'plan.json', signal, label: 'applying the Critic’s fix', outputKey: 'fix',
          extra: { FIX_REASON: 'The Critic checked the rendered video and asked for these changes.', FIX_INSTRUCTIONS: instructions.map((s, i) => `${i + 1}. ${s}`).join('\n') },
          check: () => {
            const r = readJson(dir, 'fix_report.json');
            return CHECKS.plan(readJson(dir, 'plan.json')) ? (Array.isArray(r?.changes) && r.changes.length ? r.changes.slice(0, 4).map((c) => String(c).slice(0, 100)).join(' · ') : 'plan updated') : null;
          } });
        let again = fix.ok ? await renderVideo(jobId, signal, 'Render the final fix').catch((err) => ({ error: err.message })) : { error: fix.reason };
        if (again.error) {
          // Keep the Critic-checked version if the fix does not render.
          fs.copyFileSync(path.join(dir, 'plan_before_fix.json'), path.join(dir, 'plan.json'));
          fs.copyFileSync(path.join(dir, 'output_before_fix.mp4'), path.join(dir, 'output.mp4'));
          A.replan(jobId, `The final fix could not be used (${again.error}); keeping the version the Critic checked.`);
          A.setStep(jobId, 'fix', { status: 'failed', note: 'kept the checked version' });
          again = null;
        } else {
          A.setStep(jobId, 'fix', { status: 'done', note: `${again.duration.toFixed(1)} s` });
          addLog(jobId, `✓ Final fix rendered (${again.duration.toFixed(1)}s)`);
        }
        fs.rmSync(path.join(dir, 'output_before_fix.mp4'), { force: true });
      }
      updateJob(jobId, { progress: 97 });
      await finishFirstEdit(jobId);
    });
  } catch (err) {
    if (err.cancelled) {
      addLog(jobId, '✕ Cancelled.');
      A.stopRun(jobId, 'Cancelled');
      if (!retrying.has(jobId)) updateJob(jobId, { status: 'error', error: 'Cancelled. Press Retry to start again (finished clips are not transcribed twice).', cancelled: true, prep: null, pending: null });
    } else {
      addLog(jobId, `✕ ${err.message}`);
      A.stopRun(jobId, `Stopped: ${err.message}`);
      updateJob(jobId, { status: 'error', error: err.message, prep: null, pending: null });
    }
  } finally {
    if (controllers.get(jobId) === controller) controllers.delete(jobId);
  }
}

function failRun(jobId, message) {
  addLog(jobId, `✕ ${message}`);
  updateJob(jobId, { status: 'error', error: message, prep: null, pending: null });
}

function saveQuality(jobId, report) {
  const checks = (Array.isArray(report.checks) ? report.checks : []).slice(0, 12).map((c) => ({
    aspect: String(c?.aspect || '').slice(0, 60),
    status: ['good', 'needs_work', 'missing'].includes(c?.status) ? c.status : 'needs_work',
    note: String(c?.note || '').slice(0, 240),
  })).filter((c) => c.aspect);
  const score = Math.max(0, Math.min(100, Math.round(Number(report.score) || 0)));
  updateJob(jobId, { quality: { ...(getJob(jobId).quality || {}), score, summary: String(report.summary || '').slice(0, 400), checks, by: 'critic', fixRequested: Boolean(report.fix?.needed) } });
}

function saveBriefReview(jobId) {
  const job = getJob(jobId);
  const items = job?.brief?.checklist;
  if (!items?.length) return;
  const review = cleanReview(readJson(jobDir(jobId), 'brief_review.json'), items);
  updateJob(jobId, { brief: { ...job.brief, review, reviewing: false } });
}
