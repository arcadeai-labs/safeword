# Verify: Offer a spike once approaches are compared (7518M9)

Checked on 2026-12-28. The code is `66134b4304`. GitHub tested that commit merged with `main`. The commit that adds this file changes only this ticket's records.

## Verify Checklist

**Test Suite:** ✓ 11349/11349 tests pass (12 skipped) on GitHub, on Node 22 and Node 24. Every host contract group passes on both
**Gherkin:** ✅ Acceptance lane passes, 540 of 540 scenarios on GitHub and on a Mac. That lane covers `packages/cli/features` only. The spike scenarios are in the root `features` folder, which GitHub doesn't run, so they were run on a Mac
**Build:** ✅ Success
**Lint:** ✅ Clean
**Typecheck:** ✅ TypeScript is clean. The local Python check reports 12 errors, in files this change doesn't touch
**Scenarios:** ⏭️ Skipped — task with inline tests, all six checked off
**Refactor:** ✅ No change warranted — this edits guides, and their copies come from the generators
**PR Scope:** ✅ Diff matches the ticket's scope: the guides, their generated copies, the plan template, scenarios, one new test and this ticket
**Dep Drift:** ✅ Clean, no dependency changes
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation
**Experience:** ✅ Walked a developer from approved scenarios to a reviewed plan, using eight agent trials; worst step = answering the spike question, which stops the agent until they choose; new steps vs before = 0, because the question moved from the scenario check
**Surface Evidence:** ✅ Claude and Codex planned real projects with these guides, and the edit hooks ran for Claude, Codex and Cursor, below
**Evidence limits:** ⚠️ No agent has gone on to run a spike with the new guides. The trials were one run per project and agent. Nothing was tried in a live Cursor or OpenCode session. No separate audit was run

## Proof by surface

| Surface                 | What ran                                                                | Result                                                                             |
| ----------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Claude and Codex guides | Four trials with the offer moved, then four with the stricter rule too  | With both, each agent offered the needed spike and skipped the one it didn't need  |
| Claude, Codex, Cursor   | `spike-planning-freeze.test.ts`, which runs the real edit hooks         | A spike worktree accepts code, and freezes once its ticket files are edited        |
| All generated copies    | `check-generated-surfaces.ts` and the dogfood parity check              | Clean                                                                              |
| Spike scenarios         | All 33, and the changed ones against the older guides                   | All pass here. Five fail on `main`, and two more failed until the rule was added    |

The trials and their results are described in [pull request 104](https://github.com/arcadeai-labs/safeword/pull/104).

## Test runs on a Mac

The full run passed 13,205 tests. Six failed, and one more file couldn't install a package. Five of the six refuse to run with uncommitted changes, and the sixth is an OpenCode test that timed out. All three affected files pass when rerun on the committed code.

## Independent review

Codex approved every hand-written file in review `ecdcc77c-61b3-4b8c-91ef-d0ba9c605aef`. It approved this ticket's contract in review `930fa519-501a-4966-8889-a0cb4ea04c98`. Neither had findings.

## Wording fix after Cursor Bugbot's review

Commit `79eddea` answers two comments. The planning guide now says to finish the draft plan a spike check saved instead of replacing it from the template. The spike skill now warns that editing any file in the ticket's folder freezes the spike worktree.

- **Tests:** one new scenario and one new check failed before the fix, and all 34 spike scenarios pass now. The freeze test also covers `impl-plan.md` on Claude, Codex and Cursor. The acceptance lane and 445 related tests pass on a Mac. The full suite was left to GitHub.
- **Review:** Codex approved the hand-written files again in review `60e20cf7-558a-46db-841e-e42ae73c7246`, with no findings.
- **Follow-up:** Bugbot then found that "keep" could preserve a rejected approach's assumption. Commit `b838b97` keeps the candidates and updates the riskiest assumption and `Spike:` line to match the chosen approach. The check failed before the change. The 34 spike scenarios, 445 related tests and the acceptance lane pass on a Mac.
- **Follow-up review:** Codex requested changes in review `93e6c1b7-5d1d-480f-a8d9-562246f63ad1`, with one finding. The scenario "Reviewed spike planning reaches production without experimental history" performs three actions, and the authoring rule allows one. That scenario is unchanged from `main`, so it was left out of this ticket. Codex reported nothing about the fix.
- The agent trials were not repeated.
