// Graphics Engine test: renders every template with real ffmpeg (9:16 and 16:9), checks each renders cleanly,
// checks the fallback hook, and writes a contact sheet to test-output/graphics-sheet.png for a visual check.
//   node scripts/graphics-test.js
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { config } from '../server/config.js';
import { buildGraphic, wrap, cleanText } from '../server/tools/graphics-engine.js';
import { fallbackGraphic } from '../server/graphics.js';

const OUT = path.join(process.cwd(), 'test-output', 'graphics');
fs.mkdirSync(OUT, { recursive: true });
const ffmpeg = config.ffmpegPath || 'ffmpeg';
const font = config.fontFile.replace(/\\/g, '/').replace(/:/g, '\\:');
let failed = 0;
const check = (ok, name, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
};

// --- unit checks ---
check(wrap('one two three four five six', 9, 2).length === 2, 'wrap keeps to max lines');
check(!/['\\]/.test(cleanText("it's a \\ test")), 'cleanText strips quotes and backslashes');
const fbNum = fallbackGraphic({ query: 'India 70% of people back pain', purpose: '' });
check(fbNum.type === 'graphic' && fbNum.template === 'stat' && fbNum.value === 70 && fbNum.suffix === '%', 'fallback with a number becomes a stat', JSON.stringify(fbNum));
const fbText = fallbackGraphic({ query: 'spine posture doctor' });
check(fbText.type === 'graphic' && fbText.template === 'title' && /SPINE/.test(fbText.text), 'fallback without a number becomes a title', JSON.stringify(fbText));

// --- renders ---
const cases = [
  { name: 'title', src: { template: 'title', kicker: 'Doctor explains', text: 'Why your back hurts every morning', subtitle: 'Three simple fixes' } },
  { name: 'stat', src: { template: 'stat', value: 70, suffix: '%', label: 'of office workers have back pain' } },
  { name: 'list', src: { template: 'list', title: '3 quick fixes', items: ['Sit up straight', 'Stretch every hour', 'Sleep on your side'] } },
  { name: 'lower', src: { template: 'lower-third', text: 'Dr. Ravi Kumar', subtitle: 'Chiropractor, 12 years' } },
  { name: 'title-light', src: { template: 'title', text: 'Light theme: 100% readable', background: '#F4F1EA', accent: '#E4572E' } },
];
const sizes = [{ tag: 'v', W: 540, H: 960 }, { tag: 'h', W: 960, H: 540 }];
const frames = [];
for (const c of cases) {
  for (const s of sizes) {
    const { graph } = buildGraphic(c.src, { W: s.W, H: s.H, FPS: 30, dur: 2.5, font, theme: {} });
    const mp4 = path.join(OUT, `${c.name}-${s.tag}.mp4`);
    const r = spawnSync(ffmpeg, ['-y', '-hide_banner', '-v', 'error', '-f', 'lavfi', '-i', graph, '-t', '2.5', '-pix_fmt', 'yuv420p', mp4], { encoding: 'utf8' });
    check(r.status === 0 && fs.existsSync(mp4), `${c.name} renders at ${s.W}x${s.H}`, (r.stderr || '').slice(0, 300));
    if (s.tag === 'v' && r.status === 0) {
      // Mid-animation and settled frames (lower-third composited on grey so the transparency is visible).
      for (const at of [0.25, 2.0]) {
        const png = path.join(OUT, `${c.name}-${at}.png`);
        spawnSync(ffmpeg, ['-y', '-v', 'error', '-ss', String(at), '-i', mp4, '-frames:v', '1', png]);
        frames.push(png);
      }
    }
  }
}

// Transparency: the lower-third must keep an alpha channel (RGBA output, mostly transparent at the top).
{
  const { graph, transparent } = buildGraphic({ template: 'lower-third', text: 'Test' }, { W: 320, H: 568, dur: 1, font });
  const r = spawnSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', graph, '-frames:v', '1', '-vf', 'crop=320:50:0:0,format=rgba', '-f', 'rawvideo', '-'], { maxBuffer: 1e7 });
  const buf = r.stdout || Buffer.alloc(0);
  let maxAlpha = 0;
  for (let i = 3; i < buf.length; i += 4) maxAlpha = Math.max(maxAlpha, buf[i]);
  check(transparent && buf.length > 0 && maxAlpha === 0, 'lower-third is transparent outside its panel', `alpha ${maxAlpha}`);
}

// Contact sheet: 5 templates × (early, settled).
if (frames.length === 10) {
  const sheet = path.join(process.cwd(), 'test-output', 'graphics-sheet.png');
  const ins = frames.flatMap((f) => ['-i', f]);
  const lay = frames.map((_, i) => `${(i % 5) * 270}_${Math.floor(i / 5) * 480}`).join('|');
  const order = [0, 2, 4, 6, 8, 1, 3, 5, 7, 9].map((i) => `[${i}:v]scale=270:480[s${i}]`).join(';');
  const stack = [0, 2, 4, 6, 8, 1, 3, 5, 7, 9].map((i) => `[s${i}]`).join('');
  const r = spawnSync(ffmpeg, ['-y', '-v', 'error', ...ins, '-filter_complex', `${order};${stack}xstack=inputs=10:layout=${lay}`, sheet]);
  check(r.status === 0, 'contact sheet written', String(r.stderr).slice(0, 200));
}

// Full koorpu-build render: graphics over real footage, with a theme, an old-style "card" and a fallback source.
{
  const job = path.join(OUT, 'job');
  fs.rmSync(job, { recursive: true, force: true });
  fs.mkdirSync(path.join(job, 'footage'), { recursive: true });
  spawnSync(ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=720x1280:r=30:d=12', '-f', 'lavfi', '-i', 'sine=f=220:d=12',
    '-shortest', '-pix_fmt', 'yuv420p', path.join(job, 'footage', 'a.mp4')]);
  const plan = {
    width: 540, height: 960, fps: 30,
    segments: [{ clip: 'footage/a.mp4', in: 0, out: 6 }, { clip: 'footage/a.mp4', in: 7, out: 12 }],
    captions: { enabled: false },
    graphics: { background: '#14213D', accent: '#FCA311', color: '#FFFFFF' },
    broll: [
      { at: 0.5, duration: 2, source: { type: 'graphic', template: 'title', text: 'Graphics engine test' } },
      { at: 3, duration: 2.5, source: { type: 'graphic', template: 'lower-third', text: 'Dr. Test', subtitle: 'Physio' }, mode: 'full' },
      { at: 6, duration: 2.5, source: fallbackGraphic({ query: '3 in 4 adults 75% back pain' }) },
      { at: 9, duration: 1.5, source: { type: 'card', text: 'STEP 1', background: '#2347FF' } },
    ],
  };
  fs.writeFileSync(path.join(job, 'plan.json'), JSON.stringify(plan));
  const env = { ...process.env, KOORPU_FFMPEG: ffmpeg, KOORPU_FFPROBE: config.ffprobePath || 'ffprobe', KOORPU_FONT_FILE: config.fontFile };
  const r = spawnSync(process.execPath, [path.join(process.cwd(), 'server', 'tools', 'build.js'), '--render'], { cwd: job, env, encoding: 'utf8' });
  const out = `${r.stdout}\n${r.stderr}`;
  check(r.status === 0 && /Done: output\.mp4 is 11\.\d/.test(out), 'koorpu-build renders a plan with graphics', out.slice(-400));
  check(/graphics: title, lower-third, stat, title/.test(out), 'build summary lists the graphics', out.match(/B-roll.*/)?.[0]);
  if (r.status === 0) {
    // At 4.5 s the transparent lower-third must show the footage behind it (testsrc2 is colourful, not the flat theme).
    const png = path.join(OUT, 'job-lower-third.png');
    spawnSync(ffmpeg, ['-y', '-v', 'error', '-ss', '4.5', '-i', path.join(job, 'output.mp4'), '-frames:v', '1', png]);
    frames.length = 0;
    console.log(`      frame with lower-third over footage: ${png}`);
  }
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll graphics checks passed');
process.exit(failed ? 1 : 0);
