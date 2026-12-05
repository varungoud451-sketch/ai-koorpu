// "AI Koorpu" watermark for edits made with free credits. Added by the server after each render, so the AI can't skip it.
// The clean render is kept privately as clean_v<N>.mp4 (never served) so revisions start from an unmarked video and the
// mark never stacks; output_v<N>.mp4 (what users watch and download) gets the watermark.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { ffPath } from './config.js';

const FONT = process.env.KOORPU_FONT_FILE || (process.platform === 'win32' ? 'C:/Windows/Fonts/arialbd.ttf' : '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf');
export const WATERMARK_TEXT = 'AI Koorpu';

export const cleanFile = (dir, version) => path.join(dir, `clean_v${version}.mp4`);
export const outputFile = (dir, version) => path.join(dir, `output_v${version}.mp4`);

/** The unmarked render of a version (falls back to the served file for edits made before watermarks existed). */
export function cleanSource(dir, version) {
  const clean = cleanFile(dir, version);
  return fs.existsSync(clean) ? clean : outputFile(dir, version);
}

/** ffmpeg filter: white "AI Koorpu" in the lower-right corner, sized to the video, with a soft shadow. */
export function watermarkFilter() {
  const font = fs.existsSync(FONT) ? `fontfile='${ffPath(FONT)}':` : '';
  return [
    `drawtext=${font}text='${WATERMARK_TEXT}'`,
    'fontsize=max(18\\,h/24)',
    'fontcolor=white@0.85',
    'borderw=2:bordercolor=black@0.35',
    'shadowcolor=black@0.45:shadowx=2:shadowy=2',
    'x=w-tw-w*0.045',
    'y=h-th-h*0.04',
  ].join(':');
}

function ffmpeg(args, timeout = 15 * 60 * 1000) {
  return new Promise((resolve) => {
    execFile('ffmpeg', args, { timeout, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (err, _out, stderr) => resolve({ ok: !err, stderr: String(stderr || '') }));
  });
}

/**
 * Saves the clean copy of output_v<version>.mp4 and replaces the served file with a watermarked one.
 * Throws if ffmpeg fails, so a free edit is never delivered without its watermark.
 */
export async function applyWatermark(dir, version) {
  const served = outputFile(dir, version);
  const clean = cleanFile(dir, version);
  fs.copyFileSync(served, clean);
  const tmp = path.join(dir, `wm_v${version}.mp4`);
  const r = await ffmpeg(['-hide_banner', '-loglevel', 'error', '-y', '-i', clean, '-vf', watermarkFilter(),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', tmp]);
  if (!r.ok || !fs.existsSync(tmp) || fs.statSync(tmp).size === 0) {
    fs.rmSync(tmp, { force: true });
    // Never leave the clean file in the served slot.
    fs.rmSync(served, { force: true });
    throw new Error(`Could not add the watermark: ${r.stderr.trim().split('\n').pop() || 'ffmpeg failed'}`);
  }
  fs.renameSync(tmp, served);
}
