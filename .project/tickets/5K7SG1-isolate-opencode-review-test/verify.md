# Keep contributor review tools out of offline tests

Focused verification on macOS, 2026-12-31 UTC, based on `3624aa44`.

## Verify Checklist

**Test Suite:** All 10 self-contained workflow tests passed. Smoke tests passed with 1,782 successes and 18 skips. One setup timed out on its first attempt and passed on the built-in retry.
**Gherkin:** Skipped for this focused test-only change.
**Build:** The CLI test wrapper rebuilt JavaScript and declarations successfully.
**Lint:** ESLint, Prettier and Git whitespace checks passed on the test change.
**Typecheck:** CLI TypeScript passed.
**Scenarios:** Inline task checks below. No feature ledger.
**Refactor:** The two tests share one isolated launcher.
**PR Scope:** Only the self-contained workflow test and this ticket changed.
**Dep Drift:** No dependency or lockfile change.
**Parent Epic:** N/A.
**Reconcile:** Reuses the trusted reviewer directory and real Bun executable helpers.
**Experience:** N/A. Production reviewer selection and contributor configuration are unchanged.
**Surface Evidence:** Generated OpenCode and Claude review commands exercised against the fixture Codex executable.
**Evidence limits:** Focused and smoke runs only. No full repository verification or CI. The regression covers discovery on the inherited search path. It does not enforce an OS sandbox for future runs.

## How the regression was checked

Both cases put recording executables for Claude, Codex and OpenCode on the parent
search path. Before the fix, the OpenCode case failed because the fake Claude
was called twice. The Claude case passed. After the fix neither case recorded
a call. Both still required an approved response from the fixture Codex, and
OpenCode still checked the contents of the review packet.

The launcher gives the child a temporary home and an explicit environment.
Its search path contains the fixture commands, Bun and the required system tools.
The parent search path is restored in a finally block.

The following test commands ran with outbound networking disabled by macOS
and installed vendor commands excluded from the outer runner's search path.
The recording commands remained available to the parent inside the tests.

```sh
scripts/dev bun run --cwd packages/cli test --maxWorkers=1 tests/integration/self-contained-agent-workflows.test.ts
scripts/dev bun run test:smoke
```
