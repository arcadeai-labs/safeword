---
id: F8F7N9
slug: stop-red-review-dedup-test-flake
type: patch
phase: implement
status: in_progress
created: 2026-12-23T06:55:42.702Z
last_modified: 2026-12-23T06:55:42.702Z
scope:
  - "The fake review worker in the test 'deduplicates identical executable-RED review requests' records its own process ID, as the real worker does"
out_of_scope:
  - "`packages/cli/src/review/job.ts`: the real worker already records its process ID before it does anything else"
  - "The shared `COMPLETE_WORKER` fixture and every other test in `packages/cli/tests/review/job.test.ts`"
  - "Time limits"
done_when:
  - "With the launching process paused right after it spawns the worker, the test fails before the change and passes after it"
  - "The test passes at least 20 times in a row at normal timing, and the rest of `job.test.ts` passes"
  - "Typecheck and lint are clean on the changed file"
---

# Stop the executable-RED retry test from failing at random in CI

**Goal:** The test 'deduplicates identical executable-RED review requests' passes however slowly the launching process is scheduled

**Why:** It failed CI on public main (e61c333f5) and on arcadeai-labs/safeword#31, so any run can go red without a defect

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-23T07:06:00Z GREEN on Node 24.18.1. With the launcher paused after the spawn: 10/10 pass at 400 ms and 5/5 at 40 ms, and the saved process ID is the worker's every time. Normal timing: 25/25. Whole `job.test.ts`: 109/109. Typecheck, ESLint, Prettier and the diff-scoped audit are clean. Codex (cross-agent) approved the changed test with no findings (review c1581ab7-01dd-4ccb-9bce-26e733caf89a). The full suite was not run locally; the pull request's CI covers it.
- 2026-12-23T07:03:00Z Decided: change only this test's worker, not the shared `COMPLETE_WORKER`, so no other test's behavior moves.
- 2026-12-23T07:02:00Z RED: the unmodified test fails 5/5 with the launcher paused 400 ms after the spawn, at the same line and with the same assertion as CI (`expected blocked, received approved`). The saved process ID was the launcher's in all five. The pause came from a preload script outside the repository.
- 2026-12-23T06:57:00Z Cause read from the code. The launcher saves its own process ID in the review record, spawns the worker, then replaces it with the worker's. The real worker also saves its own ID first, under the record lock (`reviewJobWorkerInput` in `packages/cli/src/review/job.ts`). The fake worker does not, so if the launcher is slow after the spawn, the approved record keeps the launcher's ID. `executableRedGate` then sees a process that is not this review's worker, treats the worker as exited, and approves while it is still running. Both public failures (`main` at e61c333f5 on Node 22, and the first attempt on arcadeai-labs/safeword#31 on Node 24) stop at that first gate check, before the second request is made.
- 2026-12-23T06:55:42.702Z Started: Created ticket F8F7N9
- 2026-12-23T07:07:06.571Z Phase: intake → implement
