---
id: 6YFZKA
slug: stop-full-suite-per-scenario
type: task
phase: done
status: done
created: 2027-01-02T06:14:04.862Z
last_modified: 2027-01-02T06:14:04.862Z
---

# Stop running the full test suite after every scenario for builders

**Goal:** At the end of a scenario, agents run the feature's completed scenarios and the tests for the changed code, not the full suite

**Why:** Issue #159: a slow suite runs once per scenario, then again in Verify

**Out of Scope:** The Done gate (#164), what `/verify` and CI run, the failing-test review (#163 covers the scenario review loop), and the checkbox format.

**Done When:**

- `TDD.md` states the new instruction once, at scenario close. Its other two full-run instructions are gone, and the testing guide agrees.
- No other shipped instruction asks for a full run after each scenario.
- Every supported host gets the change, and the parity and generated-surface checks pass.
- An agent evaluation with several scenarios and a slow suite shows earlier scenarios rerun, without a full run after each one.

**Tests:** `packages/cli/tests/hooks/scenario-close-test-scope-documentation.test.ts` checks that the templates state the scope once. Existing parity, catalogue and delivery tests cover installed copies and hosts.

**External issue:** https://github.com/arcadeai-labs/safeword/issues/159

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2027-01-02T06:14:04.862Z Started: Created ticket 6YFZKA
- 2027-01-02T06:20:00.000Z Checked the issue against the code. Both quoted places exist and no hook enforces them. A third place was missing from the issue: the feature-source section of `TDD.md` required the whole `test:bdd` lane before a scenario was complete. It falls under "no other shipped instruction", so it changes too.
- 2027-01-02T07:25:00.000Z Implemented and verified; results are in `verify.md`. The quick tests first timed out twice waiting for another checkout's test lock, then passed. `safeword install` also added unrelated dependencies to `package.json`, `bun.lock` and `experiments/harbor`; those were reverted. The ticket stays at verify until CI passes, because closing it makes the Done gate run tests on this server.
- 2027-01-02T14:55:00.000Z Revised before pushing. Passing a feature path to `test:bdd` has no effect when a project chains commands in that script, as this repository does. Running a whole feature file also fails until its last scenario is done. The rule now lives only at scenario close, which differs from the issue's request to repeat it in both places. "Fast" now means "finishes in seconds".
- 2027-01-02T15:25:00.000Z CI passed on #167 at `f44885a5`. The user approved closing the ticket, then marking #167 ready once CI passes again.
- 2027-01-02T15:26:09.754Z Phase: verify → done
