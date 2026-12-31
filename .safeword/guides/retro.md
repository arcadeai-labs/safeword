# Local Retrospective Guide

Safeword collects runtime faults and workflow friction **100% locally** in `<git-common-dir>/safeword/retros.jsonl` (or `.safeword/retros.jsonl` outside Git). Nothing is ever transmitted over the network or filed to GitHub.

## Two Local Sources

1. **`source: "auto"` (Deterministic code sensors — always on unless `capture: false`):**
   - Uncaught hook or CLI crashes (`bug`)
   - Unknown or invalid `safeword` CLI flags/subcommands (`rough-edge`)
   - Repeated quality-gate blocks (`2x+`) in one session (`rough-edge`)
   - `skip: <reason>` escape-hatch overrides (`rough-edge`)
2. **`source: "agent"` (Qualitative session notes — opt-in via `"retro": true` in `.safeword/config.json`, or manual `/retro`):**
   - Records genuine **Safeword** friction (`bug`, `rough-edge`, or `gap`) observed during the session across Claude Code, Codex, Antigravity (`agy`), Grok Build, Cursor, and OpenCode.

## Classification Rules

Only record friction in **Safeword itself** (its hooks, skills, guides, or CLI) — never bugs or tasks in the host project being built:

- **`bug`:** A Safeword hook, command, or skill malfunctioned, crashed, or enforced contradictory rules.
- **`rough-edge`:** Safeword worked as coded, but annoyed the user, blocked valid work, required unnecessary ceremony, or forced a `skip:` workaround.
- **`gap`:** A missing Safeword flag, workflow shortcut, or language/tooling capability forced manual workarounds.

Every agent-recorded finding requires:

- Specific `component` (hook, skill, or CLI command name)
- Crisp 1-line `summary`
- Direct `evidence` (exact user quote or failing command)
- Maximum **3 findings** per session; if the session ran smoothly, record **0**.

## CLI Commands

```bash
# Record a finding locally (deduplicates automatically by fingerprint)
safeword retro record \
  --type rough-edge \
  --component pre-tool-quality \
  --summary "Scenario gate blocked a one-line typo fix" \
  --evidence "User: 'just fix the typo without creating scenarios'"

# View local findings sorted by frequency
safeword retro list

# Clear the local ledger
safeword retro clear
```
