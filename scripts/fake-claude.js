// Test helper: stands in for `claude -p` (CLAUDE_BIN=node, CLAUDE_BIN_ARGS=["scripts/fake-claude.js"]). Reads the prompt
// from stdin and writes what the real agent would, quickly and offline:
//   Style Skill training → style_profile.json + skill_summary.json (nothing if the notes contain FAIL-TRAINING)
//   Style Skill score    → skill_review.json
//   an edit              → copies the first footage clip to output.mp4 with a tiny plan.json
//   agent team prompts   → each agent writes its own file (style_profile.json, story_outline.json, graphics_plan.json,
//                          sound_plan.json, plan.json, quality_report.json, fix_report.json) and reports one tool call.
//                          KOORPU_FAKE_FAIL=graphics,sound-once makes that agent write nothing (always / first time only).
// Each run appends { kind, cwd, files, prompt excerpt } to the file in KOORPU_FAKE_LOG so tests can check what it saw.
import fs from 'node:fs';
import path from 'node:path';

let prompt = '';
process.stdin.on('data', (d) => (prompt += d));
process.stdin.on('end', async () => {
  const cwd = process.cwd();
  const ls = (d) => (fs.existsSync(path.join(cwd, d)) ? fs.readdirSync(path.join(cwd, d)).sort() : []);
  let kind = 'other';
  await new Promise((r) => setTimeout(r, 400));
  const role = [['# Style Analyst', 'style'], ['# Story Editor', 'story'], ['# Graphics Designer', 'graphics'], ['# Sound Designer', 'sound'], ['# Editor: assemble', 'editor'], ['# Editor: apply the fix', 'fix'], ['# Critic', 'critic']]
    .find(([h]) => prompt.startsWith(h))?.[1];
  const fails = String(process.env.KOORPU_FAKE_FAIL || '').split(',').map((s) => s.trim()).filter(Boolean);
  const failOnce = fails.includes(`${role}-once`) && !fs.existsSync(path.join(cwd, `.fake-failed-${role}`));
  if (failOnce) fs.writeFileSync(path.join(cwd, `.fake-failed-${role}`), '1');
  const write = (f, v) => fs.writeFileSync(path.join(cwd, f), JSON.stringify(v, null, 1));
  const clip0 = ls('footage')[0];
  if (role) {
    kind = role;
    // One tool call per agent, so the trace has a real tool_use / tool_result pair.
    process.stdout.write(`${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: `t_${role}`, name: 'Bash', input: { command: role === 'sound' ? 'ffmpeg -hide_banner -i reference.mp4 -af ebur128=peak=true -f null -' : 'ffprobe -v error footage' } }] } })}
`);
    process.stdout.write(`${JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: `t_${role}`, content: role === 'sound' ? 'Integrated loudness: I: -13.9 LUFS' : 'duration=6.0' }] } })}
`);
    if (fails.includes(role) || failOnce) {
      /* the agent "forgets" its output */
    } else if (role === 'style') {
      write('ref_breakdown.json', { shots: [{ n: 1, start: 0, end: 2, look: 'black & white' }], signatureMoves: ['black & white hook', 'stacked captions'] });
      write('style_profile.json', { aspect: '9:16', width: 1080, height: 1920, fps: 30, cutRhythm: { avgShotSeconds: 1.2 }, captions: { style: 'stacked' }, signatureMoves: ['black & white hook', 'stacked captions'] });
    } else if (role === 'story') {
      write('story_outline.json', { hook: { clip: `footage/${clip0}`, in: 0, out: 1.5, text: 'hello there' }, beats: [{ role: 'hook', clip: `footage/${clip0}`, in: 0, out: 1.5, text: 'hello there' }, { role: 'cta', clip: `footage/${clip0}`, in: 1.5, out: 3, text: 'follow' }], removed: [], estimatedSeconds: 3 });
      if (prompt.includes('<user_brief>')) write('brief_checklist.json', { items: [{ id: 'r1', request: 'Make captions bigger', conflict: null }], stylePrefs: ['captions_bigger'] });
    } else if (role === 'graphics') {
      write('graphics_plan.json', { captions: { enabled: true, style: 'stacked', size: 96 }, looks: [{ beat: 0, look: 'bw' }], overlays: [{ type: 'badge', text: 'Test' }], broll: [], graphicShots: [], theme: { accent: '#FFE14D' } });
    } else if (role === 'sound') {
      write('sound_plan.json', { lufs: -14, music: 'none', sfx: [{ beat: 1, offset: 0, type: 'whoosh' }] });
    } else if (role === 'editor') {
      write('plan.json', { width: 360, height: 640, fps: 30, segments: [{ clip: `footage/${clip0}`, in: 0, out: 1.5, look: 'bw', note: 'hook' }, { clip: `footage/${clip0}`, in: 1.5, out: 3, flashIn: '#FFFFFF' }], captions: { enabled: false }, audio: { lufs: -14, music: 'none' } });
    } else if (role === 'critic') {
      write('quality_report.json', { score: 74, summary: 'Close to the reference; the ending is abrupt.', checks: [{ aspect: 'Opening look', status: 'good', note: 'Black & white hook.' }, { aspect: 'End card', status: 'missing', note: 'No end card.' }], fix: { needed: !prompt.includes('NO-FIX'), instructions: ['Append a 1 s graphic end card.'] } });
      if (fs.existsSync(path.join(cwd, 'brief_checklist.json'))) write('brief_review.json', { items: [{ id: 'r1', status: 'done', reason: 'Captions are bigger.' }] });
    } else if (role === 'fix') {
      const plan = JSON.parse(fs.readFileSync(path.join(cwd, 'plan.json'), 'utf8'));
      plan.segments.push({ graphic: { template: 'title', text: 'The end' }, duration: 1 });
      write('plan.json', plan);
      write('fix_report.json', { changes: ['Added a 1 s end card'] });
    }
  } else if (prompt.startsWith('# Train a Style Skill')) {
    kind = 'train';
    if (!prompt.includes('FAIL-TRAINING')) {
      const examples = ls('examples').filter((f) => f.endsWith('.mp4') || f.endsWith('.mov'));
      fs.writeFileSync(path.join(cwd, 'style_profile.json'), JSON.stringify({
        aspect: '9:16', cutRhythm: { avgShotSeconds: 1.5 }, captions: { font: 'Arial', colors: { highlight: '#00FF00' } },
        skill: { examples: examples.length, consistency: 'fast cuts in every example' },
        improved: fs.existsSync(path.join(cwd, 'current_profile.json')),
      }));
      fs.writeFileSync(path.join(cwd, 'skill_summary.json'), JSON.stringify({ summary: ['Fast cuts about every second and a half.', 'Big bold captions.', 42, '\u0007Bright colours.'] }));
    }
  } else if (prompt.startsWith('# Score the edit against')) {
    kind = 'skill-critic';
    fs.writeFileSync(path.join(cwd, 'skill_review.json'), JSON.stringify({ score: 82, items: [
      { aspect: 'Pacing', status: 'match', reason: 'Cuts come as fast as in your examples.' },
      { aspect: 'Brand', status: 'partly', reason: 'Your colours are on the captions but not the graphics.' },
      { aspect: 'Nonsense', status: 'match', reason: 'dropped' },
    ] }));
  } else if (fs.existsSync(path.join(cwd, 'footage'))) {
    kind = 'edit';
    const clip = ls('footage')[0];
    if (clip) {
      fs.copyFileSync(path.join(cwd, 'footage', clip), path.join(cwd, 'output.mp4'));
      fs.writeFileSync(path.join(cwd, 'plan.json'), JSON.stringify({ segments: [{ clip: `footage/${clip}`, in: 0, out: 2 }] }));
    }
  }
  if (process.env.KOORPU_FAKE_LOG) {
    fs.appendFileSync(process.env.KOORPU_FAKE_LOG, `${JSON.stringify({ kind, cwd, files: ls('.'), examples: ls('examples'), args: process.argv.slice(2), env: { noRender: process.env.KOORPU_NO_RENDER || '', secrets: ['SMTP_PASS', 'GOOGLE_CLIENT_SECRET', 'RAZORPAY_KEY_SECRET', 'PEXELS_API_KEY', 'SESSION_SECRET', 'SHEETS_WEBHOOK_URL'].filter((k) => process.env[k]), anthropicKey: Boolean(process.env.ANTHROPIC_API_KEY) }, prompt: prompt.slice(0, 6000) })}\n`);
  }
  process.stdout.write(`${JSON.stringify({ type: 'system', session_id: 'fake' })}\n`);
  process.stdout.write(`${JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'done', session_id: 'fake' })}\n`);
});
