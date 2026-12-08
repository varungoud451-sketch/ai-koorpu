# AI Koorpu: detailed reference

Product details that the main [README](../README.md) leaves out: how a single edit runs, online media, sign-in, payments,
notifications, prompts, the full API and every test.

Upload a **reference video** and your **raw footage**. AI Koorpu learns the reference's *style* (cut rhythm, hook,
captions, punch-ins, B-roll habits, colour, sound) and applies it to your *whole* footage. The reference never sets the
length: a 25-second reference with 3 minutes of raw footage gives you an edit of all the meaningful footage, with
pauses, filler words and retakes removed. Then ask the assistant for changes and get a new version each time
(up to 5 revisions per edit).

## How an edit works

1. **Prepare (server):** speech-to-text with word timings (faster-whisper, runs locally) and pause detection for the
   reference and every clip → `transcript/`. Each transcript is checked for repetition loops and lost sentences; when
   Telugu/Tenglish speech comes out broken, it is redone in English mode (marked `englishFallback` in the index).
   At the same time the server scans the reference **frame by frame** (`server/refscan.js`): every cut (including slow
   fades), each shot's measured look (black & white, colour tint, flash), contact sheets with 3 frames per shot, the
   opening at 5 fps and an overview → `ref/`.

2. **Analyse + plan (Claude Code, headless):** Claude reads every contact sheet, writes `ref_breakdown.json` (one entry per
   reference shot plus its "signature moves"), mirrors that structure in the plan (per-shot `look`, `flashIn`, graphic
   end cards, `captions.style: "stacked"`, corner `overlays`), and compares its render with the reference before finishing.
   It also writes `style_profile.json` (rules such as
   "B-roll for 1.5–2.5 s on key nouns, about every 7 s", never reference timestamps), reads the transcripts, and writes
   `plan.json`: the cut list over the full footage, captions, punch-ins, B-roll, sound effects and grade.
3. **Optional online photos and videos** (toggle "Let AI Koorpu find photos and videos online", off by default): Claude
   lists what it wants in `asset_requests.json` and stops. It never touches the internet. The *server* then searches the
   providers, keeps the top 3 openly licensed results per request, and caches their thumbnails. The approval card lets the
   user pick one per moment, skip it, or paste their own link ("Approve and download" / "Skip all", auto-skip after 10 minutes).
   Only the chosen items are downloaded. Anything not filled gets a generated graphic (`server/graphics.js`, the hook for
   the future Graphics Engine). The job never fails because of assets.
4. **Render:** `koorpu-build --render` (a local helper in `server/tools/build.js`) turns `plan.json` into word-timed
   captions (`captions.ass`) and one ffmpeg render → `output.mp4`.

**Safety:** Claude can only run `ffmpeg`, `ffprobe`, `mkdir`, `ls` and `koorpu-build`, plus file tools in the job folder.
Web tools are disabled, and the `ffmpeg`/`ffprobe` it sees are wrappers (`server/bin/`) that block every URL and network
protocol. Every server-side download (`server/safefetch.js`) is http/https only. DNS is resolved, and every address must be
public: localhost, private, link-local, CGNAT and metadata ranges are blocked, and the connection is pinned to the checked IP.
The check repeats after every redirect (max 3). There is a 20 s timeout, a 50 MB cap per file and 20 files per job. Each file's
real type is verified by magic bytes and ffprobe, then re-encoded by ffmpeg (videos to H.264 without audio, images to JPEG
without metadata). Nothing downloaded is ever executed.

### Online media providers (`server/providers/`)

Each provider implements `search(query, type)` and returns normalised results (`id, type, title, thumbnail_url,
download_url, creator, license, license_url, source_url, provider`). They are tried in this order; one that fails or
rate-limits is skipped for the rest of the job.

| # | Provider | Key | Notes |
| --- | --- | --- | --- |
| 1 | Wikimedia Commons | none | MediaWiki API; licence read from `extmetadata`; sends a User-Agent with `ASSET_CONTACT` |
| 2 | Openverse | none | Images only; commercial-use licences |
| 3 | NASA Image and Video Library | none | Public domain |
| 4 | Internet Archive | none | advancedsearch + metadata; PD/CC items only |
| 5 | Pexels, Pixabay, Unsplash | optional | Enabled only when the key is in `.env` |
| 6 | Your links | n/a | Pasted in the approval card; checked like every other download |

