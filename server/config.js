import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { PLANS } from '../src/config/plans.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Everything that must survive restarts (jobs, users, Claude's state) lives under DATA_DIR.
// In production this is a persistent volume (e.g. /data); locally it defaults to the project folder.
// The full long path: on Windows a short 8.3 path (C:\Users\ABCDEF~1\…) makes Claude refuse the agents' file-write
// permissions, because its rules are matched against the long path.
function realDir(p) {
  try {
    fs.mkdirSync(p, { recursive: true });
    return fs.realpathSync.native(p);
  } catch {
    return p;
  }
}
export const DATA_DIR = realDir(path.resolve(process.env.DATA_DIR || ROOT));
export const JOBS_DIR = path.join(DATA_DIR, 'jobs');
export const PROMPTS_DIR = path.join(ROOT, 'prompts');
export const WEB_DIST = path.join(ROOT, 'web', 'dist');

const MB = 1024 * 1024;
function intEnv(name, d, min, max) {
  const n = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
}
const isWin = process.platform === 'win32';
export const isProduction = process.env.NODE_ENV === 'production';

export const config = {
  port: Number(process.env.PORT) || 3000,
  host: process.env.HOST || '0.0.0.0',
  // Public address of the site, used for the Google login redirect (e.g. https://ai-koorpu.fly.dev).
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/+$/, ''),
  referenceMaxBytes: 200 * MB,
  footageMaxBytes: 1024 * MB,
  jobTimeoutMs: (Number(process.env.JOB_TIMEOUT_MIN) || 15) * 60 * 1000,
  jobTtlMs: (Number(process.env.JOB_TTL_HOURS) || 2) * 60 * 60 * 1000,
  maxRevisions: 5,
  // Free edits per signed-in user (counted on the server).
  freeEdits: Number.isFinite(Number(process.env.FREE_EDITS)) && process.env.FREE_EDITS !== '' ? Number(process.env.FREE_EDITS) : PLANS.free.edits,
  // Editing notes for paid plans only (server/plans.js). Off by default so everyone can use notes during the hackathon.
  notesPaidOnly: /^(1|true|yes)$/i.test(process.env.NOTES_PAID_ONLY || ''),
  // Google login. When GOOGLE_CLIENT_ID is empty (local use), login is off and everything runs as one local user.
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  },
  sessionSecret: process.env.SESSION_SECRET || '',
  // Razorpay (payments): Key ID + Key Secret from dashboard.razorpay.com → Account & Settings → API Keys.
  // Only rzp_test_… keys are used (test mode, no real money). rzp_live_… keys are refused in server/payments.js.
  razorpay: /^rzp_(test|live)_\w+$/.test((process.env.RAZORPAY_KEY_ID || '').trim()) && (process.env.RAZORPAY_KEY_SECRET || '').trim()
    ? { keyId: process.env.RAZORPAY_KEY_ID.trim(), keySecret: process.env.RAZORPAY_KEY_SECRET.trim() }
    : { keyId: '', keySecret: '' },
  // Direct UPI payments (free, no payment company): buyers scan a QR for this UPI ID, then enter the UPI transaction
  // ID (UTR); the owner checks their UPI app and approves. Used when Razorpay keys are not set.
  upi: /^[\w.-]{2,256}@[a-z][a-z0-9]{1,63}$/i.test((process.env.UPI_ID || '').trim())
    ? { id: process.env.UPI_ID.trim(), name: (process.env.UPI_NAME || 'AI Koorpu').replace(/[^\w .&-]/g, '').trim().slice(0, 50) || 'AI Koorpu' }
    : { id: '', name: '' },
  // Who checks UPI payments: emailed for each one, and can open /admin/payments when signed in with Google.
  paymentsEmail: (process.env.PAYMENTS_EMAIL || process.env.SMTP_USER || '').trim().toLowerCase(),
  adminEmails: (process.env.ADMIN_EMAILS || process.env.PAYMENTS_EMAIL || process.env.SMTP_USER || '')
    .split(',').map((e) => e.trim().toLowerCase()).filter(Boolean),
  // Google Sheet for the sign-up list (Google sign-ins + Pricing waitlist): a Google Apps Script web app URL.
  sheetsWebhookUrl: /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test((process.env.SHEETS_WEBHOOK_URL || '').trim())
    ? process.env.SHEETS_WEBHOOK_URL.trim()
    : '',
  claudeModel: process.env.CLAUDE_MODEL || '',
  claudeBin: process.env.CLAUDE_BIN || findClaudeBin(),
  // Tests only: extra arguments before Claude's own (e.g. CLAUDE_BIN=node + ["fake-claude.js"]). JSON array.
  claudeBinArgs: (() => {
    try {
      const a = JSON.parse(process.env.CLAUDE_BIN_ARGS || '[]');
      return Array.isArray(a) ? a.map(String) : [];
    } catch {
      return [];
    }
  })(),
  // Claude Code's state (and, locally, its sign-in) lives under DATA_DIR/.claude-home.
  claudeConfigDir: process.env.CLAUDE_HOME || path.join(DATA_DIR, '.claude-home'),
  gitBash: findGitBash(),
  // Local speech-to-text (ffmpeg whisper filter). Empty when the model file is missing.
  whisperModel: findFile(process.env.WHISPER_MODEL || path.join(ROOT, 'models', 'ggml-base.bin')),
  whisperLanguage: process.env.WHISPER_LANGUAGE || 'auto',
  // whisper.cpp command-line tool, used when ffmpeg has no whisper filter (the Linux Docker image).
  // Preferred speech engine: faster-whisper (Python). With an NVIDIA GPU (+ cuBLAS/cuDNN): the large model in float16,
  // accurate for Telugu and fast. Otherwise CPU int8 with a model no smaller than "small" (Telugu fails on tiny/base).
  // Used when Python + the model are already on disk; else the ffmpeg whisper filter / whisper-cli above.
  fasterWhisper: {
    python: process.env.FW_PYTHON ?? (isWin ? 'python' : 'python3'),
    device: process.env.FW_DEVICE || 'auto', // auto | cuda | cpu
    gpuModel: process.env.FW_GPU_MODEL || 'large-v3',
    cpuModel: process.env.FW_MODEL || 'small',
    cpuCompute: process.env.FW_COMPUTE || 'int8',
    gpuWorkers: Number(process.env.FW_GPU_WORKERS) || 2,
  },
  whisperCli: process.env.WHISPER_CLI || (!isWin && fs.existsSync('/usr/local/bin/whisper-cli') ? '/usr/local/bin/whisper-cli' : ''),
  // Real ffmpeg/ffprobe for the network guard in server/bin (forward slashes for Git Bash).
  ffmpegPath: findOnPath('ffmpeg'),
  ffprobePath: findOnPath('ffprobe'),
  // Fonts for captions/cards: Windows fonts locally, Liberation/DejaVu on Linux servers.
  fontFile: process.env.FONT_FILE || (isWin ? 'C:/Windows/Fonts/arialbd.ttf' : firstExisting([
    '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  ])),
  fontsDir: process.env.FONTS_DIR || (isWin ? 'C:/Windows/Fonts' : '/usr/share/fonts'),
  approvalTimeoutMs: (Number(process.env.APPROVAL_TIMEOUT_MIN) || 10) * 60 * 1000,
  // The agent team (server/agents.js). AGENT_MODE=single runs the older one-agent editor instead.
  agentMode: /^single$/i.test(process.env.AGENT_MODE || '') ? 'single' : 'team',
  agents: {
    maxTurns: intEnv('AGENT_MAX_TURNS', 12, 1, 50),
    maxTurnsPerAgent: intEnv('AGENT_MAX_TURNS_PER_AGENT', 2, 1, 10),
    criticFixPasses: intEnv('CRITIC_FIX_PASSES', 1, 0, 3),
    // Speech-to-text quality (0–1) below which the user is asked to confirm the transcript ("Needs your input").
    transcriptConfirmBelow: Math.min(1, Math.max(0, Number(process.env.TRANSCRIPT_CONFIRM_BELOW ?? 0.55))),
  },
  // Public demo limits (PUBLIC_DEMO=true): small uploads, short videos, per-IP rate limits and a daily job cap.
  publicDemo: /^(1|true|yes|on)$/i.test(process.env.PUBLIC_DEMO || ''),
  demoLimits: {
    maxUploadBytes: intEnv('DEMO_MAX_UPLOAD_MB', 100, 1, 2048) * MB,
    maxVideoSeconds: intEnv('DEMO_MAX_VIDEO_SECONDS', 90, 5, 3600),
    jobsPerIpPerDay: intEnv('DEMO_JOBS_PER_IP_PER_DAY', 3, 1, 1000),
    jobsPerDay: intEnv('DEMO_JOBS_PER_DAY', 40, 1, 100000),
    requestsPerIpPerMinute: intEnv('DEMO_REQUESTS_PER_IP_PER_MINUTE', 120, 10, 10000),
  },
  // Stock sources the server may search when the user approves internet assets.
  assetKeys: {
    pexels: process.env.PEXELS_API_KEY || '',
    pixabay: process.env.PIXABAY_API_KEY || '',
    unsplash: process.env.UNSPLASH_ACCESS_KEY || '',
  },
};

const flag = (v) => /^(1|true|yes|on)$/i.test(String(v || '').trim());
/** Google OAuth client configured? */
export const googleConfigured = Boolean(config.google.clientId && config.google.clientSecret);
/**
 * AUTH_REQUIRED=true: visitors must sign in (Google, or guest in demo mode) before using the Studio and the API.
 * When AUTH_REQUIRED is not set at all, sign-in is required only if Google is configured (older behaviour).
 */
export const authRequired = process.env.AUTH_REQUIRED === undefined ? googleConfigured : flag(process.env.AUTH_REQUIRED);
/** DEMO_MODE=true: the sign-in page also offers "Continue as guest (demo)". */
export const demoMode = flag(process.env.DEMO_MODE);
// Free showcase hosting (e.g. Render's free plan): the site, sign-in, pricing, Replay and WhatsApp work, but live
// edits are switched off (they need ~2 GB RAM and an ANTHROPIC_API_KEY). No API key is needed in this mode.
export const editingDisabled = flag(process.env.EDITING_DISABLED);
// Kept for existing checks: "sign-in is required on this server".
export const authEnabled = authRequired;

// Deployed: the agents must run on the server's ANTHROPIC_API_KEY, never on someone's personal Claude login.
if (isProduction && !process.env.ANTHROPIC_API_KEY && !process.env.CLAUDE_BIN && !editingDisabled) {
  console.error('ANTHROPIC_API_KEY is required in production: the agents run with the backend API key, not a personal login.');
  process.exit(1);
}

if (!config.sessionSecret) {
  if (isProduction && authRequired) {
    console.error('SESSION_SECRET is required in production. Set it to a long random string.');
    process.exit(1);
  }
  // Local only: generate once and keep it in the data folder so sign-ins survive restarts.
  const secretFile = path.join(DATA_DIR, '.session-secret');
  try {
    config.sessionSecret = fs.readFileSync(secretFile, 'utf8').trim();
  } catch {
    /* first run */
  }
  if (!config.sessionSecret) {
    config.sessionSecret = crypto.randomBytes(32).toString('hex');
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(secretFile, config.sessionSecret, { mode: 0o600 });
  }
}

/** ffmpeg filter-safe path: forward slashes and an escaped drive colon (C\:/...). */
export const ffPath = (p) => String(p).replace(/\\/g, '/').replace(/^([A-Za-z]):/, '$1\\:');

function firstExisting(list) {
  return list.find((p) => fs.existsSync(p)) || list[0];
}

function findFile(p) {
  return p && fs.existsSync(p) ? path.resolve(p) : '';
}

function findOnPath(name) {
  try {
    const cmd = isWin ? 'where' : 'which';
    const found = execFileSync(cmd, [name], { encoding: 'utf8' }).split(/\r?\n/).find((l) => l.trim().toLowerCase().endsWith(isWin ? '.exe' : name));
    return found ? found.trim().replace(/\\/g, '/') : name;
  } catch {
    return name;
  }
}

// The native claude binary from the project's own node_modules (no shell needed to spawn it).
function findClaudeBin() {
  const mods = path.join(ROOT, 'node_modules', '@anthropic-ai');
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  const candidates = isWin
    ? [path.join(mods, 'claude-code', 'bin', 'claude.exe'), path.join(mods, `claude-code-win32-${arch}`, 'claude.exe')]
    : [
        path.join(mods, `claude-code-${process.platform}-${arch}`, 'claude'),
        path.join(mods, `claude-code-${process.platform}-${arch}-musl`, 'claude'),
        path.join(mods, 'claude-code', 'bin', 'claude.exe'),
      ];
  if (isWin) {
    candidates.push(
      path.join(process.env.APPDATA || '', 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'),
      path.join(process.env.USERPROFILE || '', '.local', 'bin', 'claude.exe'),
    );
  }
  return candidates.find((p) => fs.existsSync(p) && fs.statSync(p).size > 1024 * 1024) || 'claude';
}

// Claude Code on Windows runs its Bash tool through Git Bash.
function findGitBash() {
  if (!isWin) return '';
  const candidates = [
    'C:\\Program Files\\Git\\bin\\bash.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Git', 'bin', 'bash.exe'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || '';
}

fs.mkdirSync(JOBS_DIR, { recursive: true });
