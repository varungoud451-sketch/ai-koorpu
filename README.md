# AI Koorpu · కూర్పు

Upload a **reference video** and your **raw footage**. AI Koorpu studies the reference (cut pace, captions,
colour, zooms, music energy) and edits your footage the same way. Then ask the assistant for changes
("make the cuts faster") and get a new version each time (up to 5 revisions per edit).

Under the hood, the server runs **Claude Code headless** (`claude -p`) inside a folder for each job.
Claude uses **ffmpeg** to look at both videos, writes `plan.json`, and renders `output.mp4`.

## Run it

**Easiest:** double-click **`Start AI Koorpu.bat`** in this folder. It starts the server and opens the app in your
browser. Close the black window to stop it.

Or from a terminal: you need Node.js 20+, ffmpeg, and Git for Windows (Claude Code uses Git Bash for its shell).

```powershell
npm install
```

```powershell
npm start
```

Then open **http://localhost:3000**. `npm start` builds the web app first, then starts the server.

### Signing in to Claude (once)

The AI runs through Claude Code, which must be signed in. Use **one** of these:

1. **Your Claude account (Pro/Max):** run the line below, sign in in the browser that opens, and click **Authorize**.
   The sign-in is saved in `.claude-home/` inside this project (git ignores it).
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\login.ps1
   ```
2. **An API key:** copy `.env.example` to `.env` and paste your key after `ANTHROPIC_API_KEY=`.

## Change the editing prompt

The instructions Claude follows live in two plain files, so you can replace them without touching code:

- `prompts/edit.md`: the first edit
- `prompts/revise.md`: chat revisions

Placeholders filled in for you: `{{REFERENCE}}`, `{{FOOTAGE_LIST}}`, and for revisions also
`{{MESSAGE}}`, `{{VERSION}}`, `{{HISTORY}}`. If your prompt has no placeholders, the file list is added at the end.
To show progress in the app, have the prompt print `STAGE: analysing_reference`, `STAGE: reading_footage`,
`STAGE: planning`, `STAGE: rendering` (the app also guesses the stage from the ffmpeg commands).
Revisions should end with a line `REPLY: <short message for the user>`.

## Settings (`.env`)

| Name | Default | What it does |
| --- | --- | --- |
| `PORT` | `3000` | Web server port |
| `ANTHROPIC_API_KEY` | empty | Use an API key instead of the Claude sign-in |
| `CLAUDE_MODEL` | empty | Model for the editor (empty = Claude Code default) |
| `CLAUDE_BIN` | auto | Path to the Claude Code CLI (default: the copy in `node_modules`) |
| `JOB_TIMEOUT_MIN` | `15` | Stop an edit after this many minutes |
| `JOB_TTL_HOURS` | `2` | Delete job folders after this many hours |

## API

| Method & path | What it does |
| --- | --- |
| `POST /api/jobs` | Multipart upload: `reference` (1 file, ≤200 MB) + `footage` (many, ≤1 GB total). Starts the edit. Returns `{ jobId }` |
| `POST /api/drafts` | Step-by-step upload used by the web app: create a draft |
| `POST /api/drafts/:id/files` | Add `footage` or replace `reference` (one request per file, with progress) |
| `DELETE /api/drafts/:id/files/reference` · `/footage/:index` · `/footage` | Remove the reference, one clip, or all clips |
| `POST /api/drafts/:id/start` | Start editing the draft. Returns `{ jobId }` |
| `GET /api/jobs/:id` | Status, stage, progress, version |
| `GET /api/jobs/:id/events` | Server-Sent Events: `status` and live `log` lines |
| `GET /api/jobs/:id/result?v=N` | Download version N (latest by default). `&inline=1` to play in the browser |
| `GET /api/jobs/:id/reference` | The uploaded reference video |
| `POST /api/jobs/:id/chat` | `{ message }` → adjusts the plan, re-renders, returns `{ reply, version }`. Max 5 per job |

Uploads stream straight to disk. One edit runs at a time; others wait in a queue.
Claude may only use `ffmpeg`, `ffprobe`, `mkdir`, `ls` and file tools inside the job folder.

## Project layout

```
server/      Express API: upload.js (streamed uploads), worker.js (runs Claude), jobs.js (state + events), cleanup.js
prompts/     edit.md and revise.md: the instructions Claude follows
web/         React + Tailwind frontend (built to web/dist)
scripts/     make-samples.js (test videos), e2e-test.js (full test), login.ps1 (Claude sign-in)
jobs/        One folder per job (auto-deleted after 2 hours)
```

## Test

```powershell
npm run samples
```

```powershell
npm test
```

The first makes small test videos in `samples/`. The second (with the server running) checks upload
validation, runs a real edit, follows the live log and downloads the result. Set `QUICK=1` to skip the AI edit.
