# AI Koorpu: handoff (2026-12-08)

**What it is:** a web app where a user uploads a *reference* video and *raw footage*; AI (Claude Code, headless) learns the
reference's style and edits the whole footage that way. A chat assistant makes revisions (v1…v5). Built for a judged demo.
**Owner constraint: zero budget until the demo.** Only free options (local run, keyless providers, free Google OAuth).

## Stack and layout
Node 20+/Express server + React/Vite/Tailwind frontend (built to `web/dist`, served by Express). ffmpeg (Gyan full build
locally, with the `whisper` filter) + whisper.cpp model. Claude Code CLI from `node_modules` runs per job. JSON files on disk.
```
server/       transcribe.py (faster-whisper worker) · index.js (routes) · auth.js (Google/guest sessions, guards) · users.js (users.json, free-edit quota)
              worker.js (runs Claude, approval flow) · jobs.js (state, SSE) · media.js (transcripts, silences)
              assets.js + safefetch.js + providers/ (online media) · graphics.js (fallback graphic hook) · upload.js · cleanup.js
server/bin/   network-blocking ffmpeg/ffprobe wrappers + koorpu-build (first on Claude's PATH)
server/tools/ build.js: plan.json → captions.ass + one ffmpeg render · graphics-engine.js: animated graphic templates
prompts/      edit.md · finish.md · revise.md (replaceable)
web/src/      App.jsx (router) · pages/ (SignIn, Studio, Account: edits/settings/legal) · components/ · lib/ (api, router, uploads)
scripts/      access-test, auth-test, asset-safety-test, graphics-test, transcribe-test, transcribe-bench, e2e-test, long-test, make-samples, make-test-media, login.ps1
Dockerfile, fly.toml, .dockerignore: production image (whisper-cli build, fonts, non-root) and Fly.io config
```

## Run
Double-click `Start AI Koorpu.bat` (or `npm start`): builds the frontend, serves http://localhost:3000. Claude uses the
sign-in saved in `.claude-home/` (`scripts/login.ps1`). Speech model at `models/ggml-base.bin` (git-ignored).
Tests: `node scripts/access-test.js`, `node scripts/auth-test.js`, `node scripts/graphics-test.js` (renders all templates,
writes `test-output/graphics-sheet.png`), `node scripts/asset-safety-test.js` (network),
`npm test` (small real edit), `node scripts/long-test.js footage [internet approve|skip|manual]` (needs `make-test-media.js`).

## .env (local, current)
| Variable | Status | Variable | Status |
| --- | --- | --- | --- |
| PORT | 3000 | AUTH_REQUIRED | true |
| DEMO_MODE | true | GOOGLE_CLIENT_ID | set (added by owner; **restart app to activate**) |
| GOOGLE_CLIENT_SECRET | set | SESSION_SECRET | not in .env; auto-generated in `.session-secret` |
| ANTHROPIC_API_KEY | empty (uses Claude sign-in locally) | CLAUDE_MODEL / CLAUDE_BIN | empty (defaults) |
| FREE_EDITS | not set → 3 | ASSET_CONTACT | empty (Wikimedia asks for one) |
| PEXELS/PIXABAY/UNSPLASH keys | empty (Pexels stopped issuing keys) | WHISPER_MODEL / LANGUAGE | default / auto |
| JOB_TIMEOUT_MIN / JOB_TTL_HOURS | 15 / 2 | DATA_DIR, PUBLIC_URL, HOST, NODE_ENV | unset locally (prod via fly.toml) |
Documented in `.env.example`. Never commit `.env`, `.claude-home/`, `.session-secret`, `users.json`.

