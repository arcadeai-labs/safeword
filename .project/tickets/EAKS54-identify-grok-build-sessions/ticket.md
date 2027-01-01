---
id: EAKS54
slug: identify-grok-build-sessions
type: task
phase: done
status: done
created: 2026-12-28T17:28:09.824Z
last_modified: 2026-12-28T22:07:03Z
---

# Identify Grok Build sessions as Grok

**Goal:** Stamp Grok Build sessions as Grok, keep historical cursor receipts readable, and give Grok authors the Antigravity review chain

**Why:** Grok Build still identifies as Cursor, so review stamps and Harbor trials call Grok sessions Cursor and Grok delivery cannot earn implementation reviews

## Scope

- Stamp Grok Build sessions with runtime `grok` and record `grok` as the review author.
- Keep reading historical `cursor` stamps and in-flight Cursor-prefixed session state for Grok sessions.
- Give Grok authors the Antigravity review chain: Claude, then Codex, including implementation reviews.
- Keep Cursor Cloud Agents on the `cursor` identity.
- Stop Harbor from mapping Grok trials onto the Cursor runtime.

## Out of Scope

- Renaming `cursor-plugin` paths, the `safeword-cursor` plugin, or `cursorCli` host-release keys.
- Removing the leftover Cursor IDE adapter.
- Paid live Harbor trials.

## Done When

- A Grok Build hook session resolves as runtime `grok`, and review stamps accept `grok` as author.
- A Grok author can earn a non-planning independent review from Claude or Codex.
- Historical `cursor` stamps still count for a current Grok session.
- Harbor Grok trials set `SAFEWORD_AGENT_RUNTIME=grok` and still accept historical `cursor` authors.

## Tests

- `packages/cli/tests/hooks/run-identity.test.ts`, `packages/cli/tests/hooks/cursor-gate-adapter.test.ts`, `packages/cli/tests/hooks/review-ledger.test.ts`, `packages/cli/tests/hooks/quality-state-read.test.ts`, `packages/cli/tests/cli-protocol/review-wiring.test.ts`, `packages/cli/tests/cli-protocol/review-routes-wiring.test.ts`, `experiments/harbor/intake/test_agent_cleanup.py`

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-28T17:28:09.824Z Started: Created ticket EAKS54
- 2026-12-28T20:51:35Z Identity tests passed after clearing a stale Vitest module cache that still imported an old Bun store copy of Vitest. `run-identity`, `cursor-gate-adapter`, `review-ledger`, `quality-state-read`, `review-wiring`, and `review-routes-wiring`: 270/270. Review-stamp integration 36/36 and Cursor stop-review 6/6 after the remaining `cursorPluginRuntime()` imports. Harbor `intake.test_agent_cleanup` is in the 74-test offline Harbor run. Tickets stay in intake.
- 2026-12-28T22:07:03Z Finished remaining Grok identity leaks on the shared Cursor-plugin hooks: crash capture now records `cursorPluginRuntime()`, closeout and review-stamp bridges keep the Grok runtime, and host-contract ownership matches that call. Identity plus Cursor envelope suite 158/158; remaining identity wiring 228/228. Packaging names (`cursor-plugin`, `safeword-cursor`, `cursorCli`) and historical `cursor` stamp reads stay. Tickets stay in intake.
- 2027-01-01T07:47:29Z Closed. Sessions upgraded midway now keep a paused feature paused, resume it with the Grok key, and find state for IDs that need sanitizing. XVQZSW supersedes the decision to keep Cloud Agents on `cursor`. Evidence is in `verify.md`.
- 2027-01-01T07:46:12.246Z Phase: intake → done
