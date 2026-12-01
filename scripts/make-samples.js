// Generates small test videos in ./samples with ffmpeg:
//  - reference.mp4: 8 s vertical, fast colour cuts, big caption, punchy beeps
//  - clip1.mp4 / clip2.mp4: 10 s landscape test patterns with a tone
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'samples');
fs.mkdirSync(out, { recursive: true });
const font = process.platform === 'win32' ? "fontfile='C\\:/Windows/Fonts/arial.ttf':" : '';
const ff = (args) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args], { stdio: 'inherit' });

// Reference: 8 shots of 1 s each in different colours, white bold caption, beeps on every cut.
const colours = ['0x2F5BFF', 'orange', 'teal', 'crimson', 'gold', 'purple', 'seagreen', 'tomato'];
const inputs = colours.flatMap((c) => ['-f', 'lavfi', '-i', `color=c=${c}:s=540x960:r=30:d=1`]);
const concat = colours.map((_, i) => `[${i}:v]`).join('') + `concat=n=${colours.length}:v=1:a=0,` +
  `drawtext=${font}text='WATCH THIS':fontsize=64:fontcolor=white:borderw=4:x=(w-tw)/2:y=h*0.75,` +
  `zoompan=z='min(1+0.002*on,1.15)':d=1:s=540x960:fps=30[v]`;
ff([...inputs, '-f', 'lavfi', '-i', "aevalsrc='0.4*sin(2*PI*880*t)*lt(mod(t,1),0.12)':s=44100:d=8",
  '-filter_complex', concat, '-map', '[v]', '-map', `${colours.length}:a`,
  '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', path.join(out, 'reference.mp4')]);

// Footage: two landscape clips.
ff(['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=10', '-f', 'lavfi', '-i', 'sine=f=440:d=10',
  '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', path.join(out, 'clip1.mp4')]);
ff(['-f', 'lavfi', '-i', 'smptebars=s=1280x720:r=30:d=10', '-f', 'lavfi', '-i', 'sine=f=660:d=10',
  '-vf', `drawtext=${font}text='Clip 2 %{pts\\:hms}':fontsize=48:fontcolor=white:box=1:boxcolor=black@0.5:x=40:y=40`,
  '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', path.join(out, 'clip2.mp4')]);

// A non-video file for validation tests.
fs.writeFileSync(path.join(out, 'not-a-video.txt'), 'hello');
console.log(`Samples written to ${out}`);
