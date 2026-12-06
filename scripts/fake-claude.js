// Test helper: stands in for `claude -p` (CLAUDE_BIN=node, CLAUDE_BIN_ARGS=["scripts/fake-claude.js"]). Reads the prompt
// from stdin and writes what the real agent would, quickly and offline:
//   Style Skill training → style_profile.json + skill_summary.json (nothing if the notes contain FAIL-TRAINING)
//   Style Skill score    → skill_review.json
//   an edit              → copies the first footage clip to output.mp4 with a tiny plan.json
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
  if (prompt.startsWith('# Train a Style Skill')) {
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
    fs.appendFileSync(process.env.KOORPU_FAKE_LOG, `${JSON.stringify({ kind, cwd, files: ls('.'), examples: ls('examples'), prompt: prompt.slice(0, 6000) })}\n`);
  }
  process.stdout.write(`${JSON.stringify({ type: 'system', session_id: 'fake' })}\n`);
  process.stdout.write(`${JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'done', session_id: 'fake' })}\n`);
});
