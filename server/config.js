import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const JOBS_DIR = path.join(ROOT, 'jobs');
export const PROMPTS_DIR = path.join(ROOT, 'prompts');
export const WEB_DIST = path.join(ROOT, 'web', 'dist');

const MB = 1024 * 1024;

export const config = {
  port: Number(process.env.PORT) || 3000,
  referenceMaxBytes: 200 * MB,
  footageMaxBytes: 1024 * MB,
  jobTimeoutMs: (Number(process.env.JOB_TIMEOUT_MIN) || 15) * 60 * 1000,
  jobTtlMs: (Number(process.env.JOB_TTL_HOURS) || 2) * 60 * 60 * 1000,
  maxRevisions: 5,
  claudeModel: process.env.CLAUDE_MODEL || '',
  claudeBin: process.env.CLAUDE_BIN || findClaudeBin(),
  // Claude Code's sign-in lives in ./.claude-home so it travels with the project (see README).
  claudeConfigDir: process.env.CLAUDE_HOME || path.join(ROOT, '.claude-home'),
  gitBash: findGitBash(),
  // Local speech-to-text (ffmpeg whisper filter). Empty when the model file is missing.
  whisperModel: findFile(process.env.WHISPER_MODEL || path.join(ROOT, 'models', 'ggml-base.bin')),
  whisperLanguage: process.env.WHISPER_LANGUAGE || 'auto',
  // Real ffmpeg/ffprobe for the network guard in server/bin (forward slashes for Git Bash).
  ffmpegPath: findOnPath('ffmpeg'),
  ffprobePath: findOnPath('ffprobe'),
  approvalTimeoutMs: 10 * 60 * 1000,
  // Stock sources the server may search when the user approves internet assets.
  assetKeys: {
    pexels: process.env.PEXELS_API_KEY || '',
    pixabay: process.env.PIXABAY_API_KEY || '',
    unsplash: process.env.UNSPLASH_ACCESS_KEY || '',
  },
};

function findFile(p) {
  return p && fs.existsSync(p) ? path.resolve(p) : '';
}

function findOnPath(name) {
  try {
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    const found = execFileSync(cmd, [name], { encoding: 'utf8' }).split(/\r?\n/).find((l) => l.trim().toLowerCase().endsWith(process.platform === 'win32' ? '.exe' : name));
    return found ? found.trim().replace(/\\/g, '/') : name;
  } catch {
    return name;
  }
}

// Prefer the native claude binary from the project's own node_modules so we can spawn it without a shell.
function findClaudeBin() {
  const exe = process.platform === 'win32' ? 'claude.exe' : 'claude';
  const local = path.join(ROOT, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', exe);
  if (fs.existsSync(local)) return local;
  if (process.platform !== 'win32') return 'claude';
  const candidates = [
    path.join(process.env.APPDATA || '', 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'),
    path.join(process.env.USERPROFILE || '', '.local', 'bin', 'claude.exe'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || 'claude';
}

// Claude Code on Windows runs its Bash tool through Git Bash.
function findGitBash() {
  if (process.platform !== 'win32') return '';
  const candidates = [
    'C:\\Program Files\\Git\\bin\\bash.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Git', 'bin', 'bash.exe'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || '';
}

fs.mkdirSync(JOBS_DIR, { recursive: true });