Licence filter: only public domain, CC0, CC BY and CC BY-SA. Anything NC, ND or unknown is rejected. The keyed stock sites'
own free licences are accepted only when you add their keys. Every file's licence goes into `assets/manifest.json` and
`credits.txt` (downloadable on the result screen).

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

### Online media contact (recommended)

Set `ASSET_CONTACT` in `.env` to an email or URL. Wikimedia asks API clients to identify themselves; it is sent only to the
media providers. Pexels/Pixabay/Unsplash keys are optional extras.

## Pages and sign-in

| Page | Who can open it |
| --- | --- |
| `/` Home, `/showcase`, `/pricing`, `/about`, `/terms`, `/privacy`, `/v/<token>` | Everyone |
| `/signin` | Everyone (signed-in users are sent on to `/studio`) |
| `/studio`, `/edits`, `/settings` | Signed-in users only. Signed-out visitors are redirected by the server to `/signin?next=…` and returned there after signing in |

"Start editing" (Home) and "Start free" (nav) go to `/studio` when signed in, otherwise to `/signin`. Every `/api/jobs`,
upload and chat route also returns **401** without a session, so the protection is server-side, not just in the UI.

Two switches in `.env`:

| Setting | Effect |
| --- | --- |
| `AUTH_REQUIRED=true` | Normal production mode: sign-in is required as above. Each account gets `FREE_EDITS` edits (default 3), counted on the server. |
| `AUTH_REQUIRED=false` | No sign-in: one local user with no limit. For your own computer only; in production the API refuses to run like this. |
| `DEMO_MODE=true` | The sign-in page also shows **Continue as guest (demo)**. Guests get the same 3 edits, tracked per browser session (closing the browser ends the guest account), and a "Demo mode" badge in the nav. |
| `DEMO_MODE=false` | The guest button is hidden and guest sign-in is refused by the server. |

If `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` are empty, the Google button is shown disabled with a short note, and guest
access (in demo mode) still works.

### Showcase, Pricing waitlist and the sign-up list

- **Showcase** (`/showcase`, and 4 videos on Home) lists finished edits from `showcase/showcase.json` (git-ignored, with
  the video files next to it). Add only edits the people in them agreed to show:
  `node scripts/add-to-showcase.js <jobId> --title "Back pain explainer" --category clinics --language Telugu`
  (categories: clinics, podcasts, education, business, creators; `--version 2`, `--no-before`; `--list`, `--remove <id>`).
  It copies the edit, a short raw "before" clip and a poster frame. With no videos the page shows a "coming soon" card.
- **Pricing** (`/pricing`): prices and edit counts live in `server/products.js` (the page reads `GET /api/plans`; texts in
  `web/src/data/plans.js`). **Free**: 3 edits with an "AI Koorpu" watermark. **Feel It**: ₹25 once, 3 edits without the
  watermark, once per account. **Pro / Max**: ₹499 / ₹1,499 for 30 days (30 / 100 edits) or a year. Every payment is
  one-time (no auto-renew). Paid edits are used before free ones. Without Razorpay keys the buttons open the UPI QR
  window when `UPI_ID` is set, else a waitlist.
- **Watermark** (`server/watermark.js`): after rendering a free edit (and each of its revisions) the server burns
  "AI Koorpu" into the lower-right corner. The clean render is kept as `clean_v<N>.mp4` (never served) so revisions don't
  stack the mark.
- **Payments: Razorpay** (`server/payments.js`, Standard Checkout: UPI QR, UPI apps, cards, netbanking, wallets). The
  server creates the order from its own price, the browser opens Razorpay, and the server checks Razorpay's signature
  before adding edits. If the window is closed after paying, `POST /api/payments/sync` asks Razorpay and adds paid orders.
  Orders: `payments.json`; purchases: `users.json` (both git-ignored). Buying needs a Google account (guests are refused).
  Setup (free, no monthly fee; Razorpay keeps about 2% of each real payment):
  1. Sign up at **dashboard.razorpay.com** (Google sign-in works). Test mode is available straight away.
  2. **Account & Settings → API Keys → Generate Test Key**. Copy the Key ID (`rzp_test_…`) and Key Secret into
     `RAZORPAY_KEY_ID=` / `RAZORPAY_KEY_SECRET=` in `.env`, restart. Test payments use Razorpay's test UPI/cards; no money moves.
  3. For real money, finish Razorpay's activation (KYC, bank account, website), then generate **Live** keys and swap them in.
