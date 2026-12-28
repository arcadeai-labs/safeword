---
id: M6NKGD
slug: require-safeword-in-a-repo
type: feature
phase: intake
status: in_progress
scope:
  - An opt-in setting that makes a repo require Safeword
  - Refuse agent edits until Safeword is running in the session, on Claude Code, Codex, Antigravity and Grok Build
  - One plain-language refusal with one install command
out_of_scope:
  - Cloud sessions
  - A required CI check
  - Preventing deliberate bypass, including file writes through the shell
  - Committing a copy of the plugin to the repo
done_when:
  - On a clean, trusted checkout, each supported agent's first edit is refused when Safeword isn't running
  - After the shown command and a reload, the same edit succeeds
  - A failure inside the check refuses the edit and says why
  - Repos without the setting behave as before
product_plan_contract: v1
created: 2026-12-28T16:47:15.129Z
last_modified: 2026-12-28T16:47:15.129Z
---

# Make sure everyone's agent uses Safeword in repos that need it

**Goal:** Let a repo owner require Safeword, so an agent without the active plugin cannot edit until the contributor installs it.

**See:** [spec.md](./spec.md) for personas, jobs-to-be-done, and outcomes. Proposed design: [require-safeword-in-a-repo](../../designs/require-safeword-in-a-repo.md).

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2026-12-28T16:47:15.129Z Started: Created ticket M6NKGD
- 2026-12-28 Captured the proposed plan and design. Not yet accepted or reviewed; stays in intake. Next: owner confirms the plan, then test session IDs in each tool.
