---
id: P885N1
slug: truthful-gate-refusals
type: task
phase: done
status: done
created: 2026-12-23T00:04:00.551Z
last_modified: 2026-12-23T00:04:00.551Z
scope:
  - "Ready check: a ticket named by saved session state is ignored when this checkout has no such ticket, as a receipt's ticket already is"
  - "Phase gate: when a recorded phase stamp is rejected, the refusal includes the newest stamp's rejection reason, and a stale reason says context files count as sources; an unreadable review is reported as unreadable, and the refusal never adds 'run a review' when its reason already names another next step"
  - "Implement stamp: when no default branch shares history with HEAD, the refusal says so instead of blaming the review's coverage"
  - "Large lockfile review: when the chosen default branch shares no history with HEAD, the error names that branch and the cause; it still never falls back to another branch"
  - "Stamp tool: the --ticket error and help show an example folder name"
out_of_scope:
  - "Which edits make a review stale, and naming the individual file that changed"
  - "Making a pull request Ready without any delivery ticket; that stays refused"
  - "Comparing against remotes other than origin"
  - "Accepting a path for --ticket"
done_when:
  - "Each behavior in scope has a regression test that fails before the change and passes after it"
  - "No gate allows anything it refused before, except a Ready check whose own ticket is verified at HEAD. This branch is stacked on ticket DWGSKA, whose separately reviewed change lets a done ticket reopen; that change is not part of this ticket"
---

# Tell people the real reason a gate refused

**Goal:** The Ready check, phase gate, stamp tool and lockfile review name the actual cause and the next step.

**Why:** Four refusals blamed the wrong thing and sent a session chasing repairs that could not work (arcadeai-labs/safeword#6, #7, #8, #11).

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-23T00:04:00.551Z Started: Created ticket P885N1
- 2026-12-23T00:20:00.000Z Scope narrowed: the lockfile review keeps refusing a fallback branch. An existing test forbids it on purpose, so only the error message changes.
- 2026-12-23T00:20:00.000Z RED: the new tests failed on unmodified main for the expected reasons.
- 2026-12-23T00:09:39.139Z Phase: intake → implement
- 2026-12-23T01:16:45.157Z Phase: implement → verify
- 2026-12-25T19:31:00.000Z Merged into public `main` (54de35e33) with tickets DWGSKA, 9D8R1N and S8FARA, to land through pull request 46. The phase gate keeps both exceptions: reopening a closed ticket, and moving a feature back a phase (AK1FRZ).
- 2026-12-25T19:31:00.000Z Codex found that the missing-history refusal had no test (90f7e851). Added one with a `main` that shares no history with the branch. It passes, and it fails with the old "did not cover the work" message when the fix is removed.
- 2026-12-25T20:27:25.527Z Phase: verify → done
