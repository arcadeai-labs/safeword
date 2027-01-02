# Verify: Run Grok Build in Harbor evaluations (16NXRK)

Verified `1a699bf8` on 2027-01-01 UTC in [PR 112](https://github.com/arcadeai-labs/safeword/pull/112).
The full suites ran in [GitHub Actions](https://github.com/arcadeai-labs/safeword/actions/runs/53104503589),
because another checkout held this machine's package-test lock.

The author-exit login check was added with this closure. It passes locally, fails when the cleanup is
removed, and runs in CI on the closing commit.

## Verify Checklist

**Test Suite:** ✓ 10518/10518 tests pass among executed cases in the Node 24 job (13 skipped). The Node 22 job, all 18 host-contract shards and the Harbor harness job also passed.
**Gherkin:** ✅ 479 scenarios and 8,982 steps passed, plus 45 proof checks.
**Build:** ✅ Passed in CI.
**Lint:** ✅ The CI lint job passed.
**Typecheck:** ✅ The CI lint job and a local `tsc --noEmit` passed.
**Scenarios:** ⏭️ Skipped — task with inline tests.
**Refactor:** ✅ Completed — one `WIPE_LOGINS` command now serves all three agents.
**PR Scope:** ✅ Harbor changes serve this ticket. The PR also carries EAKS54 and XVQZSW, which it depends on for the `grok` identity.
**Dep Drift:** ✅ Clean — no dependency changes.
**Parent Epic:** N/A
**Reconcile:** ✅ Follows the Antigravity runner's structure.
**Experience:** ⏭️ N/A — internal evaluation tooling.
**Surface Evidence:** ⚠️ The plugin package, the pinned image (built on 2026-12-28) and the spend supervisor were exercised offline. No signed-in trial ran.
**Evidence limits:** ⚠️ Paid live trials are out of scope, so no Grok model has completed a Harbor trial yet.

## Done When

| Criterion                                          | Evidence                                                                                                     |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Hosts normalize, and prepare pins the CLI and plugins | `intake/test_runner.py` checks both names, the pinned URLs and digests, and the packaged plugin files          |
| Login writes a `0600` file                         | `intake/test_agent_cleanup.py`                                                                               |
| Trials wipe the login on setup failure and exit    | `intake/test_agent_cleanup.py` covers setup failure, cancellation, late setup in both subclasses, a failed first command, and removal of real files after a successful or failed author run |
| grok-4.6 pricing, including long context           | `test-trial-spend.cjs` covers both tiers, resumed sessions, usage seen only in the total, and missing prices |
| Intake, delivery and scenario accept Grok          | `delivery/test_delivery.py`, `test_intake_cutoff.py` and the `scenario/` suites                              |

## Independent review

Codex approved the final Harbor code (`7c8c4a83-fee4-4f15-92e5-13f6a52ea48d`, cross-agent).
Earlier rounds led to fixes for login cleanup, Grok spend and invalid runs that could pass.
Claude is the assigned reviewer. Delivery also counts a Codex approval of a Grok author, as EAKS54 specifies.
