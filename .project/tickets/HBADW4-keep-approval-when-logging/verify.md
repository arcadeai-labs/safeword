# Verify: Keep an approved review when logging progress (HBADW4)

Checked on 2026-12-28 at `5ffc7f51a2`, which is `main` at `3dad6579af` plus this change.

## Verify Checklist

**Test Suite:** ⚠️ Local environment limitation: 5,490 tests passed and five timed out while everything ran together. Four of the five pass when rerun, and one still runs over its limit on this Mac. Details below
**Gherkin:** ✅ Acceptance lane passes, 540 of 540 scenarios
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
**Evidence limits:** ⚠️ CI has not run this branch. The local runs covered 376 of the package's 845 test files. One OpenCode test only finishes on this Mac with a longer limit. Not tried on Windows or in a live Cursor or OpenCode session

## Walk through the real commands

A throwaway project with one fix, reviewed with its ticket as context. Run twice: with a stand-in reviewer in a throwaway home folder, and with a real Codex review. Both gave the same result.

| Step                               | This change | Released 3.0.4 |
| ---------------------------------- | ----------- | -------------- |
| Approved, nothing edited           | Approved    | Approved       |
| After one Work Log line            | Approved    | Stale          |
| Stamp for leaving `implement`      | Accepted    |                |
| Phase change to `verify`           | Allowed     |                |
| Changed `scope`                    | Stale       |                |
| Changed `out_of_scope`             | Stale       |                |
| Changed `done_when`                | Stale       |                |
| Changed the goal                   | Stale       |                |
| Changed `phase`                    | Stale       |                |
| Changed the reviewed code          | Stale       |                |
| Every edit undone                  | Approved    |                |

Before the fix, the same walkthrough went stale at the log line, and both the stamp and the phase change were refused.

## Tests that catch a wrong fix

Each of these failed at least one new test: the original code, ignoring `phase`, leaving the delivery checklist on the exact comparison, and changing the stored fingerprint itself. Ignoring a ticket that cannot be compared also failed, checked on the first version of the fix.

## Test runs on a Mac

- **Review, hook and related integration tests:** all 3,617 passed in 204 files, with 6 skipped.
- **Host contract tests:** 1,873 passed in 172 files, with 2 skipped and five timeouts at the 120-second limit, listed below. The five headless tests that refuse to run with uncommitted changes pass on the committed code.
- **Not run:** the package's other test files. They are left for CI.

| Timed out in the full host contract run                         | Rerun alone           | CI on another branch |
| --------------------------------------------------------------- | --------------------- | -------------------- |
| `propagation-codex-policy.test.ts`, two tests                   | Both pass             | 12 seconds each      |
| `propagation-cursor-cli-policy.test.ts`, two tests              | Both pass             | 13 seconds for one. The other runs only on a Mac |
| `propagation-opencode-policy.test.ts`, one test                 | Timed out again       | 24 seconds           |

The timeouts do not come from this change. With the limit raised for a comparison, the OpenCode test took 90.0 and 89.2 seconds with the change, and 84.5 and 95.8 without it. That is close enough to 120 for ordinary load to tip it over. At the normal limit, with the three files run alone, it timed out both with the change and without it, and the other four passed both times. The records for B1060J and PZ3KSC, written before this change, show the Cursor and OpenCode tests timing out too. The CI times are from arcadeai-labs/safeword#86 on Linux with Node 24. The time limit is a separate change, so this branch leaves it alone.

## Independent review

Codex approved review `0b5f58b2-d6e5-4208-91bf-8175b384f3e9` with no findings. The released 3.0.4 stamp check accepted it, which it had refused for the first version.
