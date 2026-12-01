import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
  gitBash: findGitBash(),
};

// Prefer the native claude.exe inside the global npm install so we can spawn it without a shell.
function findClaudeBin() {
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
