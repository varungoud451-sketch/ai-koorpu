# AI Koorpu

Read **HANDOFF.md** first: it has the current state, how to run and test, the access flow, the edit pipeline,
known bugs and the next tasks.

Working rules for this project:
- The owner is a beginner and does not use a terminal: run every command yourself; give plain numbered steps only
  for things they must do (sign-ins, keys).
- Zero budget until the judges' demo: only free options; never ask for a payment card or paid API keys.
- Never print or commit secrets (`.env`, `.claude-home/`, `.session-secret`, `users.json`).
- Keep `prompts/*.md` as separate replaceable files; Claude jobs must never get internet access.
- After changes, run the relevant tests in `scripts/` and check the UI in the browser at 1440 and 390 px.
