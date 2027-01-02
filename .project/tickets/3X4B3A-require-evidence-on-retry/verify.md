# Keep verification requirements in force when agents retry

## Retry guidance follow-up, 2027-01-02 UTC

**PR Scope:** ✅ Only retry guidance, its tests, generated mirrors and ticket evidence changed in this follow-up. Skill requirements and the session scope of invocation records are unchanged.

**Test Suite:** ✅ Five focused cases first failed because no ticket appeared. The first eight-suite run exposed two fixture assumptions. An unbound test for 902 had selected 901 when their timestamps tied, and a task checked for one word instead of a blocked decision. Binding fixtures to their own sessions and checking decisions corrected both. The seven suites below plus `tests/lifecycle/origin-main-contract.test.ts` passed all 88 tests. After formatting the message, 12 selected cases in the four affected suites passed. The final whole-ticket rerun passed all eight cases after strengthening two success assertions.

**Build and typecheck:** ✅ `scripts/dev bun run verify:local` passed 1,402 local tests, 315 offline Python tests with six skips, builds and type checks. These runs overlap. Full and acceptance checks belong to CI on a future push. Earlier results below refer only to their named revision.

**Lint and generation:** ✅ Scoped ESLint on integration tests, Prettier, Git whitespace checks, template parity and all six generated checks passed. The root linter ignores shipped templates. The lifecycle manifest changed only its template digest. The retry still identifies the ticket and missing command, and offers `/explain`. The helper itself reports missing run identity. No alternate recovery or bypass was added.

**Dep Drift:** ✅ No dependency change. The repository dependency plan passed. Go reported zero vulnerable calls, one finding in imported packages and 19 in required modules.

## Earlier verification

## Verify Checklist

Verified `7e2b9661` on macOS on 2027-01-01 UTC against `e81f9ec0`.

**Test Suite:** ✓ 12501/12501 tests pass among executed cases. CLI 11,995 passed and 32 skipped. Relay 198 passed and one skipped. Collector 153 passed. Harbor 155 passed and six skipped. The Go checker has no test files.
**Gherkin:** ✅ 479 scenarios, 8,982 steps and 45 additional proof checks passed.
**Build:** ✅ Package, website and Go builds passed.
**Lint:** ✅ Repository lint with an 8 GB Node heap, Prettier and Git whitespace checks passed.
**Typecheck:** ✅ TypeScript, website, 110 Python files and the separate four-file routing check passed.
**Scenarios:** All inline task cases passed. No feature ledger.
**Refactor:** Reused the Stop harness for whole-ticket review and the installed skill recorder for recovery and unfinished-scenario fixtures.
**PR Scope:** ✅ The change removes one retry exemption in the shared Stop hook. The mirror, generated digests, integration tests and ticket records support that change. No batching, state recovery, new skill requirements or marketplace changes.
**Dep Drift:** No dependency changes. Bun found no issues in 1,335 packages. Python audits passed. Go reported no affected calls, with one finding in imported packages and 19 in required modules.
**Parent Epic:** N/A.
**Reconcile:** The template and installed hook match. All 224 pairs, seven contracts and five generated surfaces passed. The lifecycle manifest changed only its template digest.
**Audit:** The diff audit found no dependency violations across 718 modules. The tests check both the hook's reply and the pending list after a retry and after recovery.
**Experience:** A developer retrying completion sees which skills are still missing. Once the required skills run, the hook can finish if all other checks pass. A second attempt alone no longer clears the pending feature. The hardest case is an unrelated task passing first. The subsequent retry must still identify the feature's missing evidence.
**Surface Evidence:** 73 tests passed in seven suites. The generated Claude plugin also passed the offline checks below.
**Evidence limits:** No live editor or release test. Records establish invocation in the session. They do not prove success for a particular ticket. No session identity still means no session skill check.

## Regression and recovery

Before the change, five of 38 tests failed. A retry accepted a feature alone
or behind a task, a missing audit, another session's records and a task missing
a required whole-ticket review. Run the focused checks from the repository root.

```sh
scripts/dev bun run --cwd packages/cli test --maxWorkers=1 \
  tests/integration/close-edit-done-gate.test.ts \
  tests/integration/skill-gate-integration.test.ts \
  tests/integration/status-close-gate.test.ts \
  tests/integration/whole-ticket-quality-refactor.test.ts \
  tests/integration/stop-typecheck-gate.test.ts \
  tests/integration/codex-cursor-skill-fallback.test.ts \
  tests/integration/codex-close-edit-done-gate.test.ts
```

In two disposable projects, run the candidate Claude Stop hook against a pending
feature alone and after a passing task. The feature remained pending with an
audit from a different session and with only verification in its own session.
After the bundled recorder logged the audit for the same session, the hook
exited successfully with no message and the pending list was empty. A separate
control without a session ID completed on both first attempt and retry.

## Earlier runs

The initial offline sandbox blocked local relay connections and a fixture
package download. The focused run used the CLI package command with package
access and host reviewer commands excluded from PATH.

On the first full run the reviewer fixture in `tests/review/degraded-explanation.test.ts`
timed out checking compatibility before it reached its expected process exit.
Both tests passed unchanged in isolation. The complete Safeword verification
run passed with `VITEST_MAX_WORKERS=2`, the repository's CI worker count.
No test, assertion or timeout was relaxed.