## Access flow
`/`, `/showcase`, `/pricing`, `/about`, `/terms`, `/privacy` public (unknown paths → 404 page). `/signin` page (Google + "Continue as guest (demo)"). `/studio`, `/edits`, `/settings`
protected: server redirects to `/signin?next=…`; every jobs/upload/chat API returns 401 without a session; jobs are owner-only.
- `AUTH_REQUIRED=true`: sign-in required; `false`: single local user, no limit (prod refuses the API in that case).
- `DEMO_MODE=true`: guest button; guests = browser-session account with the same 3 edits. `false`: hidden + refused.
- Free edits: counted server-side (completed + in-progress; failed edits don't count). Google not configured → button
  disabled with a note.

## Agent team (2026-12-08, hackathon Theme 3: multi-agent collaboration)
Default `AGENT_MODE=team` (`single` = the old one-agent editor). The Director (`server/team.js`, plain code) plans
the steps and runs 6 specialists as separate `claude -p` runs, each with its own `prompts/agent-*.md`, allow-list and
output file: Style Analyst → Story Editor → Graphics Designer ∥ Sound Designer → (assets approval) → Editor →
(optional plan review) → Director renders → Critic → max 1 Editor fix pass → re-render. State, trace, budget, risk
levels and pauses live in `server/agents.js`; UI in `AgentTeam.jsx` (plan view, turn budget, trace, attribution) and
`PendingCards.jsx` (plan review, "Needs your input" transcript, asset approval with risk labels).
- Turn budget 12 / 2 per agent / 1 fix pass (`AGENT_MAX_TURNS`, `AGENT_MAX_TURNS_PER_AGENT`, `CRITIC_FIX_PASSES`).
- Trace: `jobs/<id>/trace.json`, SSE `trace` events, `GET /api/jobs/:id/trace`. Approvals also in `DATA_DIR/approvals.log`.
- Delete account: Settings → typed DELETE → `DELETE /api/account` (high risk). Email notify is now off by default.
- Public demo: `PUBLIC_DEMO=true` (100 MB, 90 s, per-IP rate limit, daily caps; `server/demo.js`). The Cloudflare
  launcher sets it. Production refuses to start without `ANTHROPIC_API_KEY`.
- Replay: `replay/` = a real team run recorded with `node scripts/record-replay.js <ref> <footage…>` (paths scrubbed),
  shown at `/replay` (public, labelled as a replay).
- Gotcha fixed: a Windows 8.3 short path (`THANDA~1`) as job folder made Claude refuse every agent file write.
  `DATA_DIR` is now resolved to its long path. The fake Claude in tests does not check permissions.
- Tests: `node scripts/agents-test.js` (63 checks, fake Claude, ~3 min).

## Edit pipeline (single-agent mode; the team reuses steps 1 and the renderer)
1. Server prep (`media.js`): each clip → 16 kHz mono WAV (parallel) → faster-whisper via `server/transcribe.py`, VAD on,
   greedy, no temperature fallback. Auto device: **NVIDIA GPU → large-v3 float16** (this PC: RTX 4050; cuBLAS/cuDNN come
   from the pip wheels nvidia-cublas-cu12 / nvidia-cudnn-cu12, DLL folders added at start-up); no GPU → **small int8 on
   CPU**, cores/4 clips at a time × 2 threads, with anti-loop settings. Models only from the local Hugging Face cache
   (offline at edit time; large-v3 and small are downloaded on this PC). Cached by file SHA-256 + engine in
   `cache/transcripts/` (retries never re-transcribe; revisions never transcribe at all). Fallback when Python/model
   missing (Docker image): ffmpeg whisper filter / `whisper-cli` on the same WAVs.
   **Timing, 19 clips + reference (16.7 min of audio):** old (ffmpeg whisper, base, one at a time) 960 s; new (GPU large-v3)
   216 s; cached re-run 5 s. Old base output for this Telugu footage was mixed-script junk; small on CPU is fast but also
   poor for Telugu; large-v3 gives real Telugu. Batched GPU mode was 2x faster but dropped speech, so it is not used.
   UI: "Transcribing N of M clips", done count, elapsed, time left; a log line every 10 s; after 3 min without log
   activity the Studio shows a warning with Cancel / Retry (`POST /api/jobs/:id/cancel|retry`); failed edits get Retry.
   Env: FW_DEVICE (auto|cuda|cpu), FW_GPU_MODEL (large-v3), FW_MODEL (small, CPU), FW_COMPUTE (int8), FW_GPU_WORKERS (2), FW_PYTHON.
2. Claude with `prompts/edit.md`: analyses reference → `style_profile.json` (rules, never reference timestamps); reads
   transcripts; writes `plan.json` over the FULL footage (cuts, zoom punch-ins, captions, B-roll, sfx, grade). Reference
   never sets length; Output length option (footage / 60 / 90 / 180 s).
3. Internet toggle on → Claude writes `asset_requests.json` and stops. Server searches providers (Wikimedia Commons,
   Openverse, NASA, Internet Archive; Pexels/Pixabay/Unsplash only with keys), top 3 + thumbnails → approval card
   (pick / skip / paste link, 10 min auto-skip) → safe download (SSRF guard, 50 MB, magic bytes + ffprobe, ffmpeg re-encode)
   → `assets/manifest.json` + `credits.txt`. Licences: PD, CC0, CC BY, CC BY-SA only.
4. Unfilled requests → `graphics.js` `fallbackGraphic()` → a `graphic` source (a number in the request → `stat`, else `title`).
   **Graphics Engine** (`server/tools/graphics-engine.js`): plan `broll.source` `{ "type": "graphic", "template": ... }` with
   templates `title` (kicker/text/subtitle), `stat` (count-up value + label), `list` (title + up to 5 items), `lower-third`
   (transparent name/role). Colours from `plan.graphics` theme {background, accent, color}; old `card` sources render as `title`.
   Pure ffmpeg lavfi (moving gradient, eased drawtext/overlay), no network, works at 9:16, 1:1, 16:9.
5. `prompts/finish.md` (resumed session) → `koorpu-build --render` → `output_v1.mp4`. Revisions: `prompts/revise.md`, max 5.

## DONE and verified
Uploads (streamed, folder upload, limits 200 MB / 1 GB) · full edit on 25 s ref + 3.5 min raw (98 s output, style across
whole timeline) · Output length limit (58 s on "Up to 60s") · chat revisions · online media Approve/Skip/user link/private-IP
block (real runs) · asset safety suite · redesigned UI (1440/768/390) · access flow + guest mode (29 checks + browser) ·
login/quota tests (18 checks) · Graphics Engine (4 templates, 9:16 + 16:9, transparency, full koorpu-build render) · Linux Docker image (whisper-cli, fonts, full edit inside container).

- Phase C1 email notifications (dry_run verified): Notify me card on the upload screen (email on by default, Google
  address prefilled, guests must type one; WhatsApp off, +91 E.164 phone + consent tick, phone stored only with consent),
  Settings → Notifications tab (defaults), `server/notify/` (provider interface `{channel, mode, configured, send}`:
  email = Nodemailer/Gmail SMTP or dry_run; WhatsApp = stub that records "skipped: not set up yet"), HTML + text emails
  (ready + failed/refund), watch page `/v/<token>` (128-bit token, 48 h; jobs with a link kept 48 h), unsubscribe page,
  per-channel status on the job and result screen, rate limits (10/user/h, 5/address/h). Test: `node scripts/notify-test.js`.
- Editing notes: Notes card (1000 chars, counter, chips, voice input in 10 Indian languages via the browser's Web
  Speech API), Director checklist (`brief_checklist.json`), Critic run (`prompts/critic.md` → `brief_review.json`),
  Quality report → Your requests on the result screen, assistant explains Not possible items, style memory (fixed keys,
  Settings → Account), paid-only switch (`server/plans.js`, `NOTES_PAID_ONLY`, 402). Agents' Read/Edit limited to the job
  folder (`Read(./**)`, `Edit(./**)`; verified outside reads/writes are refused) and `server/bin/guard.sh` blocks
  outside paths. Tests: `scripts/notes-test.js` (57 checks), `scripts/notes-e2e.js` (real English + Telugu edits).

## PARTLY done
- Critic checks only the first version; revisions don't re-run it (the report says "Checked on the first version").
- Plans: no payments; set `"plan": "pro"` by hand in users.json to test a paid user.
- Real email sending: code ready, **no SMTP credentials in .env yet** (owner must create a Google App Password, see
  README → Notifications). Then run `node scripts/notify-test.js --send-to <owner's Gmail>`.
- WhatsApp: UI, consent, storage and status done; sending is a stub. Next phase plugs a provider into
  `server/notify/providers/whatsapp.js` (same interface; free options only).
- Quality report: the email/watch page show its score only if `job.quality.score` exists; nothing sets it yet.
- Google sign-in: keys active (server reports googleConfigured; Google shows "Sign in to continue to AI Koorpu" with the
  localhost redirect, no client error). **The owner still has to finish one real login** (own Gmail as test user).
- Fly.io: app `ai-koorpu` (region sin, 10 GB volume, SESSION_SECRET) deployed once; **stopped** (trial, no card, by choice);
  no ANTHROPIC_API_KEY/Google secrets on Fly. Live site not usable.
- Graphics Engine: core done; not yet seen in a real Claude edit choosing graphics itself (prompt documents it).
  Ideas: icon/shape templates, Telugu font for graphic text (Arial has no Telugu glyphs), progress/timeline template.

- Public demo link: Cloudflare quick tunnel (cloudflared installed via winget, no account):
  `cloudflared tunnel --no-autoupdate --url http://localhost:3001` → random `https://*.trycloudflare.com`, new on every
  start, works only while this PC and the app run. Guest sign-in works through it; Google sign-in needs that exact
  `…/auth/google/callback` added in Google Cloud (and PUBLIC_URL), so use guests for the judges or a fixed domain later.

## Public site (2026-12-05)
Home (hero, how it works, features, showcase preview, pricing, FAQ, call to action) · `/showcase` (server/showcase.js,
`scripts/add-to-showcase.js`, files in git-ignored `showcase/`; empty for now) · `/pricing` (web/src/data/plans.js,
waitlist → server/signups.js) · `/about` · menu with a phone menu · new footer · browser notifications card in the Studio.
Sign-up list: Google sign-ins + waitlist → `signups.json` and the owner's Google Sheet (`SHEETS_WEBHOOK_URL` set and live,
2026-12-07). At every server start `syncSignups()` adds every Google account in users.json and re-sends rows the Sheet
missed. Header "Sign in with Google" (desktop + phone menu) goes straight to `/auth/google` when Google is configured.
Tests: `scripts/site-pages-test.js`, `scripts/signups-sync-test.js`, `scripts/browser-notify-test.js`.

