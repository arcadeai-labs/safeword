# Verify — finish-already-passing-scenarios (ZT2RJ9)

Run 2026-12-24 on this branch, based on public `main` at `7ccc4e883`. The latest full run of this pull request, with this fix in it, passed 12,213 unit tests and 551 scenarios on 2026-12-25; `recover-from-late-scenario-gaps` (AK1FRZ) has the details.

## Verify Checklist

**Test Suite:** ✓ 12474/12474 tests pass (23 skipped). In the full run 12440 passed and 34 in `project-pr-ready.test.ts` failed, because the Claude app sets `GIT_CEILING_DIRECTORIES` in its shell and that command refuses to run with it. With the variable unset, the file passed 46 of 46. Relay 198 passed (1 skipped), collector 153 passed, Harbor unit tests 138 run (6 skipped).
**Gherkin:** ✅ Acceptance lane passes: 601 scenarios, 12429 steps. In the first run 3 examples in one unrelated feature got empty CLI output, because the readiness rerun above rebuilt the CLI while they were using it. A second full run with nothing else building passed all 601. The proof-tag tests passed in the full suite.
**Build:** ✅ Success.
**Lint:** ✅ Clean (ESLint, Gherkin and Markdown lint).
**Typecheck:** ✅ Clean.
**Scenarios:** ⏭️ Skipped — task ticket, no test-definitions.md. Inline `done_when`: 4/4 met.
**Refactor:** ✅ No change warranted — one optional field passed through the existing request.
**PR Scope:** ✅ Diff matches ticket scope: the review option and its saved record; the TDD guide, reviewer rules and GREEN refusal; one docs-site paragraph; tests; regenerated Codex, Cursor and catalogue files. `plugin/` is unchanged.
**Dep Drift:** ✅ Clean (no dependency changes).
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation.
**Experience:** ✅ Walked an assistant through a scenario that already passes, with every planning gate on; worst step = keeping the break in place until the review finishes; new steps vs before = 3 (break, declare, restore), where before there was no way through.
**Surface Evidence:** ✅ 3/3 affected surfaces have recorded proof (below).
**Evidence limits:** ⚠️ This run had no paid Harbor build. Later real builds followed the new guide from start to finish and closed their tickets: Codex on 2026-12-24 (one temporary break), and Claude twice on 2026-12-25 (seven, then three on `1f1cfc275`). `bun audit` reports one moderate advisory (postcss-selector-parser, GHSA-67xj-gfww-g738) that this change does not touch.

## Surface evidence

| Surface | Proof | Result |
| --- | --- | --- |
| Safeword CLI and Codex hook | `already-passing-scenario.test.ts` drives the built CLI and the Codex pre-tool hook | GREEN refused with no review, after a passing run, and after a declared break that still passed. GREEN allowed after a declared break failed, was approved and the code was restored |
| Full feature flow | A scratch copy of `plan-execution-journey.test.ts` with a second scenario that already passes, and the planning, scenario and RED gates on | RED ticked with a commit, break edit allowed, GREEN refused, declared break approved, code restored, GREEN allowed |
| Reviewer instructions | `executable-red.live.test.ts` with a real Claude reviewer; a scratch project with real Claude and Codex reviewers | 7/7 live cases correct, including approving the declared break and rejecting one that stops in `Given`. Both reviewers approved a declared break; both refused a passing run and named the break as the fix |

## done_when evidence

| Criterion | Evidence | Result |
| --- | --- | --- |
| Real CLI and hook take an already-passing scenario to GREEN | The new test failed before the change because the refusal named no way forward, and passes after it | pass |
| No reviewed failing run is still refused | The other two cases in the same test, one with a declared break that passed | pass |
| A real reviewer approves a break that fails at Then and rejects one that stops in Given | Live reviewer cases `declared-break` and `declared-break-before-when` | pass |
| Copies agree, generated files are current, all checks pass | "All 5 generated surfaces current", and the checklist above | pass |

**Quality review:** Codex (cross-agent). Ticket review db5d9f44 approved. Change review 9a5f3b07 and the final review of the committed files, 35ed7290, approved with no findings. The implement exit is not stamped, because this checkout has no base branch that shares history with the public repository, so Safeword cannot list the changed files.
