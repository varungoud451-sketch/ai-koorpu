# AI Koorpu

Upload a **reference video** and your **raw footage**. AI Koorpu learns the reference's *style* (cut rhythm, hook,
captions, punch-ins, B-roll habits, colour, sound) and applies it to your *whole* footage. The reference never sets the
length: a 25-second reference with 3 minutes of raw footage gives you an edit of all the meaningful footage, with
pauses, filler words and retakes removed. Then ask the assistant for changes and get a new version each time
(up to 5 revisions per edit).

## How an edit works

1. **Prepare (server):** speech-to-text with word timings (ffmpeg's built-in `whisper` filter, runs locally) and pause
   detection for the reference and every clip → `transcript/`.
2. **Analyse + plan (Claude Code, headless):** Claude studies the reference and writes `style_profile.json` (rules such as
   "B-roll for 1.5–2.5 s on key nouns, about every 7 s", never reference timestamps), reads the transcripts, and writes
   `plan.json`: the cut list over the full footage, captions, punch-ins, B-roll, sound effects and grade.
3. **Optional internet assets:** if the user turned this on, Claude lists what it wants in `asset_requests.json` and
   stops. The app shows an approval card. On **Approve**, the *server* (never Claude) searches Pexels, Pixabay and
   Unsplash through their official APIs, checks every file, and saves it to `assets/` with credits in `manifest.json`.
   On **Skip**, after 10 minutes without an answer, or if nothing is found, the edit continues with the footage only.
4. **Render:** `koorpu-build --render` (a local helper in `server/tools/build.js`) turns `plan.json` into word-timed
   captions (`captions.ass`) and one ffmpeg render → `output.mp4`.

**Safety:** Claude can only run `ffmpeg`, `ffprobe`, `mkdir`, `ls` and `koorpu-build`, plus file tools in the job folder.
Web tools are disabled, and the `ffmpeg`/`ffprobe` it sees are wrappers (`server/bin/`) that block every URL and network
protocol and only let inputs read local files. Downloaded assets are allow-listed by domain, verified by their first
bytes (JPEG/PNG/WebP/MP4/WebM only), capped at 50 MB each and 20 per job, and never executed.

## Run it

**Easiest:** double-click **`Start AI Koorpu.bat`** in this folder. It starts the server and opens the app in your
browser. Close the black window to stop it.

Or from a terminal: you need Node.js 20+, ffmpeg 8+ (with the `whisper` filter, as in the Gyan "full" build), and
Git for Windows (Claude Code uses Git Bash for its shell).

```powershell
npm install
```

```powershell
npm start
```

Then open **http://localhost:3000**. `npm start` builds the web app first, then starts the server.

### Speech model (once)

Put a whisper.cpp model at `models/ggml-base.bin` (about 148 MB, from huggingface.co/ggerganov/whisper.cpp). Without
it, edits still work but cut on pauses only, with no word-timed captions. For Telugu or mixed-language speech, use a
larger model (for example `ggml-small.bin`) and set `WHISPER_MODEL` and `WHISPER_LANGUAGE` in `.env`.

### Signing in to Claude (once)

The AI runs through Claude Code, which must be signed in. Use **one** of these:

1. **Your Claude account (Pro/Max):** run the line below, sign in in the browser that opens, and click **Authorize**.
   The sign-in is saved in `.claude-home/` inside this project (git ignores it).
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\login.ps1
   ```
2. **An API key:** copy `.env.example` to `.env` and paste your key after `ANTHROPIC_API_KEY=`.

### Stock sources (optional)

For the "add B-roll and images from the internet" option, add any of these free keys to `.env`. A missing key just
skips that source.

| Source | Key in `.env` | Get one |
| --- | --- | --- |
| Pexels (photos + videos) | `PEXELS_API_KEY` | pexels.com/api |
| Pixabay (photos + videos) | `PIXABAY_API_KEY` | pixabay.com/api/docs |
| Unsplash (photos) | `UNSPLASH_ACCESS_KEY` | unsplash.com/developers |

## Change the editing prompts

The instructions Claude follows are plain files you can replace without touching code:

- `prompts/edit.md`: analyse the reference, plan, and render (or stop for asset approval)
- `prompts/finish.md`: finish the plan with approved assets and render
- `prompts/revise.md`: chat revisions

Placeholders filled in for you: `{{REFERENCE}}`, `{{FOOTAGE_LIST}}`, `{{TRANSCRIPTS}}`, `{{OUTPUT_LENGTH}}`,
`{{ASSET_MODE}}`; in `finish.md` `{{ASSET_SUMMARY}}`; in `revise.md` `{{MESSAGE}}`, `{{VERSION}}`, `{{HISTORY}}`.
To show progress in the app, have the prompt print `STAGE: analysing_reference`, `STAGE: reading_footage`,
`STAGE: planning`, `STAGE: rendering`. Revisions should end with `REPLY: <short message for the user>`.

## Settings (`.env`)

| Name | Default | What it does |
| --- | --- | --- |
| `PORT` | `3000` | Web server port |
| `ANTHROPIC_API_KEY` | empty | Use an API key instead of the Claude sign-in |
| `CLAUDE_MODEL` | empty | Model for the editor (empty = Claude Code default) |
| `CLAUDE_BIN` | auto | Path to the Claude Code CLI (default: the copy in `node_modules`) |
| `PEXELS_API_KEY`, `PIXABAY_API_KEY`, `UNSPLASH_ACCESS_KEY` | empty | Stock sources for approved internet assets |
| `WHISPER_MODEL` | `models/ggml-base.bin` | Speech-to-text model |
| `WHISPER_LANGUAGE` | `auto` | Speech language (`en`, `te`, `hi`, …) |
| `JOB_TIMEOUT_MIN` | `15` | Stop each Claude run after this many minutes |
| `JOB_TTL_HOURS` | `2` | Delete job folders after this many hours |

## API

| Method & path | What it does |
| --- | --- |
| `GET /api/config` | Which stock sources are configured, and whether speech-to-text is available |
| `POST /api/jobs` | Multipart upload: `reference` (1 file, ≤200 MB) + `footage` (many, ≤1 GB total), optional fields `outputLength` (`footage`, `60`, `90`, `180`) and `allowInternet` (`true`/`false`). Returns `{ jobId }` |
| `POST /api/drafts` | Step-by-step upload used by the web app: create a draft |
| `POST /api/drafts/:id/files` | Add `footage` or replace `reference` (one request per file, with progress) |
| `DELETE /api/drafts/:id/files/reference` · `/footage/:index` · `/footage` | Remove the reference, one clip, or all clips |
| `POST /api/drafts/:id/start` | `{ outputLength, allowInternet }` → start editing. Returns `{ jobId }` |
| `GET /api/jobs/:id` | Status (`queued`, `running`, `awaiting_approval`, `done`, `error`), stage, progress, proposed assets, credits |
| `POST /api/jobs/:id/assets` | `{ approve: true \| false }`: answer the asset approval card |
| `GET /api/jobs/:id/events` | Server-Sent Events: `status` and live `log` lines |
| `GET /api/jobs/:id/result?v=N` | Download version N (latest by default). `&inline=1` to play in the browser |
| `GET /api/jobs/:id/reference` | The uploaded reference video |
| `POST /api/jobs/:id/chat` | `{ message }` → adjusts the plan, re-renders, returns `{ reply, version }`. Max 5 per job |

Uploads stream straight to disk. One Claude run happens at a time; others wait in a queue (a job waiting for
approval does not hold the queue).

## Project layout

```
server/        Express API: upload.js, worker.js (runs Claude), jobs.js, media.js (transcripts), assets.js (stock fetcher), cleanup.js
server/bin/    Network-blocking ffmpeg/ffprobe wrappers and koorpu-build, put first on Claude's PATH
server/tools/  build.js: plan.json → captions.ass + render
prompts/       edit.md, finish.md, revise.md
web/           React + Tailwind frontend (built to web/dist)
scripts/       make-samples.js, make-test-media.js (25 s reference + 3 min talking clip), e2e-test.js, long-test.js, login.ps1
models/        Speech model (git-ignored)
jobs/          One folder per job (auto-deleted after 2 hours)
```

## Test

```powershell
node scripts/make-test-media.js
```

```powershell
node scripts/long-test.js footage
```

The first makes a 25-second reference and a ~3.5-minute talking clip in `samples/long/`. The second (with the server
running) runs a real edit and checks the output is longer than the reference. Add `internet approve` or
`internet skip` to test the approval flow, or replace `footage` with `60`, `90` or `180` to test a length limit.
`npm test` runs the quick upload checks and a small edit.