## Plans, watermark, payments (2026-12-05)
Free = 3 watermarked edits; Feel It ₹25 once (3 clean edits, once per account); Pro/Creator (was Max) priced later (placeholders),
all one-time payments (server/products.js). Credits per job in users.json `jobCredit`, purchases in `purchases`; paid
first, then free (server/users.js). Watermark burned in after render (server/watermark.js, clean_v<N>.mp4 kept).
Razorpay Standard Checkout (server/payments.js): order → checkout → signature check → edits added; `/api/payments/sync`
recovers closed windows. **Keys not set yet** → buttons open the waitlist. Test: `scripts/payments-test.js` (fake Razorpay).
**Live now: direct UPI QR (server/upi.js)**, used while the Razorpay keys are empty. `UPI_ID` in `.env` (owner's PhonePe
ID). Pay window `web/src/components/UpiPayModal.jsx`: QR for the exact amount + "Open UPI app" on phones → buyer types the
12-digit UTR → status `pending` → owner gets an email (to `PAYMENTS_EMAIL`, default `SMTP_USER`) with a private link
`/payment-review/<token>` (stored hashed; approve needs a POST) → approve = `grantPurchase(upi_<UTR>)`, buyer emailed.
Owner list: `/admin/payments` (Google account in `ADMIN_EMAILS`, default `SMTP_USER`). Claims in `upi-payments.json`
(git-ignored). A plain UPI QR can't confirm payment itself, so the owner must check the UPI app before approving.
Test: `scripts/upi-payments-test.js`.

