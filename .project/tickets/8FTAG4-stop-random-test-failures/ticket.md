---
id: 8FTAG4
slug: stop-random-test-failures
type: task
phase: done
status: done
created: 2026-12-23T06:34:45.183Z
last_modified: 2026-12-23T06:34:45.183Z
scope:
  - "Give the timed reviewer, design-approval and test-lock tests enough room to start on a busy machine, and launch each fake reviewer once before timing begins"
  - "Publish the Go lint test's process-id file atomically, so an empty read cannot become process 0"
  - "Serve the TypeScript detection test's package locally instead of downloading it"
  - "`scripts/dev` puts the pinned Go first and always clears an inherited `GOROOT`"
  - "`scripts/dev` uses the project's `.venv` Python when it exists, otherwise the pinned Python"
  - "README.md and AGENTS.md describe the launcher as covering Bun, Node, Go and Python"
out_of_scope:
  - "Shipped CLI behavior, including the real reviewer time limits"
  - "The session-start dependency install that ignores the pinned Bun (arcadeai-labs/safeword issues 17 and 25)"
  - "Clearing `GOROOT` inside Git hooks, which take only PATH from the launcher; no hook runs Go"
  - "The moderate `postcss-selector-parser` advisory, which is also on main"
done_when:
  - "The launcher tests fail before the Go and Python changes and pass after them"
  - "Every changed test file passes, and the full suite passes locally and in CI"
  - "From outside the repository, `scripts/dev` reports the pinned Bun, Node, Go and Python versions"
---

# Stop random local test failures and use the project's pinned tools

**Goal:** Tests pass reliably on a busy machine, and scripts/dev always runs the repository's pinned Go and Python

**Why:** Tight time limits and a process-id race failed the full suite at random, and scripts/dev could pick the wrong Go or Python

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-23T06:34:45.183Z Started: Created ticket 8FTAG4
- 2026-12-23T06:35:00Z The work came before this ticket: commits e96fe38, 4607b6c, b1ccc8b and 90275eb on `fix-flaky-tests`, in draft pull request arcadeai-labs/safeword#22. The scope above records what those commits already do. The ticket stays in intake because no independent review has finished: the OpenAI workspace spend cap refuses Codex, and the user chose to wait for Codex rather than use OpenCode.
- 2026-12-23T06:35:00Z Evidence at 90275eb: the full CLI suite passed (12,429 passed, 23 skipped), acceptance scenarios 601/601, build and typecheck passed, and CI is green. Two launcher tests failed before the Python change and all five passed after it. The dependency audit reported only the advisory listed out of scope.
- 2026-12-23T06:55:54Z Codex (gpt-6.1-sol, cross-agent) answered again and approved this ticket's scope and the full change at b1262d7 with no findings (review 20b5540d-d2a0-4687-8b0d-60970fff452d); stamped for intake.
- 2026-12-23T06:57:20Z Codex (gpt-6.1-sol, cross-agent) approved the change together with `verify.md`, with no findings (review 4c714ccd-3989-43a9-814a-25f2670e1125); stamped for implement.
- 2026-12-23T06:56:50.991Z Phase: intake → implement
- 2026-12-23T06:57:27.415Z Phase: implement → verify
- 2026-12-23T06:58:00.358Z Phase: verify → done
