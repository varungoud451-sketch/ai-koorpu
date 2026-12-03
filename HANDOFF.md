# AI Koorpu: handoff (2026-12-03)

**What it is:** a web app where a user uploads a *reference* video and *raw footage*; AI (Claude Code, headless) learns the
reference's style and edits the whole footage that way. A chat assistant makes revisions (v1…v5). Built for a judged demo.
**Owner constraint: zero budget until the demo.** Only free options (local run, keyless providers, free Google OAuth).

## Stack and layout
Node 20+/Express server + React/Vite/Tailwind frontend (built to `web/dist`, served by Express). ffmpeg (Gyan full build
locally, with the `whisper` filter) + whisper.cpp model. Claude Code CLI from `node_modules` runs per job. JSON files on disk.
```
server/       index.js (routes) · auth.js (Google/guest sessions, guards) · users.js (users.json, free-edit quota)
              worker.js (runs Claude, approval flow) · jobs.js (state, SSE) · media.js (transcripts, silences)
              assets.js + safefetch.js + providers/ (online media) · graphics.js (fallback graphic hook) · upload.js · cleanup.js
server/bin/   network-blocking ffmpeg/ffprobe wrappers + koorpu-build (first on Claude's PATH)
server/tools/ build.js: plan.json → captions.ass + one ffmpeg render
prompts/      edit.md · finish.md · revise.md (replaceable)
web/src/      App.jsx (router) · pages/ (SignIn, Studio, Account: edits/settings/legal) · components/ · lib/ (api, router, uploads)
scripts/      access-test, auth-test, asset-safety-test, e2e-test, long-test, make-samples, make-test-media, login.ps1
Dockerfile, fly.toml, .dockerignore: production image (whisper-cli build, fonts, non-root) and Fly.io config
```

## Run
Double-click `Start AI Koorpu.bat` (or `npm start`): builds the frontend, serves http://localhost:3000. Claude uses the
sign-in saved in `.claude-home/` (`scripts/login.ps1`). Speech model at `models/ggml-base.bin` (git-ignored).
Tests: `node scripts/access-test.js`, `node scripts/auth-test.js`, `node scripts/asset-safety-test.js` (network),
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
`/`, `/terms`, `/privacy` public. `/signin` page (Google + "Continue as guest (demo)"). `/studio`, `/edits`, `/settings`
protected: server redirects to `/signin?next=…`; every jobs/upload/chat API returns 401 without a session; jobs are owner-only.
- `AUTH_REQUIRED=true`: sign-in required; `false`: single local user, no limit (prod refuses the API in that case).
- `DEMO_MODE=true`: guest button; guests = browser-session account with the same 3 edits. `false`: hidden + refused.
- Free edits: counted server-side (completed + in-progress; failed edits don't count). Google not configured → button
  disabled with a note.

## Edit pipeline
1. Server prep (`media.js`): word-level transcripts (ffmpeg whisper filter, or `whisper-cli` on Linux) + silence maps → `transcript/`.
2. Claude with `prompts/edit.md`: analyses reference → `style_profile.json` (rules, never reference timestamps); reads
   transcripts; writes `plan.json` over the FULL footage (cuts, zoom punch-ins, captions, B-roll, sfx, grade). Reference
   never sets length; Output length option (footage / 60 / 90 / 180 s).
3. Internet toggle on → Claude writes `asset_requests.json` and stops. Server searches providers (Wikimedia Commons,
   Openverse, NASA, Internet Archive; Pexels/Pixabay/Unsplash only with keys), top 3 + thumbnails → approval card
   (pick / skip / paste link, 10 min auto-skip) → safe download (SSRF guard, 50 MB, magic bytes + ffprobe, ffmpeg re-encode)
   → `assets/manifest.json` + `credits.txt`. Licences: PD, CC0, CC BY, CC BY-SA only.
4. Unfilled requests → `graphics.js` `fallbackGraphic()` (**Graphics Engine hook**; today a text card).
5. `prompts/finish.md` (resumed session) → `koorpu-build --render` → `output_v1.mp4`. Revisions: `prompts/revise.md`, max 5.

## DONE and verified
Uploads (streamed, folder upload, limits 200 MB / 1 GB) · full edit on 25 s ref + 3.5 min raw (98 s output, style across
whole timeline) · Output length limit (58 s on "Up to 60s") · chat revisions · online media Approve/Skip/user link/private-IP
block (real runs) · asset safety suite · redesigned UI (1440/768/390) · access flow + guest mode (29 checks + browser) ·
login/quota tests (18 checks) · Linux Docker image (whisper-cli, fonts, full edit inside container).

## PARTLY done
- Google sign-in: code + redirect tests done; **never completed a real Google login** (keys just added).
- Fly.io: app `ai-koorpu` (region sin, 10 GB volume, SESSION_SECRET) deployed once; **stopped** (trial, no card, by choice);
  no ANTHROPIC_API_KEY/Google secrets on Fly. Live site not usable.
- Graphics Engine: only the hook + text-card fallback.

## NOT started
Graphics Engine core · Pro plan/payments (Pricing shows "Coming soon") · real email/contact on Terms/Privacy ·
free public demo link (e.g. Cloudflare quick tunnel) · Telugu-accurate model (ggml-small).

## Known bugs / caveats
- Docker test container `koorpu-test` may still exist with a copy of the Claude credentials; Docker Desktop was stopped
  before it could be removed. Run `docker rm -f koorpu-test` when Docker is running.
- Internet Archive results are often off-topic (last in priority; user picks from thumbnails).
- `e2e-test.js` "plan.json written" check fails when run against a remote/container server (checks the local folder).
- Not tested: 5th-revision limit in UI, dragging a real folder from Explorer, revision replies after the prompt rewording.
- One job runs at a time (in-memory queue); a server restart marks running jobs as failed (they don't use up an edit).
- Large first-load fade-in animations look blank in headless screenshots (not a real-browser issue).

## Next 5 tasks (priority)
1. Restart the app and test real Google sign-in locally (add your Gmail as a test user in the consent screen).
2. Build the Graphics Engine core and plug it into `server/graphics.js` `fallbackGraphic()`.
3. Free public demo link for judges (Cloudflare quick tunnel to the local server) + `DEMO_MODE=true` rehearsal.
4. Clean-up: remove `koorpu-test` container; decide whether to delete the stopped Fly app; set `ASSET_CONTACT`.
5. Demo rehearsal with real (Telugu) footage; consider `ggml-small.bin` for better Telugu transcripts.
