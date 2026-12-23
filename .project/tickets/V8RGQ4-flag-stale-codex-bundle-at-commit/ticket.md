---
id: V8RGQ4
slug: flag-stale-codex-bundle-at-commit
type: task
phase: done
status: done
created: 2026-12-23T01:19:17.927Z
last_modified: 2026-12-23T01:19:17.927Z
scope:
  - "`.husky/pre-commit` runs the Codex plugin comparison when staged paths include `packages/cli/src/` and the full five-surface check is not already running"
  - "`check-generated-surfaces.ts --codex-only` checks only the Codex plugin, reusing the gate's working directory and failure format"
  - "That source-only branch also refuses while `packages/cli/codex-plugin/` has unstaged or untracked changes: the comparison reads the working tree, so a regenerated but unstaged bundle would pass while the commit keeps the old one"
  - "The gate's closing fix line names the pinned-toolchain form, `scripts/dev bun packages/cli/scripts/check-generated-surfaces.ts --fix`"
  - "A regression test runs the real `.husky/pre-commit` in a scratch repository with stubbed tools"
out_of_scope:
  - "Other bundle inputs: `bun.lock` dependency changes and edits under `packages/cli/scripts/`"
  - "Making `generate-codex-plugin.ts` produce the same bundle when run from the repository root (it reports stale unless run from `packages/cli`)"
  - "The per-surface fix lines and what the full five-surface check covers"
  - "Partially staged CLI source: like every other surface, the comparison judges the working-tree source, so unstaged source edits count"
  - "CI's lint job"
done_when:
  - "A commit staging a `packages/cli/src/` change with a stale Codex bundle is refused at pre-commit, and the message names the regenerate command"
  - "The same commit with the regenerated bundle staged passes the check"
  - "The same commit with the bundle regenerated but left unstaged is refused, and the message says to stage `packages/cli/codex-plugin/`"
  - "A commit that stages nothing under `packages/cli/src/` runs no new check; a source-only commit adds the Codex comparison (about 0.25s), not the full check (about 5s)"
  - "Targeted tests fail before the change and pass after it; lint, typecheck and generated surfaces pass"
---

# Flag a stale Codex plugin bundle at commit when CLI source changes

**Goal:** A commit that changes packages/cli/src/ with a stale Codex runtime bundle is refused at pre-commit, with the command that fixes it

**Why:** The pre-commit generated-surface check skips CLI source, so a stale Codex bundle only fails in CI's lint job, costing another commit, push and CI run (arcadeai-labs/safeword issue 14)

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-23T03:35:00Z Verify review: approved (66de1f31-1f23-43d9-8e5a-d2cd3c2ca9ed, separate Claude process, degraded independence). An earlier approval (ecc2a6a6) was replaced after `verify.md` was corrected to say plainly that the full local run was not clean. Its open point was the missing result of the generated-surface check on the finished tree: the full check timed at 03:13 on 3130c3a exited 0 with "All 5 generated surfaces current".
- 2026-12-23T03:13:00Z Implement-exit review on 3130c3a: approved (review 6690cb43-2214-4413-8ef1-b607a7b2bc50), by a separate Claude process because Codex exited without a review, so its independence is degraded. Codex had approved the same three files before the commit (1774ffaf). Three warnings, no code change: (1) no automated test reads the real refusal wording; the run of the real hook at 01:52 covers it, and it is a fixed string. (2) The `--codex-only` test accepts a stale or a current checkout on purpose, so it does not fail while someone is mid-edit. (3) The 0.25s figure timed the comparison alone; timed end to end, `--codex-only` takes 0.15–0.19s and the full check 4.0s.
- 2026-12-23T03:02:00Z Full verification: 12398 tests pass and 36 fail, in two files this change does not touch. 34 are in `project-pr-ready.test.ts`: `project pr-ready` refuses to run while `GIT_CEILING_DIRECTORIES` is set, and the desktop app sets it in this session. 2 are in `review/job.test.ts` and passed on re-run. With the variable unset, both files and the new test pass together (161/161). Acceptance lane 601/601, builds and typecheck pass.
- 2026-12-23T01:53:00Z Quality review: Codex (gpt-6.1-sol, cross-agent) approved the hook, the script and the test with no findings (review 1774ffaf-718f-4962-9e35-f8ee1e560b34).
- 2026-12-23T01:52:00Z Ran the real hook with its real tools on a one-string `src/` edit, without committing. Stale bundle: refused, naming `scripts/dev bun packages/cli/scripts/check-generated-surfaces.ts --fix`. Bundle regenerated but unstaged: refused, naming `git add packages/cli/codex-plugin`. Bundle staged: passes with all five surfaces checked. Nothing under `src/` staged: passes with no generated-surface check.
- 2026-12-23T01:50:00Z GREEN: 6/6 new tests and the neighbouring gate suite pass (19/19 with `tests/scripts/lifecycle-fixtures.test.ts`), on `main` at e61c333.
- 2026-12-23T01:49:00Z RED: 4 of 6 new tests fail on the unchanged hook for the expected reasons (a source-only commit never reaches the gate; a modified or untracked unstaged bundle is accepted; `--codex-only` runs all five surfaces). The other two guard behavior that already works: a staged bundle gets the full check, and a commit outside CLI source gets none (refs: `packages/cli/tests/scripts/pre-commit-codex-bundle.test.ts`)
- 2026-12-23T01:22:00Z Intake re-review: Codex (gpt-6.1-sol, cross-agent) approved with no findings (review 30054bb3-34b4-4668-a97a-79a594c38f4a); stamped.
- 2026-12-23T01:21:00Z Intake review requested changes: the gate compares the working tree, so staging a source change, regenerating the bundle and not staging it would pass while the commit keeps the stale bundle. Added that state to scope, done-when and the regression coverage; the source-only branch refuses while `packages/cli/codex-plugin/` has unstaged or untracked changes. Partial source staging stays out of scope (it needs an index-based check, which no surface has today).
- 2026-12-23T01:20:00Z Decided: source-only commits run only the Codex comparison. Measured on a one-string change to `src/cli-protocol/program.ts`: the full five-surface check takes 4.8–5.3s, the Codex comparison 0.2–0.25s, and both catch the stale `runtime/cli.js`. The Codex bundle is the only committed output a source-only change can stale on a feature branch: the Claude snapshot changes only on a version bump (`packages/cli/package.json` already triggers the full check), the Cursor wrappers come from the import-free `src/cursor-wrappers.ts` (already a trigger), and the gate's lifecycle check hashes templates only. The Codex comparison must run from `packages/cli`: from the repository root it reports stale on a clean tree, which `check-generated-surfaces.ts` already handles.
- 2026-12-23T01:19:17.927Z Started: Created ticket V8RGQ4
- 2026-12-23T01:23:00.968Z Phase: intake → implement
- 2026-12-23T03:13:57.134Z Phase: implement → verify
- 2026-12-23T03:35:55.350Z Phase: verify → done
