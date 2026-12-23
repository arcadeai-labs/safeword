# Verify — retro-posting-opt-in (YY2GZ7)

Run 2026-12-23 on branch `retro-files-to-public-repo`, on top of the merge with public `main` at `d6c72a436`, with the closeout receipt fix in the worktree. Every check below ran on that state.

## Verify Checklist

**Test Suite:** ✓ 12452/12452 tests pass (21 skipped). The full run passed 12451 and failed one, in `tests/integration/delivery-checklist-boundary.test.ts`: its stand-in reviewer did not start within the probe's time limit (`probe_timed_out`). This change does not touch that code, and the whole file passed when rerun (22/22). Relay: 198 passed, 1 skipped. Collector: 153 passed. Harbor: 138 run, 6 skipped. Two full runs before the last two merges from `main` also had failures:

- The first failed two tests that expected posting to be on by default (`tests/commands/codex-hook.test.ts`, `tests/review/scenario-handoff.test.ts`). They now opt in.
- The second, with lint and the acceptance scenarios running beside it, failed `tests/cli-protocol/review-alternate-authentication.test.ts` (an 800 ms reviewer limit) and `tests/go-lint/lifecycle.test.ts` (SIGHUP). Both passed 3 of 3 reruns alone and every full run since. The SIGHUP failure was the test reading the linter's process ID before it was written; arcadeai-labs/safeword PR 22, now merged in, fixes it.

**Gherkin:** ✅ Acceptance lane passes: 601 scenarios, 12429 steps.
**Build:** ✅ Success (CLI and website).
**Lint:** ✅ Clean (eslint, prettier, Gherkin lint).
**Typecheck:** ✅ Clean (`tsc`, website check, mypy).
**Scenarios:** ⏭️ Skipped — task ticket, no test-definitions.md. Inline `done_when`: 3/3 met.
**Refactor:** ✅ No change warranted — a changed default and one early return.
**PR Scope:** ✅ Diff matches ticket scope: the default in `self-report.ts`; the check in `commands/retro.ts` and its message in `retro-handlers.ts`; the reminder in `retro-nudge.ts`; the closeout report; the guides, skill, README and configuration reference; their tests; regenerated Codex bundle, historical catalogue, lifecycle fixtures and installed copies; and this repository's own `.safeword/config.json`. `.safeword/version` returns to main's value, which this branch had changed by accident. `plugin/` matches main.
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

This repository's own config (added to the scope on 2026-12-23 at 14:12Z): `readSelfReportConfig` returns `file: false` for this checkout from this branch's code and from the installed 3.0.4 plugin. In an empty project 3.0.4 returns `true`, which is why the setting is written out instead of removed.

**Quality review:** Codex (cross-agent).

- Ticket: review fccf3d9b approved.
- Code: review 9dcc43b9 requested one change, which was made; review f578acdd then approved 23 files. It noted, without blocking, that closeout reads a failed command's report from stderr; `main` does the same, so it is not part of this change.
- Three test files edited later: review 12a282b0 requested one change about the relay, which is out of scope and switched off. The ticket log has the answer.
- This repository's own config, added later: review 258616c2 approved it with the ticket's current text.
- `tests/hooks/self-report.test.ts` was not sent, because its existing fake credentials trip the review's secret check.
- Closeout receipt fix, made after Cursor Bugbot's finding on the pull request: review 1b5e15f6 requested the same rule for a fresh run. Closeout cannot reach that case while posting is off (the ticket log says why), and review ffe17234 approved the fix with that evidence. The new test in `closeout-cleanup.test.ts` failed first; the file passes 134/134.
