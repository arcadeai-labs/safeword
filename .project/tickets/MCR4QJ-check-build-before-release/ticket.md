---
id: MCR4QJ
slug: check-build-before-release
type: task
phase: done
status: done
created: 2026-12-23T17:17:14.054Z
last_modified: 2026-12-23T21:32:00.000Z
scope:
  - A Harbor runner in `experiments/harbor/delivery/` that has Claude or Codex build the existing reservation feature with Safeword installed, from request to closed ticket, inside Docker.
  - A verdict with three parts reported separately - the hidden checks pass, a feature ticket is closed, and the other provider approved at least one review.
  - A README section with the commands, saying both hosts must pass on the release commit before a release is tagged.
  - The Claude install test in `packages/cli/tests/smoke/` runs its skill check in a project that has Safeword turned on. It is part of the same release check and could not pass before.
out_of_scope:
  - Running it in CI or on every pull request. It uses model accounts and costs money.
  - Changing Safeword itself, the planning runs, or their recorded results.
  - New features to build, comparisons without Safeword, and repeated trials.
  - Catching code written to fool the hidden checks, or forged tickets and reviews. The author is trusted, so the checks look for honest mistakes.
  - The release itself.
done_when:
  - The planning runs send the same author command as before, and the build run sends it without the wrapper that stops after planning.
  - The build run answers every stop with a scripted approval in the form Safeword asks for, ends when the ticket closes, and stops after a fixed number of replies if it never does.
  - The verdict passes only when all three parts pass, and a trial cut off by its budget without passing is reported as inconclusive.
  - In Docker, the untouched starter fails the hidden checks and a known-good solution passes them.
  - A real Codex run and a real Claude run each produce a verdict. This needs the user's Claude token.
---

# Show Claude and Codex can finish a feature before each release

**Goal:** One command has Claude or Codex build a small feature with Safeword in Docker and reports whether it worked, closed its ticket and was independently reviewed.

**Why:** The Harbor runs stop Codex after planning, so nothing shows Codex can finish a feature with a new Safeword version.

## Design

