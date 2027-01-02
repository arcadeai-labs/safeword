# Verify: Identify Grok Build sessions as Grok (EAKS54)

Verified `1a699bf8` on 2027-01-01 UTC in [PR 112](https://github.com/arcadeai-labs/safeword/pull/112).
The full suites ran in [GitHub Actions](https://github.com/arcadeai-labs/safeword/actions/runs/53104503589),
because another checkout held this machine's package-test lock.

The `phase-review-gate` and `scenario-handoff` Grok cases were added with this closure. The gate cases
passed locally under Bun's test runner, and CI runs all of them on the closing commit.

## Verify Checklist

**Test Suite:** ✓ 10518/10518 tests pass among executed cases in the Node 24 job (13 skipped). The Node 22 job, all 18 host-contract shards and the Harbor harness job also passed.
**Gherkin:** ✅ 479 scenarios and 8,982 steps passed, plus 45 proof checks.
**Build:** ✅ Passed in CI.
**Lint:** ✅ The CI lint job passed.
**Typecheck:** ✅ The CI lint job and a local `tsc --noEmit` passed.
**Scenarios:** ⏭️ Skipped — task with inline tests.
**Refactor:** ✅ Completed — `cursorPluginRuntime()` and `isAuthorOnlyHost()` replace repeated host checks.
**PR Scope:** ✅ Identity and review-routing changes serve this ticket. The PR also carries 16NXRK and XVQZSW.
**Dep Drift:** ✅ Clean — no dependency changes.
**Parent Epic:** N/A
**Reconcile:** ✅ Grok authors reuse the Antigravity review chain.
**Experience:** ✅ Walked a Grok Build user with a feature paused before the upgrade through edit, pause and resume; worst step = the resume command needs the new `grok-` session key; new steps vs before = 0.
**Surface Evidence:** ✅ Edit events were sent to the hook installed in a throwaway Grok profile. Edits were blocked, allowed while paused, and blocked again after resuming.
**Evidence limits:** ⚠️ The events were simulated. No live Grok model session ran.

## Done When

| Criterion                                                   | Evidence                                                                                   |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Hook sessions resolve as `grok`, and stamps accept it       | `run-identity`, `cursor-gate-adapter` and `review-ledger` tests                            |
| A Grok author can earn a review from Claude or Codex        | `review-wiring` runs a review through Claude; `policy` and `review-routes-wiring` cover Codex |
| Historical `cursor` stamps still count                      | `phase-review-gate` passes a Grok session on a `cursor` stamp; Harbor grader tests cover trials |
| Harbor sets `SAFEWORD_AGENT_RUNTIME=grok`                   | `intake/test_agent_cleanup.py`                                                             |

XVQZSW supersedes this ticket's decision to keep Cloud Agents on the `cursor` identity.

## Independent review

Codex approved the session-state and resume code (`8c4a4827-b56c-4d4f-b00b-dc004950b207`, cross-agent).
Earlier rounds led to three fixes for sessions upgraded midway: a pause that was dropped, a resume
that failed or left the feature paused, and state files missed when an ID needed sanitizing.

Cursor Bugbot then found that closing or shelving a paused ticket no longer cleared it from the
session. This branch had introduced that, so the post-tool hook again reads and writes the stored
state. Three new `feature-session` cases failed before the fix and pass now, as do all 1,214 tests in
the 67 files that cover these hooks. The full suites run in CI on that commit.

Codex's review of the fix (`6b93bb29-925a-43f2-a043-91311b2455fe`) noted that a pause marker outlives
closing, so a reopened ticket stays paused until `ticket resume`. `main` already behaves that way, and
this ticket leaves it unchanged.
