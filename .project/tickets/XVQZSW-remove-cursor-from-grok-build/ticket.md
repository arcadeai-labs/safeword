---
id: XVQZSW
slug: remove-cursor-from-grok-build
type: task
phase: done
status: done
created: 2026-12-29T01:31:48.994Z
last_modified: 2026-12-29T01:31:48.994Z
---

# Stop calling Grok Build sessions Cursor

**Goal:** Treat local and cloud Grok Build sessions as Grok, rename Safeword-owned Cursor delivery names, and keep host-required .cursor paths plus historical cursor receipts

**Why:** Cursor is now Grok Build, but Safeword still stamps Cloud as cursor and ships Grok through Cursor plugin names

## Scope

- Stamp local and cloud Grok Build sessions as `grok`.
- Rename Safeword-owned Cursor delivery names that Grok users see: plugin name, source paths, and host-release keys.
- Keep reading historical `cursor` stamps and in-flight Cursor-prefixed session state.
- Keep host-required Grok Build paths that still use the Cursor name: `.cursor-plugin/plugin.json`, `.cursor/hooks.json`, `.cursor/environment.json`, and `${CURSOR_PLUGIN_ROOT}`.

## Out of Scope

- Rewriting historical receipts that already say `cursor`.
- Changing Grok Build host contracts that still require `.cursor` paths.
- Paid live Harbor trials.
- Mass-renaming every internal test helper that still says cursor.

## Done When

- A current Grok Build local or cloud hook session resolves as runtime `grok`.
- Review stamps for current Grok sessions record `grok`.
- Historical `cursor` stamps still count for a current Grok session.
- Safeword's Grok plugin is no longer named `safeword-cursor`.
- Host-required `.cursor` paths still install where Grok Build reads them.

## Tests

- `packages/cli/tests/hooks/run-identity.test.ts`, `packages/cli/tests/hooks/cursor-gate-adapter.test.ts`, `packages/cli/tests/hooks/quality-state-read.test.ts`, `packages/cli/tests/cli-protocol/review-wiring.test.ts`, `packages/cli/tests/lifecycle/profile-only.test.ts`, `packages/cli/tests/hooks/cursor-state.test.ts`, `packages/cli/tests/commands/setup-cursor.test.ts`

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2026-12-29T01:31:48.994Z Started: Created ticket XVQZSW
- 2026-12-29T01:42:00.000Z Current Grok local and cloud sessions now stamp `grok` when the runtime env is unset; explicit historical `cursor` still reads. Shared gate reads also pick up in-flight `cursor-` session state. The Grok plugin is now `safeword-grok`, install retires leftover `safeword-cursor`, and host-release keys are `grokCli`/`grokIde`. Host-required `.cursor-plugin` and `.cursor` paths stay. Source directories `cursor-plugin`, `hooks/cursor`, and `/tmp/safeword-cursor-*` stashes are still named for Cursor. Identity, gate, quality-state, review-wiring, and profile-only tests passed. Ticket stays in intake.
- 2026-12-31T00:03:00.000Z Moved `src/cursor-plugin` to `src/grok-plugin`, `hooks/cursor` to `hooks/grok`, and `generate-cursor-plugin.ts` to `generate-grok-plugin.ts`. Harbor still builds older revisions through the former generator name. Session stashes now use `/tmp/safeword-grok-*` and fall back to `/tmp/safeword-cursor-*` for sessions upgraded midway. The legacy project install replaces former `hooks/cursor` files and `.cursor/hooks.json` entries; public installs leave an existing legacy install alone.
- 2026-12-31T00:03:00.000Z A type guard restores review-routing narrowing. Moving `.safeword/hooks/cursor` before updating `.cursor/hooks.json` deadlocked the fail-closed hooks, so update both together. 73 targeted test files passed. Ticket stays in intake.
- 2026-12-31T00:30:00.000Z Merged origin/main. The `safeword-grok` name now applies to the plugins the installer assembles at install time, and Harbor ships the shared `dist/grok-runtime` that installer reads.
- 2027-01-01T07:47:29Z Closed. The installer now removes the former `safeword-cursor` plugin only after settings stop naming it. A test shows that a Grok session passes the review gate on a historical `cursor` stamp. Evidence is in `verify.md`.
- 2027-01-01T07:46:12.827Z Phase: intake → done
