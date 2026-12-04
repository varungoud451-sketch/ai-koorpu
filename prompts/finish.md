# Finish the edit with the approved assets

You planned this edit earlier in this folder (`style_profile.json`, `plan.json`, `asset_requests.json`).
The user has answered the asset request. The server has placed the approved files in `assets/` and listed them in
`assets/manifest.json` (it may be an empty list: then edit with the footage only).

{{ASSET_SUMMARY}}

## The user's notes (still apply them; checklist in `brief_checklist.json`)
{{USER_BRIEF}}

## Steps
1. Read `assets/manifest.json`. Use ONLY files listed there. There is no internet access.
2. `STAGE: planning` — update `plan.json`:
   - For each requested slot that has a manifest entry, add or update a `broll` item with
     `"source": { "type": "asset", "id": "<id>" }` at the right OUTPUT time (`timeline.json` maps source to output time;
     run `koorpu-build` first if it is missing). Keep the reference's B-roll duration and frequency.
   - For slots with no asset, use a cutaway from the raw footage, a `graphic` (the server gives one per unfilled slot), or a punch-in instead. Never leave a gap.
3. `STAGE: rendering` — run `koorpu-build --render`, fix `plan.json` and retry if it reports an error, then check
   `output.mp4` with ffprobe and look at a few frames, including at least one asset shot.

Same shell rules as before: only `ffmpeg`, `ffprobe`, `mkdir`, `ls`, `koorpu-build`; never `cd`; no pipes or scripts;
`drawtext` needs `fontfile='{{FONT_FILE}}'`.

End with two short lines: the final length, and which assets were used where.