## Plan-based export (2026-12-06, Part 1 of 3)
One config: `src/config/plans.js` (free / pro / creator: resolutions, fps, quality→CRF, formats, watermark, music and
skill limits, priority; prices null = "₹ --"). Server: `server/plans.js` `requireEntitlement(feature)` → 402
`{code:'upgrade_required', requiredPlan, requiredPlanLabel, ...}`; old `max` = Creator. Export: `server/export.js` +
`build.js --export` (scaled captions, drawtext watermark for Free only, plan.audio.music mix, captions-only = VP9 WebM
with alpha). Routes `GET/POST /api/jobs/:id/export`, `GET /api/jobs/:id/exports/:exportId[/:index]`; identical exports
cached (`jobDir/export/`, 8 kept per job), one render at a time, Creator first. UI: `web/src/components/ExportDialog.jsx`
(Video / SRT / Captions only; locks open UpgradeModal), Pricing table from the config, Settings → View as plan (Demo).
Dialogs render through a portal (a transformed parent card broke "fixed" on phones). Test: `scripts/export-test.js` (37).

## My Music (2026-12-06, Part 2 of 3)
`server/music.js`: private library per user in `DATA_DIR/music/<sha256(user)>/` (git-ignored), mp3/wav/m4a ≤ 20 MB,
rights checkbox required (stored as `rightsConfirmedAt`), track limits from the config (Pro 5, Creator 20; 402 with
`music.upload` / `music.tracks:N`). Analysis: waveform (120 peaks) + tempo/first beat (onset autocorrelation).
Generated music (every plan): ffmpeg-made 8-bar loops, Calm 92 / Upbeat 118 BPM. Routes `GET/POST /api/music`,
`GET /api/music/:id/audio` (owner only), `PATCH/DELETE /api/music/:id`, `GET /api/music/generated/:mood`.
Studio "Background music" card (No music / Generated / My Music) → start body `music` → copied to `job/music/` +
`selection.json`; `build.js` mixes it in every render and export (trim or loop, fades, sidechain ducking, beat
alignment; writes `music/mix.json`); `plan.audio.music` = {volume, start, fadeIn, fadeOut, duck, alignBeats, off}.
Prompts get `{{MUSIC}}` (edit.md, revise.md). Page `/music` (web/src/pages/MusicPage.jsx). Test: `scripts/music-test.js` (57).

