// Generates realistic test media in ./samples/long (Windows: uses the built-in speech voice):
//  - reference-25s.mp4: 25 s vertical reel, fast varied cuts, big captions with a yellow keyword,
//    punch-ins, beat-driven music and a short voice line.
//  - raw-3min.mp4: ~3 min landscape "talking" clip with long pauses, filler words and a retake.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'samples', 'long');
const tmp = path.join(out, 'tmp');
fs.mkdirSync(tmp, { recursive: true });
const FONT = "fontfile='C\\:/Windows/Fonts/arialbd.ttf'";
const ff = (args) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args], { stdio: 'inherit' });

function speak(ssml, file) {
  const ps = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; ` +
    `$s.SelectVoice('Microsoft David Desktop'); $s.SetOutputToWaveFile('${file}'); $s.SpeakSsml([IO.File]::ReadAllText('${file}.ssml')); $s.Dispose()`;
  fs.writeFileSync(`${file}.ssml`, `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="en-US">${ssml}</speak>`);
  execFileSync('powershell', ['-NoProfile', '-Command', ps], { stdio: 'inherit' });
}

// ---------- raw footage: ~3 minutes of a creator talking, with mistakes ----------
const b = (s) => `<break time="${s}s"/>`;
const raw = [
  `Hey everyone. ${b(1.5)} Um, ${b(0.8)} so today I want to talk about fixing back pain when you work at a desk.`,
  `${b(3)} Most people think back pain comes from lifting heavy things. ${b(0.6)} But actually, it usually comes from sitting.`,
  `${b(2.5)} So here are three simple fixes. ${b(1)} Uh, ${b(0.7)} fix number one is your screen height.`,
  `Your screen should be at, at eye level. ${b(0.5)} Wait, let me say that again. ${b(1.5)}`,
  `Your screen should be at eye level, so your neck stays straight and your shoulders stay relaxed.`,
  `${b(4)} If you use a laptop, put it on a stand or a stack of books, and use a separate keyboard.`,
  `${b(2)} Um, ${b(0.6)} fix number two is the twenty twenty rule. ${b(0.8)} Every twenty minutes, stand up for twenty seconds.`,
  `Walk to the kitchen, stretch your arms, roll your shoulders. ${b(0.5)} It sounds small, but it adds up to a huge difference over a week.`,
  `${b(3.5)} You know, ${b(0.5)} like, ${b(0.5)} I used to sit for four hours straight, and my lower back was always stiff by the evening.`,
  `Once I started setting a timer, the stiffness was basically gone in two weeks.`,
  `${b(2.5)} Fix number three is the most important one. ${b(0.7)} Your chair.`,
  `Sit all the way back, keep your feet flat on the floor, and put a small cushion behind your lower back.`,
  `${b(1)} Your knees should be at the same height as your hips, or slightly lower. ${b(3)}`,
  `Um, ${b(0.5)} and one bonus tip. ${b(0.6)} Strengthen your core. Just five minutes of planks a day protects your spine.`,
  `${b(2.5)} Now, ${b(0.5)} let's talk about the three biggest mistakes I see. ${b(1)}`,
  `Mistake one. ${b(0.5)} Crossing your legs for hours. ${b(0.6)} It twists your pelvis and your lower back has to compensate all day.`,
  `${b(2)} Mistake two is, um, ${b(0.8)} looking down at your phone between meetings. ${b(0.5)} Your head weighs about five kilos, and when you tilt it forward, ${b(0.4)} your neck feels like it is carrying twenty.`,
  `${b(3)} Mistake three. ${b(0.5)} Waiting until it hurts. ${b(0.6)} Pain is a late signal. By the time you feel it, your muscles have been working overtime for weeks.`,
  `${b(1.5)} So, uh, ${b(0.5)} what should you do instead? ${b(1)} Build tiny habits. ${b(0.5)} Put your phone at eye level. Uncross your legs when you notice. And stretch before it hurts, not after.`,
  `${b(2.5)} I know this sounds like a lot. ${b(0.6)} So, so just pick one. ${b(0.4)} Sorry, let me start that again. ${b(1.5)} I know this sounds like a lot, so just pick one fix this week, and add another next week.`,
  `${b(3)} Your future self, ${b(0.4)} the one who is fifty and still moving easily, will thank you.`,
  `${b(2)} Okay so, ${b(0.5)} let me recap. ${b(0.8)} Screen at eye level. ${b(0.5)} Move every twenty minutes. ${b(0.5)} Sit back with support.`,
  `${b(1.5)} If this helped you, save this video and send it to a friend who sits all day.`,
  `${b(1)} And tell me in the comments, ${b(0.4)} how many hours do you sit every day? ${b(0.8)} I read every comment.`,
  `${b(2.5)} Uh, ${b(1)} yeah. ${b(0.6)} That's it. ${b(0.5)} See you in the next one. ${b(3)}`,
].join(' ');
speak(`<prosody rate="+25%">${raw}</prosody>`, path.join(tmp, 'raw.wav'));
ff(['-i', path.join(tmp, 'raw.wav'),
  '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30',
  '-filter_complex', `[1:v]drawtext=${FONT}:text='RAW  %{pts\\:hms}':fontsize=40:fontcolor=white:box=1:boxcolor=black@0.5:x=40:y=40[v]`,
  '-map', '[v]', '-map', '0:a', '-shortest', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-ar', '48000', path.join(out, 'raw-3min.mp4')]);

// ---------- reference: 25 s vertical reel ----------
speak(`<prosody rate="+10%">Stop scrolling. ${b(0.3)} Your desk is wrecking your back. ${b(0.4)} Here is the fix, in three steps. ${b(0.4)} Screen up. Move often. Sit back. ${b(0.5)} Save this.</prosody>`, path.join(tmp, 'ref.wav'));
const shots = [0.8, 0.9, 1.1, 0.7, 1.4, 1.0, 1.6, 0.9, 1.2, 0.8, 2.2, 1.0, 1.3, 0.9, 1.1, 1.8, 0.8, 1.0, 1.5, 2.0];
const total = shots.reduce((a, s) => a + s, 0);
shots[shots.length - 1] += 25 - total;
const colours = ['0x1E2A44', '0x2F5BFF', '0x8C3B1F', '0x14532D', '0x3F3F46', '0x7C2D12', '0x0F766E', '0x1E3A8A'];
const words = ['STOP', 'SCROLLING', 'YOUR DESK', 'IS WRECKING', 'YOUR BACK', 'HERE IS', 'THE FIX', 'STEP ONE', 'SCREEN UP', 'STEP TWO',
  'MOVE OFTEN', 'STEP THREE', 'SIT BACK', 'EVERY DAY', 'NO EXCUSES', 'YOUR SPINE', 'WILL THANK', 'YOU', 'SAVE THIS', 'FOLLOW'];
const list = [];
shots.forEach((d, i) => {
  const zoom = i % 3 === 2 ? `,zoompan=z='min(1+0.004*on,1.2)':d=1:s=540x960:fps=30` : '';
  const keyword = i % 2 === 1 ? 'yellow' : 'white';
  const file = path.join(tmp, `shot${String(i).padStart(2, '0')}.mp4`);
  ff(['-f', 'lavfi', '-i', `color=c=${colours[i % colours.length]}:s=540x960:r=30:d=${d.toFixed(2)}`,
    '-vf', `drawgrid=w=60:h=60:t=1:c=white@0.06${zoom},drawtext=${FONT}:text='${words[i]}':fontsize=62:fontcolor=${keyword}:borderw=5:bordercolor=black:x=(w-tw)/2:y=h*0.68`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-r', '30', file]);
  list.push(`file '${file.replace(/\\/g, '/')}'`);
});
fs.writeFileSync(path.join(tmp, 'shots.txt'), list.join('\n'));
// Music: kick on every beat (120 bpm), bass that builds, plus the voice ducked over it.
const music = "aevalsrc='0.55*sin(2*PI*55*t)*exp(-12*mod(t,0.5))+0.12*sin(2*PI*(110+20*floor(t/6))*t)*(0.5+0.5*lt(mod(t,1),0.5))':s=48000:d=25";
ff(['-f', 'concat', '-safe', '0', '-i', path.join(tmp, 'shots.txt'), '-f', 'lavfi', '-i', music, '-i', path.join(tmp, 'ref.wav'),
  '-filter_complex', '[2:a]adelay=300|300,volume=1.6[v];[1:a][v]amix=inputs=2:duration=first:normalize=0,alimiter[a]',
  '-map', '0:v', '-map', '[a]', '-t', '25', '-c:v', 'copy', '-c:a', 'aac', '-ar', '48000', path.join(out, 'reference-25s.mp4')]);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`Test media written to ${out}`);
