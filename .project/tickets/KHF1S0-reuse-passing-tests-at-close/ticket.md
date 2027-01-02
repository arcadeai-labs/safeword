---
id: KHF1S0
slug: reuse-passing-tests-at-close
type: task
phase: done
status: done
external_issue: https://github.com/arcadeai-labs/safeword/issues/164
created: 2027-01-02T06:15:21.993Z
last_modified: 2027-01-02T06:15:21.993Z
---

# Close finished tickets without repeating tests that already passed

**Goal:** Closing a ticket on unchanged code reuses the pass from safeword project verify

**Why:** The Done gate repeats tests that passed minutes earlier and can time out on a slow machine

**Scope:** Part 1 of issue #164. `safeword project verify` records a pass that the Done gate accepts for the same code and the same test commands.

**Out of Scope:** Part 2 (accepting CI results), which waits for the user's approval. The gate's time limits, its other checks and what counts as "same code".

**Done When:**

- [x] After `safeword project verify` passes, closing the ticket with no code change does not run the tests again, when verify ran the gate's test commands. Otherwise verify says closing will run them.
- [x] Any change outside the project records folder makes the earlier pass out of date.
- [x] A failed, partial or interrupted run is never recorded as a pass.
- [x] A pass claimed only in `verify.md` is refused.

**Tests:** `packages/cli/tests/commands/project-verify-pass-reuse.test.ts` runs the real command and the real gate runner against each case above, plus projects where the two use different commands.

**Decisions:**

- Verify prefers `test:ci`, `test`, `test:done`; the gate prefers `test:done`, `test`. dbt differs too. The suites can cover different things, so neither pass stands in for the other. When verify does not run every gate command exactly, it saves no pass, says so, and the gate runs its own tests as before (agreed with the user on 2027-01-02).
- Known limit: those projects can still hit the gate's 60-second limit, and their acceptance tests run again at close. Saving a pass per command would help, but needs a new record format and gate changes.
- Every verify check must pass before a pass is recorded, including build, typecheck and the dependency scan.
- Verify withdraws an earlier pass before it starts, so a failed or interrupted run leaves none behind.
- Verify runs its test checks in the gate's environment, with the project's pinned tools.
- Verify says when a pass was not saved, and when the pinned tools could not be applied.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2027-01-02T06:15:21.993Z Started: Created ticket KHF1S0
- 2027-01-02 RED: 7 of 14 new cases failed on missing behavior; the other 7 guard existing refusals. Found that a pass recorded by the gate survived a later failing verify on the same code.
- 2027-01-02 GREEN: Part 1 works and its covering tests pass. The ticket stays open: Part 2 needs the user's go-ahead.
- 2027-01-02 Review for brittleness: verify hung when `test` watches files, never said when a pass was not saved, and hid the gate's pinned-tools warning. All three reproduced, then fixed test-first.
- 2027-01-02 Independent review (Codex): an interruption before the first check kept the earlier pass. Reproduced and fixed by withdrawing it first. The reuse tests now load the shipped template. Verify also plans Rust tests with the pinned tools, as the gate does.
- 2027-01-02 Removed the extra gate test run from verify, with its five-minute limit. It made verify slower, and a timed-out watcher kept running in the background (reproduced).
- 2027-01-02 Closing review (Codex): verify stayed silent when Safeword could not fingerprint the code, as outside git or with submodules. Fixed; it now says closing will run the tests.
- 2027-01-02 Closed Part 1. The user asked for the merge once CI passes on the closing commit. Part 2 stays open in issue #164.
- 2027-01-02T16:24:59.124Z Phase: verify → done
