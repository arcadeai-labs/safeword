# Verify: Stop calling Grok Build sessions Cursor (XVQZSW)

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
**Refactor:** ✅ Completed — one reader handles session state saved under either name.
**PR Scope:** ✅ Renames and compatibility reads serve this ticket. The PR also carries 16NXRK and EAKS54.
**Dep Drift:** ✅ Clean — no dependency changes.
**Parent Epic:** N/A
**Reconcile:** ✅ All five generated surfaces are current, and the 18 changed hook mirrors match their templates.
**Experience:** ✅ Walked a Grok Build user through install and a repeat install; worst step = Grok asks an interactive session to trust the folder before hooks run; new steps vs before = 0.
**Surface Evidence:** ✅ Installed into a throwaway Grok profile. The Grok CLI listed `safeword` and `safeword-grok` as enabled, with the `safeword-grok` hooks. A second install reported no changes.
**Evidence limits:** ⚠️ No live local or cloud Grok model session ran. Cloud identity is covered by tests of sessions that declare no runtime.

## Done When

| Criterion                                          | Evidence                                                                                          |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Local and cloud hook sessions resolve as `grok`    | `run-identity` and `cursor-gate-adapter` tests, with and without a declared runtime                |
| Stamps for current sessions record `grok`          | `review-wiring`, `review-ledger` and `review-stamp` tests                                         |
| Historical `cursor` stamps still count             | `phase-review-gate` passes a Grok session on a `cursor` stamp; Harbor grader tests cover trials |
| The plugin is no longer named `safeword-cursor`    | `profile-only` tests install `safeword-grok` and retire the old plugin after settings are saved   |
| Host-required `.cursor` paths still install        | `setup-cursor` and `profile-only` tests                                                           |

## Independent review

Codex approved the profile installer, session-state and resume code
(`8c4a4827-b56c-4d4f-b00b-dc004950b207`, cross-agent). One earlier finding was declined: the Grok CLI
manifest uses `GROK_PLUGIN_ROOT`, which that CLI provides, rather than `CURSOR_PLUGIN_ROOT`.
