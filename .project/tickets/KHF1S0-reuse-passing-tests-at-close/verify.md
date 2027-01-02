# Verify: Part 1 of issue #164

## Verify Checklist

**Test Suite:** ✓ 1402/1402 tests pass in `verify:local`, and 429/429 in the covering run. The full suite did not run locally; CI runs it on pull request #166.
**Gherkin:** ⏭️ Skipped — left to CI; no feature file or step changed
**Build:** ✅ Success
**Lint:** ✅ Clean on the changed files
**Typecheck:** ✅ Clean
**Scenarios:** ⏭️ Skipped — task with inline tests, no scenarios
**Refactor:** ✅ Completed — the gate and project verify share one recording function
**PR Scope:** ✅ Diff matches ticket scope
**Dep Drift:** ✅ Clean — no dependency changed
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation
**Experience:** ✅ Walked a developer through verify, then close; worst step = closing still runs the tests when the gate uses a different test command, as before; new steps vs before = 0. Verify now says when that will happen.
**Audit:** Audit passed — no dependency violations, no findings
**Independent review:** ✅ Codex approved the final version (a944b154). Earlier passes found four issues: three fixed, one kept by decision (no time limit on the full suite).
**Evidence limits:** ⚠️ 20 reviewer and installed-plugin tests fail on this machine, and fail the same way on clean origin/main dd55a8f7. Some need `/bin/zsh`, which is not installed.

## Local runs

- `scripts/dev bun run verify:local`: 1,402 tests, build and typechecks pass.
- Covering tests, 22 files, 429 tests pass (some also run in the quick tests): `project-verify-pass-reuse`, `project-checks`, `hooks/test-runner*`, `hooks/done-gate*`, `completion-hook-budget`, `test-plan/*`, `done-lane-selection`, `verify-skill`, `cli-protocol/catalog`, `remaining-hooks-follow-project`, `cursor-pretooluse-gate`, `codex-hook`.
- `check-generated-surfaces.ts --fix` verified all six surfaces.
