# Keep pending verification visible

## Verify Checklist

Verified `d186dc7c` against `222fe71f` on 2027-01-02 UTC. The six source files and six test files match the independently reviewed repair at `604f6299`. Rebuilt the installed hooks and generated records on this base.

**Test Suite:** ✓ `scripts/dev bun run verify:local` passed 2,127 tests with seven skips. All 215 focused tests in nine files passed separately.
**Gherkin:** No feature or step changes. Full and acceptance runs on this commit await CI.
**Build:** ✅ Local build passed.
**Lint:** ✅ Git whitespace and commit checks passed. `scripts/dev bun run lint` passed.
**Typecheck:** ✅ Package, website and OpenCode checks passed. Harbor results below apply only to the combined check.
**Scenarios:** Both hosts passed the shared recovery and evidence-change tests. The shared writer tests cover interrupted and competing updates. Codex also checks damaged sibling worktrees. Claude checks the checkout of the session’s last edit, so another checkout’s pending check can wait until the session returns there.
**Refactor:** The observers and Stop hooks share the same session writer. Resume takes that lock while updating the session file. The separate pause note remains outside the lock, so concurrent pause and resume commands can overwrite each other’s note changes.
**PR Scope:** ✅ Pending verification, session writers, tests, generated records and this ticket only. No Harbor, retry exemption, batching or marketplace changes.
**Dep Drift:** No dependency changes. Combined dependency checks below.
**Parent Epic:** N/A.
**Reconcile:** Installed hooks match the templates. All five generated surfaces passed. Only the template fingerprint changed in the lifecycle manifest.
**Audit:** No dependency violations in 721 modules. Independent implementation review `5e4e10e9-3a2e-45e6-a48f-63c7e482bb9e` covered the repair before updating the base.
**Experience:** A failed save tells the user where to repair the file. A saved marker restores the pending check on retry. If no storage is writable the user must repair access, reopen the ticket and repeat the closing edit. A killed writer can leave a lock. After half a second the hook asks the user to retry and remove the lock only after confirming no writer remains.
**Surface Evidence:** Claude and Codex tests drive real hook entry points in disposable projects. They inspect both the response and saved state. A test command closes a second ticket before the first finishes, then verifies that the second stays pending. Changing the ticket, report or ledger during a check forces a retry.
**Evidence limits:** Offline only. The read-only pause note case skips under root and the interrupted-write case skips on Windows. Both ran here. A hard block can defer optional Codex retro work until a later stop and can suppress an optional architecture reminder.

## Focused checks

```sh
scripts/dev bun run --cwd packages/cli test --maxWorkers=1 \
  tests/hooks/quality-state-read.test.ts \
  tests/integration/close-edit-done-gate.test.ts \
  tests/integration/codex-close-edit-done-gate.test.ts \
  tests/integration/feature-session.test.ts \
  tests/integration/codex-stop-retro.test.ts \
  tests/integration/skill-gate-integration.test.ts \
  tests/uid-dependent-permission-tripwire.test.ts \
  tests/integration/plain-work-updates.test.ts \
  tests/integration/public-retro-lifecycle.test.ts
```

## Combined check

Local test commit `1055cb75` combines this fix with the retry fix from `df3658ee` and the five Harbor files from `95801b81`. Both sets of imports were kept in the shared test file. Generated records were rebuilt. No Harbor files are in this ticket's diff.

- Local checks passed 2,127 tests with seven skips. A separate run passed 258 tests across the nine files above plus `status-close-gate`, `whole-ticket-quality-refactor`, `stop-typecheck-gate`, `codex-cursor-skill-fallback`, `review-candidate-share` and `codex-isolated-project`. The two runs overlap.
- Locked mypy passed all 111 files and Ruff passed the five repaired files. Dependency checks passed. Go reported no affected calls, one finding in imported packages and 19 in required modules.

## Earlier results

At `9781cb7e` three CLI cases failed. The repair distinguishes a real checkout from an empty or config-only Git directory and exercises structural write failures. At `604f6299` two timing cases failed under load in `review-candidate-share` and `codex-isolated-project`. Both files passed unchanged on retry (nine tests). Earlier acceptance checks passed 479 scenarios and 45 proofs. The 12 Python errors in five unchanged Harbor files were addressed separately.