- **Payments: direct UPI QR** (`server/upi.js`, free, no payment company; used when the Razorpay keys are empty). Set
  `UPI_ID=` (your UPI ID) in `.env`. A plan button opens a QR for the exact amount (and "Open UPI app" on phones). After
  paying, the buyer types the 12-digit UPI transaction ID (UTR). You get an email (to `PAYMENTS_EMAIL`, default
  `SMTP_USER`) with a private "Check and approve" link: open your UPI app, find the amount and UTR, then approve or reject.
  Approving unlocks the edits and emails the buyer. All payments: `/admin/payments` when signed in with a Google account in
  `ADMIN_EMAILS` (default `SMTP_USER`). Nothing is added until you approve; each UTR can be used once.
- **Sign-up list:** every Google sign-in and waitlist email is saved once to `signups.json` (git-ignored). If
  `SHEETS_WEBHOOK_URL` is set, each one is also sent once to a Google Sheet. Setup (free): create a Google Sheet →
  Extensions → Apps Script → paste `scripts/google-sheets-signups.gs` → Deploy → New deployment → Web app, Execute as
  *Me*, Access *Anyone* → copy the `…/exec` URL into `SHEETS_WEBHOOK_URL=` and restart. Rows arrive in the **Signups** tab.
  Rows that fail to send stay in `signups.json` and are retried at the next server start (which also adds any Google
  account that signed in before the Sheet was connected).

### Google sign-in setup

1. Open **console.cloud.google.com** and create a project (for example "AI Koorpu").
2. **APIs & Services → OAuth consent screen**: choose **External**, fill in the app name and your email, save. While the app
   is in *Testing*, add your own Google address under **Test users** (only test users can sign in until you publish it).
3. **APIs & Services → Credentials → Create credentials → OAuth client ID → Web application.**
4. **Authorised JavaScript origins:** `http://localhost:3000` (and later your live URL, e.g. `https://ai-koorpu.fly.dev`).
5. **Authorised redirect URIs:** `http://localhost:3000/auth/google/callback` (and later
   `https://YOUR-LIVE-DOMAIN/auth/google/callback`). Use your real port if you changed `PORT`.
6. Copy the **Client ID** into `GOOGLE_CLIENT_ID=` and the **Client secret** into `GOOGLE_CLIENT_SECRET=` in `.env`
   (in production, set them as host secrets instead), then restart the app.

## Change the editing prompts

The instructions Claude follows are plain files you can replace without touching code:

- `prompts/edit.md`: analyse the reference, plan, and render (or stop for asset approval)
- `prompts/finish.md`: finish the plan with approved assets and render
- `prompts/revise.md`: chat revisions
- `prompts/skill.md`: learn a Style Skill from example videos (writes `style_profile.json`)
- `prompts/skill-critic.md`: score an edit against the Style Skill it used

Placeholders filled in for you: `{{REFERENCE}}`, `{{FOOTAGE_LIST}}`, `{{TRANSCRIPTS}}`, `{{OUTPUT_LENGTH}}`,
`{{ASSET_MODE}}`; in `finish.md` `{{ASSET_SUMMARY}}`; in `revise.md` `{{MESSAGE}}`, `{{VERSION}}`, `{{HISTORY}}`; in `edit.md` also
`{{STYLE_SOURCE}}` (reference video or Style Skill) and `{{MUSIC}}`.
To show progress in the app, have the prompt print `STAGE: analysing_reference`, `STAGE: reading_footage`,
`STAGE: planning`, `STAGE: rendering`. Revisions should end with `REPLY: <short message for the user>`.

## Settings (`.env`)