- **Reuse the planning runner.** It already installs the plugin from a Git revision, sets up the other provider as reviewer, meters one shared budget and saves traces. The only thing that ends its author early is a wrapper around the author command, so the command is split from the wrapper and the build run uses it alone.
- **Settle the product questions in the request.** This run tests delivery. The planning runs test whether the author asks. With nothing left to decide, scripted approvals are enough, so no model classifies questions and no run waits for an operator.
- **Use the reviewers Safeword ships.** A newer reviewer model can block work that users would get through, so the release check names the models in `packages/cli/src/review/policy.ts`.
- **Use the reservation feature.** Its starter and hidden checks already exist and have been passed by both Safeword and plain runs.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-23T17:17:14.054Z Started: Created ticket MCR4QJ
- 2026-12-23T17:11Z The user approved this work ("Add the Codex run"): test code only, two runs capped at about $3 each, and 3.0.5 waits for both hosts to pass.
- 2026-12-23T17:23Z Exercised the real setup and turn routing in Docker for both hosts, with a placeholder token and no model calls. The Safeword plugin installed, Codex signed in and each host got the other provider as reviewer. With real tickets made by the CLI, `route` replied when there was no ticket, replied while the ticket was open and finished once it closed. The launcher then graded both trials.
- 2026-12-23T17:30Z Codex reviews found a run could end early on ticket body text, and that wrong solutions could pass the hidden checks. The ticket header now decides, and `contract.mjs` compares every sequence of three requests with the rules in the request.
- 2026-12-23T17:34Z The user asked to use their existing Claude login from the keychain instead of a new token. Runs get only its short-lived access token, in memory.
- 2026-12-23T17:38Z Graded five solutions in Docker with the real `test.sh`: the untouched starter and three wrong solutions fail, and a known-good one passes. An earlier run with a closed ticket and an approved review scored reward 1.
- 2026-12-23T17:41Z Compared the planning author command from `main` (7bfb0f299) with this branch for both hosts, a first and later replies, and plain and quoted text. All 12 commands are byte-identical. The hidden check now also retries an early reservation after 100 others.
- 2026-12-23T17:42Z Codex's last review (96fbcba5) found no fault in the code. Its one open point is the real Claude and Codex runs, which come next on a local 3.0.5 build. The full CLI suite passed on this branch: 12,452 passed, 21 skipped.
- 2026-12-23T17:39:03.590Z Phase: intake → implement
- 2026-12-23T17:45Z Blocked until arcadeai-labs/safeword PR 43 merges. The real runs need a 3.0.5 build that contains it.
- 2026-12-23T17:51Z PR 43 merged (7ccc4e883). The runs use a local 3.0.5 build that differs from it only by version numbers and regenerated plugin files.
- 2026-12-23T18:05Z Codex run 1 failed with 2 independent approvals. It never got past scenario approval because the script's reply was not one Safeword records. The script now answers "Yes" or the approval line Safeword prints.
- 2026-12-23T18:16Z Codex run 2 was inconclusive at its $1.89 cap. It passed planning with 8 independent approvals and finished 2 of 4 examples.
- 2026-12-23T18:41Z Claude run 1 was inconclusive at its $3 cap, still in planning. Its Codex reviewer rejected the scenarios 20 times in a row. The run used gpt-6.2-sol, but Safeword ships gpt-6.1-sol, which approved the same files first time. The setup can now name the exact Codex model.
- 2026-12-23T21:13Z The user approved one more run per host, up to $6 each. Both started together.
- 2026-12-23T21:15Z The Claude install test failed on the 3.0.5 build because its project had never turned Safeword on, and Safeword records skill use only in projects that have. `record-skill-invocation.test.ts` checks that refusal on purpose, so the test was wrong. With an enrolled project it passes, 3 of 3.
- 2026-12-23T21:20Z The Codex install test passes from a checkout of public `main` (7ccc4e883), 2 of 2, including moving an old setup to the plugin from `arcadeai-labs/safeword@main`. On the local 3.0.5 build the plugin half passes. The migration half needs a Git address, so it could not use the unpublished build.
- 2026-12-23T21:21Z Claude run 2 failed, and the result is conclusive. It used about $2.36 and wrote no feature code. The fourth scenario review by Codex returned output Safeword could not use, so Claude followed the fallback and reviewed its own scenarios. Safeword only records scenario approval after a review by another agent, so the approval was ignored. A later status check then stopped Claude's turn without saying how to continue. Version 3.0.4 has the same rule.
- 2026-12-23T21:25Z Reproduced that dead end in a scratch test on public `main` (7ccc4e883). After a self-review, "yes" is not recorded. After a new review by another agent, the same "yes" is accepted.
- 2026-12-23T21:30Z Codex run 3 was inconclusive at its $6 cap. The feature passes the hidden checks, all 7 examples are done and the ticket has 13 independent approvals. It was cut off during the final review, before the ticket closed. Reviews by Claude used $3.91 of the $6.02.
- 2026-12-24T03:30Z The user approved one more run per host after a fix for the approval dead end, capped at $6 for Claude and $9 for Codex. Both used a local 3.0.5 build with that fix.
- 2026-12-24T04:16Z Claude run 3 failed, and the result is conclusive. It used about $2.47 and wrote no feature code. Codex approved the scenarios, but Claude checked that review through `npx` and then `bun.exe`. Safeword did not recognize either as a status check, so it never asked for approval and refused the scripted approval 11 times. Claude run 2 had also used `npx`, which I missed then.
- 2026-12-24T04:32Z Codex run 4 failed, and the result is conclusive. It used about $7.44, $3.65 of it on 20 reviews by Claude. The feature passes the hidden checks and all 8 scenarios. The ticket could not close because three scenarios already passed when first run, and Safeword accepts a scenario as done only after another agent has reviewed a failing run of it. Version 3.0.4 has the same rule.
- 2026-12-24T04:43Z Safeword also refused Codex's review of the finished code, because it wanted the uncommitted Safeword setup files reviewed too. That came from this test project, which started on `main` with the setup uncommitted. The build run now commits the setup and starts a branch, as a real project would. The new test fails without the change.
- 2026-12-24T04:52Z Ran the real setup in Docker for both hosts without model calls. Each author starts on the `reservations` branch with nothing uncommitted, and replies and grading still work.
- 2026-12-24T16:31Z The user approved one more run per host after both workflow fixes were combined, up to $6 for Claude and $9 for Codex. Both used a local 3.0.5 build of pull request 48 at `c59339a16`.
- 2026-12-24T17:25Z Claude run 4 was inconclusive at its $6 cap, with 9 independent approvals. Scenario approval worked. It finished 1 of 8 scenarios, and the feature does not work yet.
- 2026-12-24T17:26Z Codex run 5 was inconclusive at its $9 cap, with 16 independent approvals. The feature passes the hidden checks and all 4 scenarios are done. It was cut off while recording proof to close the ticket. Reviews by Claude used $5.42.
- 2026-12-24T17:30Z Both runs lost money to the same Safeword bug. After the first `REFACTOR skip: <reason>` row, Safeword counted the approved scenarios as changed and blocked code edits until the scenarios and both plans were reviewed again. That cost Codex about $2.70 and Claude at least $1.50. The cause is `beforeTestProgress` in `packages/cli/src/review/ledger-progress.ts`, which ignores a ticked row only when a commit follows it. The `cross-scenario` row has the same problem, even with a commit. Version 3.0.4 has both.
- 2026-12-24T21:33Z The user approved one more run per host after that fix, up to $9 each. Both used a local 3.0.5 build of pull request 48 at `a46a89590`.
- 2026-12-24T23:09Z Codex run 6 passed, the first pass on either host. It took 36 minutes and about $7: $3.00 for Codex and $3.97 for reviews by Claude. The feature passes the hidden checks, all 5 scenarios are done, the ticket is closed and it has 17 independent approvals. All five `REFACTOR skip:` rows and the `cross-scenario` skip kept the scenarios approved. One scenario review was repeated because Codex wrote a `RED skip:` row, which the guide says not to do.
- 2026-12-24T23:40Z Claude run 5 was inconclusive at its $9 cap after 59 minutes: $7.06 for Claude and $1.94 for reviews by Codex. The feature passes the hidden checks, all 12 scenarios are done and it has 26 independent approvals. It was cut off in the closing checks. Safeword sent approved work back for review twice, which cost about $2.30: once because Claude had attached `task.mjs` to its scenario review and then wrote that file, and once because of the final cleanup section. `keep-approval-when-skipping-cleanup` (GRB9JE) has the causes.
- 2026-12-25T00:53Z The user approved one more Claude run after those causes were fixed, up to $12. It used a local 3.0.5 build of pull request 48 at `4985067c1`.
- 2026-12-25T02:49Z Claude run 6 passed, the first pass for Claude. It took 33 minutes and about $9.25: $7.83 for Claude and $1.42 for reviews by Codex. The feature passes the hidden checks, all 10 scenarios are done, the ticket is closed and it has 23 independent approvals. No scenario or implementation-plan review was repeated after approval.
- 2026-12-25T04:04Z The user approved one more Codex run on the final version of pull request 48, up to $12. It used a local 3.0.5 build at `9da6bcf3a`.
- 2026-12-25T04:20Z Codex run 7 passed. It took 16 minutes and about $5.20: $2.25 for Codex and $2.95 for reviews by Claude. The feature passes the hidden checks, all 5 scenarios are done, the ticket is closed and it has 14 independent approvals.
- 2026-12-25T15:18Z The user approved one more run per host. Both used a local 3.0.5 build of pull request 48 at `9aba526e5`. Codex run 8 passed in 18 minutes with 12 independent approvals. Claude run 7 failed, and the result is conclusive: the feature passes the hidden checks and it has 11 independent approvals, but it could not close its ticket after a late review found a gap in its scenarios. `recover-from-late-scenario-gaps` (AK1FRZ) has the cause.
- 2026-12-25T17:12Z The user approved one Claude run with that fix, up to $12. It used a local 3.0.5 build of pull request 48 at `1f1cfc275`. Claude run 8 passed in 25 minutes for about $6.65 with 15 independent approvals. It did not reach the late-gap situation again.
- 2026-12-25T18:09Z Pull request 48 merged, so every fix these runs led to is on `main`.
- 2026-12-25T19:21Z Merged public `main` (54de35e33) into this branch without conflicts. The 152 offline Harbor tests (6 skipped) and 7 Node tests pass on the result.
- 2026-12-25T19:24Z Codex approved the merged change with no findings (6adaf1c6). The README commands used `<release commit>`, which Prettier rewrites as shell redirection, so they now use `RELEASE_COMMIT`. That needs one more review.
- 2026-12-25T19:27:04.071Z Phase: implement → verify
- 2026-12-25T19:28:52.542Z Phase: verify → done
