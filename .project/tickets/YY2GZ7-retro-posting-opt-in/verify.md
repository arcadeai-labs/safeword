# Verify — retro-posting-opt-in (YY2GZ7)

Run 2026-12-23 on branch `retro-files-to-public-repo`, on top of the merge with public `main` at `ac5479508`, with the change uncommitted in the worktree.

## Verify Checklist

**Test Suite:** ✓ 12441/12441 tests pass (23 skipped). The full run passed 12439 and failed 2, in `tests/commands/codex-hook.test.ts` and `tests/review/scenario-handoff.test.ts`: both expected posting to be on by default. They now opt in, and both files pass on rerun (126/126). The full suite was not repeated after that edit, which touched only test files. Relay: 198 passed, 1 skipped, after the same fix to one test. Collector: 153 passed. Harbor: 138 run, 6 skipped.
**Gherkin:** ✅ Acceptance lane passes: 601 scenarios, 12429 steps.
**Build:** ✅ Success (CLI and website).
**Lint:** ✅ Clean (eslint, prettier, Gherkin lint).
**Typecheck:** ✅ Clean (`tsc`, website check, mypy).
**Scenarios:** ⏭️ Skipped — task ticket, no test-definitions.md. Inline `done_when`: 3/3 met.
**Refactor:** ✅ No change warranted — a changed default and one early return.
**PR Scope:** ✅ Diff matches ticket scope: the default in `self-report.ts`; the check in `commands/retro.ts` and its message in `retro-handlers.ts`; the reminder in `retro-nudge.ts`; the closeout report; the guides, skill, README and configuration reference; their tests; regenerated Codex bundle, historical catalogue, lifecycle fixtures and installed copies. `.safeword/version` returns to main's value, which this branch had changed by accident. `plugin/` matches main.
**Dep Drift:** ✅ Clean (no dependency changes).
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation.
**Experience:** ✅ Walked a developer through `safeword retro run` in a project that never opted in; worst step = finding out that nothing was posted, which the output says along with the setting to change; new steps vs before = 1, once per project, and only for people who want public issues.
**Surface Evidence:** ⏭️ N/A — no spec surfaces. The command was run by hand from source; the prompt and stop hooks, the packaged Codex hook and closeout are covered by their integration tests.
**Evidence limits:** ⚠️ No live issue was posted, because that would be public; posting is proven against a fake GitHub. `bun audit` reports one moderate advisory (postcss-selector-parser, GHSA-67xj-gfww-g738) that this change does not touch; CI audits at high severity.

## done_when evidence

| Criterion                                                                                               | Evidence                                                                                                                                                                                                                                                                           | Result |
| ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| With no setting, or a malformed config, a retro with findings makes no GitHub request and saves locally | Ran the command both ways with a stand-in `gh`: each saved its finding, exited 0 and said how to opt in; the only `gh` call was the local token lookup. `configured-wiring.test.ts` and `retro.test.ts` cover the missing setting, and `self-report.test.ts` the malformed config | pass   |
| With `selfReport.file: true`, posting works as before                                                   | The existing posting tests pass with an explicit opt-in, including ORR-010 through the real CLI wiring                                                                                                                                                                             | pass   |
| Tests and acceptance scenarios pass; all 5 generated surfaces are current                               | Counts above; "All 5 generated surfaces current"                                                                                                                                                                                                                                   | pass   |

**Quality review:** Codex (cross-agent).

- Ticket: review fccf3d9b approved.
- Code: review 9dcc43b9 requested one change, which was made; review f578acdd then approved 23 files. It noted, without blocking, that closeout reads a failed command's report from stderr; `main` does the same, so it is not part of this change.
- Three test files edited later: review 12a282b0 requested one change about the relay, which is out of scope and switched off. The ticket log has the answer.
- `tests/hooks/self-report.test.ts` was not sent, because its existing fake credentials trip the review's secret check.
