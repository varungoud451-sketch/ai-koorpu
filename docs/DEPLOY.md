# Deploying AI Koorpu

AI Koorpu is one Docker image (see `Dockerfile`): Node 22, ffmpeg/ffprobe, whisper.cpp speech-to-text with its
model, fonts, and the Claude Code CLI (npm package `@anthropic-ai/claude-code`), which runs every agent.

## What the server needs

| Resource | Minimum | Why |
|---|---|---|
| Memory | **2 GB** | ffmpeg rendering at 1080×1920 plus whisper.cpp; 1 GB runs out of memory while rendering |
| CPU | 2 shared vCPUs | an edit takes about 3–8 minutes on 2 vCPUs |
| Disk | **10 GB** persistent volume at `/data` | uploads, renders, users, Claude's state; job folders are deleted after `JOB_TTL_HOURS` (2 h) |
| Image | about 1.2 GB | ffmpeg static build + whisper model (148 MB) |
| Instances | exactly 1, always on | edits run in the server's memory queue; never scale to 0 mid-edit |

**Health check:** `GET /health` returns `OK` (liveness). `GET /api/health` adds readiness details (agent mode,
whether `ANTHROPIC_API_KEY` is set, speech-to-text, public demo), never the values themselves.

**Restart policy:** always restart on crash (`[[restart]] policy = "always"` in `fly.toml`,
`restartPolicyType: ALWAYS` in `railway.json`; Render restarts crashed services by itself). The Docker image also
has a `HEALTHCHECK`.

## Secrets (set them in the host's dashboard, never in git)

| Variable | Required | Notes |
|---|---|---|
| `ANTHROPIC_API_KEY` | **yes** | the agents run on this backend key. In production the server refuses to start without it, so no personal Claude login is ever used. Set a monthly spending limit in the Anthropic Console. |
| `SESSION_SECRET` | yes | long random string (Render can generate it) |
| `PUBLIC_URL` | yes | e.g. `https://ai-koorpu.fly.dev`, used for the Google sign-in redirect |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | for Google sign-in | add `<PUBLIC_URL>/auth/google/callback` as a redirect URI in Google Cloud |
| `DEMO_MODE=true` | recommended for judges | shows "Continue as guest (demo)" |
| `PUBLIC_DEMO=true` | **yes on the public site** | 100 MB per edit, 90 s videos, per-IP rate limits, daily edit caps (all configurable, see `.env.example`) |

Everything else has safe defaults; `.env.example` documents every setting.

## Option A: Fly.io (config included: `fly.toml`)

1. Install `flyctl` and sign in: `fly auth login`.
2. `fly launch --no-deploy --copy-config` (keeps `fly.toml`: region `sin`, 2 shared CPUs, 2 GB RAM).
3. `fly volumes create koorpu_data --size 10 --region sin`
4. `fly secrets set ANTHROPIC_API_KEY=... SESSION_SECRET=... GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=...`
5. Edit `PUBLIC_URL` in `fly.toml` to your app address, then `fly deploy`.
6. Check `https://<app>.fly.dev/health` says `OK`.

## Option B: Render (config included: `render.yaml`)

1. In Render: **New > Blueprint**, pick the GitHub repo. It reads `render.yaml`.
2. Plan **Standard** (2 GB RAM) with a 10 GB disk at `/data` (already in the blueprint).
3. Fill in `ANTHROPIC_API_KEY`, `PUBLIC_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` when asked.
   `SESSION_SECRET` is generated for you.
4. Deploy; Render checks `/health` before switching traffic.

## Option C: Railway (config included: `railway.json`)

1. **New Project > Deploy from GitHub repo**. Railway builds the `Dockerfile` and uses `/health` with restart
   policy ALWAYS.
2. Add a **Volume** mounted at `/data` (10 GB) and pick at least 2 GB memory.
3. Variables: `NODE_ENV=production`, `DATA_DIR=/data`, `PORT=8080`, `AUTH_REQUIRED=true`, `DEMO_MODE=true`,
   `PUBLIC_DEMO=true`, `ANTHROPIC_API_KEY`, `SESSION_SECRET`, `PUBLIC_URL`, Google keys.
4. **Settings > Networking > Generate Domain**, put that address in `PUBLIC_URL`, redeploy.

## Free option for the demo: your own computer + Cloudflare link

Double-click **Start Public Demo.bat**. It starts the app with `PUBLIC_DEMO=true` and opens a free
`https://….trycloudflare.com` link (new every time). This runs on your computer with your own Claude sign-in, so it
costs nothing, but the site is only online while the computer and both windows stay open.

## "Replay a sample run"

`replay/` holds a real agent-team run (trace, plan snapshots, reference and result video) recorded with
`node scripts/record-replay.js <reference.mp4> <footage.mp4>`. It ships inside the image and is served read-only at
`/replay` without sign-in, labelled as a replay, so judges see a full run even if live rendering is slow.

## Test the image locally

```
docker build -t ai-koorpu .
docker run --rm -p 8080:8080 -e ANTHROPIC_API_KEY=... -e SESSION_SECRET=local-test -e AUTH_REQUIRED=false -e NODE_ENV=development -v koorpu-data:/data ai-koorpu
```