## Style Skills (2026-12-06, Part 3 of 3)
`server/skills.js`: Creator only (402 naming Creator otherwise), at most 2 skills (409 `skill_limit`). Train from 1–3
example videos (≤ 200 MB each) and/or the user's own finished jobs, plus a brand kit (colours, font, caption case,
handle) and notes (500 chars). Storage `DATA_DIR/skills/<sha256(user)[:24]>/skills.json` + `<id>/style_profile.json`
(git-ignored); training runs Claude (no internet) with `prompts/skill.md` in `<id>/work/`, which is always deleted
afterwards, so example videos are never kept. Improve = retrain on new examples + the current profile (a failed
improvement keeps the old version). Routes `GET/POST /api/skills`, `POST /api/skills/:id/improve`,
`PATCH/DELETE /api/skills/:id`; draft start takes `style: {source:'skill', skillId}` (no reference needed): the job
gets `style_profile.json` + `skill.json`, edit.md gets `{{STYLE_SOURCE}}`, and after the render the Skill Critic
(`prompts/skill-critic.md`) writes a 0–100 score with 4–7 aspects into `job.skill.review` (shown in the quality
report with the skill's name). Pages: `/skills` (SkillsPage), Studio switch "Reference video / My Style Skill"
(SkillChooser.jsx). Tests use a fake Claude (`CLAUDE_BIN=node`, `CLAUDE_BIN_ARGS='["scripts/fake-claude.js"]'`).
Test: `scripts/skills-test.js` (46). Also fixed: pages now open at the top; "Start a new edit" no longer shows the
old "Done" heading.

## NOT started
Razorpay keys (owner's key page didn't work; UPI QR used instead) · real-money activation (KYC) · Pro auto-renew subscriptions · Showcase videos (need the owner's choice and permission) ·
Docker image has no faster-whisper (falls back to whisper-cli).

## Copy the reference closely (2026-12-06, after owner feedback "not analysing the reference frame by frame")
Cause found on the owner's job: the footage transcript was a repetition loop (greedy large-v3 on Tenglish), so captions
were switched off; Claude saw only ~20 reference frames; the renderer could not do B&W/tint shots, 3-tier captions,
badges or end cards; asset fallbacks showed search words. Fixes: `server/transcribe.py` beam 5 + quality score
(coverage vs VAD speech, loop detection) + English-mode retry (cache tag `fw2-`); `server/refscan.js` frame-by-frame
scan → `ref/` (runs next to the transcription); `build.js` per-shot `look`/`flashIn`, graphic segments,
`captions.style: "stacked"`, `overlays` badges, `transcript/<clip>.edited.json`; edit.md Step A/C/D and revise.md
rewritten (shot breakdown, signature moves, compare-with-reference render loop). Test: `scripts/refscan-test.js` (21).
Note: Claude refuses to read files under Windows short paths (`THANDA~1`): never put DATA_DIR in %TEMP%.

## Known bugs / caveats
- Docker test container `koorpu-test` may still exist with a copy of the Claude credentials; Docker Desktop was stopped
  before it could be removed. Run `docker rm -f koorpu-test` when Docker is running.
- Internet Archive results are often off-topic (last in priority; user picks from thumbnails).
- `e2e-test.js` "plan.json written" check fails when run against a remote/container server (checks the local folder).
- Not tested: 5th-revision limit in UI, dragging a real folder from Explorer, revision replies after the prompt rewording.
- One job runs at a time (in-memory queue); a server restart marks running jobs as failed (they don't use up an edit).
- `.claude/launch.json` has `app` (npm start, 3000) and `app-test` (new code on 3001, for tests while 3000 runs).
- Large first-load fade-in animations look blank in headless screenshots (not a real-browser issue).

## Next 5 tasks (priority)
Hackathon (2026-12-08): owner checklist is in the final message of the compliance pass: repo public, deployment (or
the free Cloudflare demo), API key with spending cap, demo video. Docker image not test-built locally (Docker Desktop
was not running).
0. Owner: create a Google App Password and put it in .env (README → Notifications), then one real notify-test send.
1. Owner: restart the app (close its window, double-click `Start AI Koorpu.bat`) so the Graphics Engine is live, then do one
   real Google sign-in (add your Gmail as a test user in the consent screen first).
2. Real edit where the reference has text/infographic B-roll: check Claude picks good `graphic` templates and theme.
3. Free public demo link for judges (Cloudflare quick tunnel to the local server) + `DEMO_MODE=true` rehearsal.
4. Clean-up: remove `koorpu-test` container; decide whether to delete the stopped Fly app; set `ASSET_CONTACT`.
5. Demo rehearsal with real (Telugu) footage (transcripts now use large-v3 on the GPU).
