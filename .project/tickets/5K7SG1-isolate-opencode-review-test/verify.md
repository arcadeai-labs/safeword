# Keep contributor review tools out of offline tests

Verified `f9e1241e` against `f53472ec` on macOS, 2027-01-01 UTC.

## Verify Checklist

**Test Suite:** ✓ 12489/12489 tests pass among executed cases. CLI 11,983 passed and 32 skipped. Relay 198 passed and one skipped. Collector 153 passed. Harbor 155 passed and six skipped. The Go checker has no test files.
**Gherkin:** ✅ 479 scenarios, 8,982 steps and 45 additional proof checks passed.
**Build:** ✅ Package, website and Go builds passed.
**Lint:** ✅ Repository lint with an 8 GB Node heap, Prettier and Git whitespace checks passed.
**Typecheck:** ✅ TypeScript, website, 110 Python files and the separate four-file routing check passed.
**Scenarios:** All three inline checks passed. No separate feature ledger.
**Refactor:** The two tests share one isolated launcher.
**PR Scope:** ✅ Only the self-contained workflow test and its ticket records changed.
**Dep Drift:** No dependency edits. Existing documentation gaps remain. Bun and Python audits passed. The Go scanner reported no affected calls.
**Parent Epic:** N/A.
**Reconcile:** Reuses the trusted reviewer directory and real Bun executable helpers.
**Experience:** N/A. Production reviewer selection and contributor configuration are unchanged.
**Surface Evidence:** The generated OpenCode and Claude review commands ran against the fixture Codex executable. All 10 tests in the file passed offline on this commit.
**Evidence limits:** This checks discovery on the inherited search path. It does not sandbox future absolute paths. The full suite excluded vendor commands from the outer search path. The focused run also blocked outbound networking.

## How the regression was checked

Both cases put recording executables for Claude, Codex and OpenCode on the parent
search path. Before the fix, the OpenCode case failed because the fake Claude
was called twice. The Claude case passed. After the fix neither case recorded
a call. Both still required an approved response from the fixture Codex, and
OpenCode still checked the contents of the review packet.

The launcher gives the child a temporary home and an explicit environment.
Its search path contains the fixture commands, Bun and the required system tools.
The parent search path is restored in a finally block.

The fixture responds with approval to exercise the success path. That response alone cannot satisfy the tests. Both check the fixture call log, require no recorded parent calls and check for unwanted project files. This tests delivery, not reviewer judgment.

The original smoke run on the earlier base had 1,782 passes and 18 skips, including a setup that passed on its built-in retry. The current full verification run exited zero. Reproduce the focused check with:

```sh
scripts/dev bun run --cwd packages/cli test --maxWorkers=1 tests/integration/self-contained-agent-workflows.test.ts
```
