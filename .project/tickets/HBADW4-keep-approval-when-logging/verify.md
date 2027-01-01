# Verify: Keep an approved review when logging progress (HBADW4)

Checked on 2026-12-28. The code is `5ffc7f51a2`, which is `main` at `3dad6579af` plus this change. GitHub tested `e87c42fca2`, which adds only this ticket's records, merged with `main` at `4d3e4a4749`.

## Verify Checklist

**Test Suite:** ✓ 11339/11339 tests pass (12 skipped) on GitHub, on Node 22 and Node 24. Every host contract group passes on both
**Gherkin:** ✅ Acceptance lane passes, 540 of 540 scenarios on this Mac and on GitHub
**Build:** ✅ Success
**Lint:** ✅ Clean across the repository
**Typecheck:** ✅ Clean in all three packages
**Scenarios:** ⏭️ Skipped — task with inline tests
**Refactor:** ✅ No change warranted — the comparison joins the existing second fingerprint and ticket comparison
**PR Scope:** ✅ Diff matches the ticket's scope
**Dep Drift:** ✅ Clean, no dependency changes
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation
**Experience:** ✅ Less friction. Walked an agent through review, approval, a log entry, the stamp and the phase change; worst step = the first review itself, which is unchanged; new steps vs before = 0, and one repeat review gone
**Surface Evidence:** ✅ Real commands and hooks, below
**Evidence limits:** ⚠️ One OpenCode test times out on this Mac with or without this change. It passes on GitHub. Nine live-model tests and one slow install test were not run. Not tried on Windows or in a live Cursor or OpenCode session
**Audit:** Audit passed — no errors or warnings, limited to the files this change touches

## Walk through the real commands

A throwaway project with one fix, reviewed with its ticket as context. Run twice: with a stand-in reviewer in a throwaway home folder, and with a real Codex review. Both gave the same result.

| Step                          | This change | Released 3.0.4 |
| ----------------------------- | ----------- | -------------- |
| Approved, nothing edited      | Approved    | Approved       |
| After one Work Log line       | Approved    | Stale          |
| Stamp for leaving `implement` | Accepted    |                |
| Phase change to `verify`      | Allowed     |                |
| Changed `scope`               | Stale       |                |
| Changed `out_of_scope`        | Stale       |                |
| Changed `done_when`           | Stale       |                |
| Changed the goal              | Stale       |                |
| Changed `phase`               | Stale       |                |
| Changed the reviewed code     | Stale       |                |
| Every edit undone             | Approved    |                |

Before the fix, the same walkthrough went stale at the log line, and both the stamp and the phase change were refused.

## Tests that catch a wrong fix

Each of these failed at least one new test: the original code, ignoring `phase`, leaving the delivery checklist on the exact comparison, and changing the stored fingerprint itself. Ignoring a ticket that cannot be compared also failed, checked on the first version of the fix.

## Test runs on GitHub

[Pull request 101](https://github.com/arcadeai-labs/safeword/pull/101) at `e87c42fca2`: 31 checks passed, none failed and five were skipped. Three of the skipped checks are deployments. The ticket closure check waits until the pull request is Ready, and the combined plugin and schema tests did not run.

The main run covers 698 test files, and the host contract tests run in nine groups beside it. The OpenCode test that times out on this Mac took 29 seconds on each Node version.

## Test runs on a Mac

- **Review, hook and related integration tests:** all 3,617 passed in 204 files, with 6 skipped.
- **Host contract tests:** 1,873 passed in 172 files, with 2 skipped and five timeouts at the 120-second limit, listed below. The five headless tests that refuse to run with uncommitted changes pass on the committed code.
- **Not run here:** the package's other test files. GitHub ran those that are still on `main`, apart from nine tests that call live models and one slow install test. None of the ten ran anywhere for this change.

| Timed out in the full host contract run            | Rerun alone     | GitHub, another branch                           |
| -------------------------------------------------- | --------------- | ------------------------------------------------ |
| `propagation-codex-policy.test.ts`, two tests      | Both pass       | 12 seconds each                                  |
| `propagation-cursor-cli-policy.test.ts`, two tests | Both pass       | 13 seconds for one. The other runs only on a Mac |
| `propagation-opencode-policy.test.ts`, one test    | Timed out again | 24 seconds                                       |

The timeouts do not come from this change. With the limit raised for a comparison, the OpenCode test took 90.0 and 89.2 seconds with the change, and 84.5 and 95.8 without it. That is close enough to 120 for ordinary load to tip it over. At the normal limit, with the three files run alone, it timed out both with the change and without it, and the other four passed both times. The records for B1060J and PZ3KSC, written before this change, show the Cursor and OpenCode tests timing out too. The times in the table are from arcadeai-labs/safeword#86 on Linux with Node 24. The time limit is a separate change, so this branch leaves it alone.

## Independent review

Codex approved review `0b5f58b2-d6e5-4208-91bf-8175b384f3e9` with no findings. The released 3.0.4 stamp check accepted it, which it had refused for the first version.