| Name | Default | What it does |
| --- | --- | --- |
| `PORT` | `3000` | Web server port |
| `ANTHROPIC_API_KEY` | empty | Use an API key instead of the Claude sign-in |
| `CLAUDE_MODEL` | empty | Model for the editor (empty = Claude Code default) |
| `CLAUDE_BIN` | auto | Path to the Claude Code CLI (default: the copy in `node_modules`) |
| `AUTH_REQUIRED` | `true` in `.env.example` | Require sign-in for the Studio and API (see Pages and sign-in) |
| `DEMO_MODE` | `false` | Offer "Continue as guest (demo)" on the sign-in page |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | empty | Google sign-in credentials |
| `SESSION_SECRET` | auto locally | Signs session cookies; required in production |
| `FREE_EDITS` | `3` | Free edits per account (and per guest session) |
| `ASSET_CONTACT` | empty | Contact sent in the User-Agent to media providers (Wikimedia policy) |
| `PEXELS_API_KEY`, `PIXABAY_API_KEY`, `UNSPLASH_ACCESS_KEY` | empty | Optional extra providers |
| `WHISPER_MODEL` | `models/ggml-base.bin` | Speech-to-text model |
| `WHISPER_LANGUAGE` | `auto` | Speech language (`en`, `te`, `hi`, …) |
| `JOB_TIMEOUT_MIN` | `15` | Stop each Claude run after this many minutes |
| `JOB_TTL_HOURS` | `2` | Delete job folders after this many hours (48 h for jobs that sent a watch link) |
| `EMAIL_PROVIDER` | `dry_run` | `smtp` sends real emails; `dry_run` prints them in the server log |
| `SMTP_HOST`, `SMTP_PORT` | `smtp.gmail.com`, `465` | Mail server |
| `SMTP_USER`, `SMTP_PASS` | empty | Gmail address and a Google App Password (never the real password) |
| `EMAIL_FROM_NAME` | `AI Koorpu` | Sender name |
| `WHATSAPP_PROVIDER` | empty | Not connected yet; `dry_run` prints messages, empty skips them |
| `NOTES_PAID_ONLY` | `false` | `true` limits Notes for the editor to Pro/Max plans (server answers 402 to free users); see Notes for the editor |
| `PUBLIC_URL` | empty | Address used in email links (empty = taken from the request, so tunnel links work) |

## Notes for the editor

