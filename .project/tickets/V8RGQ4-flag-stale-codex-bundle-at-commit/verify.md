# Verify — flag-stale-codex-bundle-at-commit (V8RGQ4)

Run 2026-12-23 on branch `claude/commit-bundle-check-d7666a`. The change is commit `3130c3a`, on `main` at `e61c333`. The full run used the same files before they were committed.

## Verify Checklist

**Test Suite:** ✓ 161/161 tests pass in a targeted run only. ⚠️ The one full local run was not clean: 12398 passed and 36 failed, in `tests/integration/project-pr-ready.test.ts` (34) and `tests/review/job.test.ts` (2). The targeted run covers both of those files and the new test. Causes are under Evidence limits; public CI on the pull request is the clean-run evidence still to come. Harbor Python suite: 138 run, 6 skipped, none failed.
**Gherkin:** ✅ Acceptance lane passes (601/601 scenarios).
**Build:** ✅ Success (packages and website).
**Lint:** ✅ Clean (`eslint`, `prettier`, `markdownlint`; pre-commit hooks on `3130c3a`).
**Typecheck:** ✅ Clean (`tsc`, website `astro check`, `mypy`).
**Scenarios:** ⏭️ Skipped (task ticket, no test-definitions.md). Inline `done_when`: 5/5 met.
**Refactor:** ✅ No change warranted. The gate script's Codex check moved into a function so both modes call the same one.
**PR Scope:** ✅ Diff matches ticket scope. 3 files plus this ticket: `.husky/pre-commit`, `packages/cli/scripts/check-generated-surfaces.ts` and `packages/cli/tests/scripts/pre-commit-codex-bundle.test.ts`. No CLI source, template or generated file changed.
**Dep Drift:** ✅ Clean (no dependency manifest changes).
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation. The new mode is a flag on the existing gate, and the test runs a hook file with stub binaries like `tests/commands/hook-shim-runtime.test.ts`.
**Experience:** ✅ No new friction beyond the intended refusal. Walked a contributor through a source commit with a stale bundle; worst step = regenerating without staging, which is refused with the exact `git add` command; new steps vs before = 0 for a current bundle, and the regenerate step moves from after a failed CI run to before the commit.
**Surface Evidence:** ✅ 2/2 affected surfaces have recorded proof.

| Affected surface                                 | Proof                                                                                                      | Result                                                                                                       |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `.husky/pre-commit`                              | Real hook with its real tools on a one-string `packages/cli/src/` edit: stale, unstaged and staged bundles | stale: refused, names the regenerate command; unstaged: refused, names `git add`; staged: passes, 5 surfaces |
| `.husky/pre-commit`, nothing under `src/` staged | Same run, with only a test file staged                                                                     | passes, no generated-surface check                                                                           |
| `check-generated-surfaces.ts --codex-only`       | New test against the real tree, and a direct run                                                           | checks only the Codex plugin                                                                                 |

**Cost:** On a one-string source change, the full five-surface check took 4.8–5.3s and the Codex comparison 0.2–0.25s. On the finished change, `--codex-only` takes 0.15–0.19s end to end and the full check 4.0s.

**Evidence limits:** ⚠️ 36 tests did not pass in the one full local run, all in two files this change does not touch.

- 34 in `project-pr-ready.test.ts`: `project pr-ready` refuses to run while `GIT_CEILING_DIRECTORIES` is set, and the desktop app sets it in this session. The same 34 repeat with it set, and all pass with it unset.
- 2 in `review/job.test.ts`: not diagnosed. Both passed in the next two runs, so they look flaky. A different test in that file failed in CI on `main` at `e61c333`.
- No automated test reads the real refusal wording: the hook tests stub the gate, and the `--codex-only` test accepts a stale or a current checkout. The proof that the message names the regenerate command is the run of the real hook in the table above.

**Supply chain:** ✅ No dependency change. `bun audit` reports one moderate advisory (postcss-selector-parser) that this branch did not introduce; the Python audits are clean.

**Quality review:** Codex (cross-agent). The first intake review asked for the unstaged-bundle case, which was added; the second approved (30054bb3). Codex approved the change with no findings before the commit (1774ffaf). That approval went stale when the ticket log changed, and Codex exited without a review on the repeat, so a separate Claude process approved commit `3130c3a` (6690cb43, degraded independence) with three warnings, answered in the ticket log.
