---
name: retro
description: Run a local Safeword retrospective on the current session — inspect
  conversation friction (bugs, rough edges, and gaps in Safeword) and record
  findings locally into the gitignored retro ledger. Use when the user says
  "run a retro", "/retro", or wants to capture Safeword friction locally.
  Do NOT use for host-project bugs or remote GitHub issue filing.
allowed-tools: '*'
---

# Retro

Capture Safeword friction from the current session into the **local-only** ledger (`<git-common-dir>/safeword/retros.jsonl`). Zero network calls or remote GitHub issues are ever made.

## Procedure

1. **Inspect with fresh eyes (when subagents are available):**
   - If your host supports read-only subagents (Claude Code, Codex, Antigravity `research`, Grok Build, Cursor, OpenCode), ask a fresh subagent to review the current session against `.safeword/guides/retro.md` (or the packaged `guides/retro.md`) and return at most 3 Safeword-only findings (`bug`, `rough-edge`, `gap`) with exact user quotes or command evidence.
   - Otherwise, review the current session directly using the rules in `guides/retro.md`.

2. **Filter strictly to Safeword friction:**
   - Ignore ordinary bugs, test failures, or design trade-offs in the host application.
   - Require concrete evidence (a user pushback quote, repeated gate block, `skip:` workaround, or missing `safeword` CLI capability).
   - If the session went smoothly, record nothing and say so.

3. **Record each finding locally (max 3):**

   Use one of `bug`, `rough-edge`, or `gap` for `--type`:

   ```bash
   safeword retro record \
     --type rough-edge \
     --component "<hook, skill, or command>" \
     --summary "<one-line symptom>" \
     --evidence "<exact user quote or command>"
   ```

   _(If `safeword` is not on `PATH`, use the active plugin runtime CLI or `bunx safeword`.)_

4. **Show the local summary:**

   ```bash
   safeword retro list
   ```