Below the raw footage card, users can write up to 1000 characters for the editor, in English or any Indian language,
type them or speak them (microphone button, language picker; uses the browser's speech service, Chrome and Edge),
or tap example chips. How the note is used:

- The planning run (the Director, `prompts/edit.md`) gets it as `user_brief`, fenced as untrusted data, and turns it into
  `brief_checklist.json` (one concrete request per line). The note beats the reference style; hard limits (length
  setting, file rules, safety) beat the note, and the user is told. `finish.md` and `revise.md` (chat) get it too.
- After rendering, a short separate run (the Critic, `prompts/critic.md`) checks each request against the finished edit
  and writes Done, Partly done or Not possible with a reason. The result screen shows this as **Quality report → Your
  requests**; the assistant explains anything Not possible in the chat.
- Lasting style wishes may be saved as *style memory* (a fixed list such as "Prefers bigger captions", never free text,
  so no personal data). Users see and clear it in Settings.
- Safety: notes are cleaned (control and invisible characters removed), stored as plain text and shown escaped. The
  agents' file tools only work inside the job folder, and ffmpeg refuses paths outside it. Notes are deleted with the
  job's files. Tests: `node scripts/notes-test.js` (no AI) and `node scripts/notes-e2e.js` (two real edits).

**Paid-only switch (built, off for now).** `server/plans.js` lists the plans (free, pro, max) and the lowest plan for each
feature (`editing_notes: 'pro'`). With `NOTES_PAID_ONLY=true`, free users see the card with a Pro badge and a lock,
using it opens the upgrade dialog, and the server refuses notes with HTTP 402 on job creation. Pro and Max users (the
`plan` field in `users.json`) and the local user keep it. Default `false`: everyone can use notes.

## Notifications

On the upload screen, **Notify me** sends an email when the edit is ready (off until you switch it on, which counts as consent; Google accounts get their
address prefilled, guests type one). WhatsApp can be switched on with a phone number (+country code) and a consent tick;
the number is stored only with consent. The email has a **Watch your edit** button to `/v/<token>` (a private page with
the player, Download and Request changes), the Quality score when there is one, and an unsubscribe link. Links expire
after 48 hours, and jobs that sent a link are kept 48 hours instead of 2. If an edit fails, a short email says so and
that the edit was refunded. Email and WhatsApp are sent independently; the result screen shows what happened
("Email sent to a***@gmail.com"). Limits: 10 messages per user and 5 per address per hour.

To send real emails with Gmail (free):

1. Turn on 2-Step Verification for your Google account (myaccount.google.com → Security).
2. Open myaccount.google.com/apppasswords, type the name `AI Koorpu` and click Create.
3. Copy the 16-character password into `.env` as `SMTP_PASS` (no spaces), set `SMTP_USER` to your Gmail address
   and `EMAIL_PROVIDER=smtp`.
4. Restart the app. The startup line should say `Notifications: Email: smtp`.

## API

| Method & path | What it does |
| --- | --- |
| `GET /api/config` | Which stock sources are configured, whether speech-to-text is available, the public demo limits and whether a replay exists |
| `GET /api/health` · `/health` | Readiness details (no secret values) · liveness `OK` |
| `GET /api/jobs/:id/trace` | The agent trace: every tool call, approval, fallback, replan and turn (also streamed as SSE `trace` events) |
| `POST /api/jobs/:id/plan-review` | `{ decision: approve|change|cancel, comment }`: answer "Review the plan before rendering" |
| `POST /api/jobs/:id/transcript` | `{ decision: confirm|keep, edits }`: answer the "Needs your input" transcript card |
| `DELETE /api/account` | `{ confirm: "DELETE" }`: delete the account and its data (high risk, logged) |
| `GET /api/replay` · `/api/replay/output.mp4` | The recorded sample run (no sign-in) |
| `POST /api/jobs` | Multipart upload: `reference` (1 file, ≤200 MB) + `footage` (many, ≤1 GB total), optional fields `outputLength` (`footage`, `60`, `90`, `180`) and `allowInternet` (`true`/`false`). Returns `{ jobId }` |
| `POST /api/drafts` | Step-by-step upload used by the web app: create a draft |
| `POST /api/drafts/:id/files` | Add `footage` or replace `reference` (one request per file, with progress) |
| `DELETE /api/drafts/:id/files/reference` · `/footage/:index` · `/footage` | Remove the reference, one clip, or all clips |
| `POST /api/drafts/:id/start` | `{ outputLength, allowInternet, notes, notify, saveNotifyDefaults, music: { source: none|generated|track, mood, trackId } }` → start editing (402 if notes are Pro-only). Returns `{ jobId }` |
| `GET /api/jobs/:id` | Status (`queued`, `running`, `awaiting_approval`, `done`, `error`), stage, progress, proposed assets, credits |
| `POST /api/jobs/:id/assets` | `{ approve, selections: { [id]: { candidate: 0-2 } \| { url } \| "skip" } }`: answer the approval card |
| `GET /api/jobs/:id/thumbs/:name` | Cached candidate thumbnails for the approval card |
| `GET /api/jobs/:id/credits` | Download `credits.txt` |
| `GET /api/jobs/:id/events` | Server-Sent Events: `status` and live `log` lines |
| `GET /api/jobs/:id/result?v=N` | Download version N (latest by default). `&inline=1` to play in the browser |
| `GET /api/jobs/:id/reference` | The uploaded reference video |
| `GET/PUT /api/settings/notifications` | Your default email/WhatsApp choices |
| `GET /api/watch/:token` · `/video?v=N[&download=1]` | Watch page data and video (no sign-in; token expires after 48 h) |
| `GET/DELETE /api/settings/style` | Style memory from notes (list / forget all) |
| `GET/POST /unsubscribe/:token` | Stop notification emails to that address |
| `GET /api/jobs/:id/export` | What this job can export and what your plan allows |
| `POST /api/jobs/:id/export` | `{ format: video|srt|vtt|txt|captions_only, resolution, fps, quality, captions }` → `{ export }` (402 naming the plan when not included) |
| `GET /api/jobs/:id/exports/:exportId` · `/:index` | Export progress, then download its files |
| `GET /api/music` · `POST /api/music` | My Music library and plan limits · upload one track (`track` file + `rights=true`, mp3/wav/m4a ≤ 20 MB; 402 naming the plan) |
| `GET /api/music/:id/audio` · `PATCH`/`DELETE /api/music/:id` | Play your own track (only you) · rename · delete |
| `GET /api/music/generated/:mood` | Preview generated music (`calm`, `upbeat`) |
| `GET /api/skills` · `POST /api/skills` | Your Style Skills and limits · train one (Creator only, max 2; `name`, `brand`, `notes`, `jobs`, 1–3 `example` videos; 402 naming Creator) |
| `POST /api/skills/:id/improve` · `PATCH`/`DELETE /api/skills/:id` | Retrain with new examples · rename · delete |
| `POST /api/demo/view-as` | `{ plan }` (DEMO_MODE only): view the app as Free, Pro or Creator |
| `POST /api/jobs/:id/chat` | `{ message }` → adjusts the plan, re-renders, returns `{ reply, version }`. Max 5 per job |

Uploads stream straight to disk. One Claude run happens at a time; others wait in a queue (a job waiting for
approval does not hold the queue).

## Project layout

```
server/        Express API: upload.js, worker.js (runs Claude), jobs.js, media.js (transcripts), assets.js (search, download, verify),
               safefetch.js (SSRF-safe HTTP), graphics.js (fallback graphics), cleanup.js
server/notify/  Notifications: index.js (sends on finish), providers/email.js (Nodemailer), providers/whatsapp.js (stub),
               templates.js (HTML + text), store.js (watch/unsubscribe tokens, rate limits), validate.js
server/providers/  wikimedia, openverse, nasa, archive, stock (Pexels/Pixabay/Unsplash), licence filter
server/bin/    Network-blocking ffmpeg/ffprobe wrappers and koorpu-build, put first on Claude's PATH
server/tools/  build.js: plan.json → captions.ass + render
src/config/     plans.js: the one place plans, prices and export limits are set (server and web use it)
prompts/       edit.md (Director), finish.md, revise.md, critic.md (checks the notes' requests), skill.md, skill-critic.md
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
`npm test` runs the quick upload checks and a small edit. `node scripts/asset-safety-test.js` checks blocked URLs and private IPs,
redirects, the timeout, size and type checks, the licence filter, and provider failover, using real network calls.
`node scripts/notify-test.js` checks notifications in dry-run mode (no email leaves the PC): validation, both email
templates (saved to `test-output/email-*.html`), the 48-hour watch link, channel independence, unsubscribe and rate limits.
Add `--send-to you@gmail.com` to also send one real email when SMTP is set up.
`node scripts/payments-test.js` checks edit credits, the watermark rule and Razorpay payments against a local fake Razorpay.
`node scripts/upi-payments-test.js` checks UPI QR orders, UTR claims, the owner's review link and admin page, and emails.
`node scripts/site-pages-test.js` checks the public pages, the Showcase API and media, the waitlist and the sign-up list.
`node scripts/signups-sync-test.js` checks that every Google account reaches the Google Sheet (fake Apps Script, no network).
`node scripts/export-test.js` checks the plan rules and real exports for Free, Pro and Creator (720p with watermark, 1080p60,
2K, 4K, caption files, transparent captions-only, the cache and the 402 answers).
`node scripts/music-test.js` checks My Music (uploads, limits, privacy, tempo detection) and real renders with music
(looping, fades, ducking, beats on the cuts).
`node scripts/refscan-test.js` checks the frame-by-frame reference scan (cuts, fades, black & white, red tint, sheets) and
the renderer's looks, flashes, graphic shots, stacked captions, corner badges and edited caption words.
`node scripts/skills-test.js` checks Style Skills with a fake Claude: Creator-only 402, the 2-skill limit, training,
example videos deleted, improve, rename, delete, privacy, and a full edit scored against the skill.
`node scripts/browser-notify-test.js` checks when the Studio shows a browser notification.
