---
id: 8SVYB6
slug: keep-safeword-responsive-when-codex-hangs
type: task
phase: done
status: done
created: 2027-01-02T17:04:00.837Z
last_modified: 2027-01-02T17:04:00.837Z
---

# Keep Safeword responsive when Codex hangs

**Goal:** Safeword commands finish within a bounded time when Codex does not answer, and say so

**Why:** safeword status hung with no output whenever the local Codex did, and a timeout would have been reported as Codex not being installed

**Out of Scope:** Progress output while Safeword waits, time limits for other agents, and why Codex itself hangs.

**Done When:**

- Codex lookups and profile changes each stop after a fixed limit, and the rest of the status report still appears.
- A timeout says Codex did not respond. A missing Codex keeps its current message.
- A failed lookup suggests the read-only `safeword codex status`, not a migration.

**Tests:** `packages/cli/tests/codex-plugin/unresponsive-codex.test.ts` runs a real fake `codex` that hangs, is missing, or cannot be run.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2027-01-02T17:04:00.837Z Started: Created ticket 8SVYB6
- The ticket was created after the first two commits, because the pull request needs one. Pull request: [173](https://github.com/arcadeai-labs/safeword/pull/173).
- Root cause: `run()` in `operations.ts` called `spawnSync` without a timeout. Inherited stdin was ruled out: `spawnSync` gives the child a closed pipe, and direct Codex runs both hung and succeeded with stdin ignored, piped or inherited.
- Decision: 45 seconds for lookups. Codex gives up on its online catalog after 30 seconds and then answers correctly, so a 30-second limit would discard good answers. Hung runs returned nothing after 75 seconds.
- Decision: 3 minutes for profile changes, a judgement rather than a measurement. SIGKILL, because `spawnSync` keeps waiting when a child ignores SIGTERM.
- Commits `54f1588c` (limits and messages) and `d080f873` (read-only next step).
- Codex review `b621acf9` requested one change: the human migration report dropped lookup errors. Fixed with a failing test first. No CLI command uses that report with this option today.
- 2027-01-02T17:10:28Z Codex review `b8d80615` approved. Verified and closed; CI on the final commit still has to pass before merging.
- Cursor Bugbot found that a timed-out marketplace change was reported as leaving the profile unchanged. Profile removal had the same fault. Both now report a possible change, and marketplace changes use the new error code `PLUGIN_MARKETPLACE_UNKNOWN` with `safeword codex install` as recovery, which works whether or not the change landed. Four failing tests came first.
- Bugbot also found that stopping a wrapper (such as the npm launcher) can leave the process it started running. Accepted as a limitation: `spawnSync` can only signal its direct child, and a separate process group would stop Ctrl-C from reaching Codex. The message now says Codex may still be finishing.
- Codex review `44c4b08d` found the same fault when restoring the previous marketplace stalls. Fixed with a failing test first, then checked every Codex call that changes the profile: no other one reports an unknown result as definite.
- Codex review `df46e64b` approved the final code. Evidence in `verify.md` refreshed.
