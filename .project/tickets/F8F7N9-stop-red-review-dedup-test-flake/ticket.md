---
id: F8F7N9
slug: stop-red-review-dedup-test-flake
type: patch
phase: done
status: done
created: 2026-12-23T06:55:42.702Z
last_modified: 2026-12-23T06:55:42.702Z
scope:
  - "The shared fake review worker in `packages/cli/tests/review/job.test.ts` (`COMPLETE_WORKER`) waits for the launcher to save its process ID before it publishes a result, for as long as the launcher is alive"
  - "The per-test edit from the first version of this fix is removed, so the fix no longer depends on matching a line of the fake worker's text"
  - "The five tests that expect an approval right after a review starts wait for the worker to exit first, as two tests in the file already do"
out_of_scope:
  - "`packages/cli/src/review/job.ts`: the real worker already claims the record under its lock, so it has neither problem"
  - "Time limits"
done_when:
  - "With the launcher paused right after it spawns the worker, or paused just before it saves the worker's process ID, the affected tests fail before the change and all of `job.test.ts` passes after it"
  - "A launcher pause longer than any retry limit does not bring the failure back, and a launcher that dies ends the fake worker"
  - "All of `job.test.ts` passes when the launcher is slow and the worker takes 600 ms to exit"
  - "'deduplicates identical executable-RED review requests' passes at least 20 times in a row at normal timing"
  - "Typecheck and lint are clean on the changed file"
---

# Stop the executable-RED retry test from failing at random in CI

**Goal:** The test 'deduplicates identical executable-RED review requests' passes however slowly the launching process is scheduled

**Why:** It failed CI on public main (e61c333f5) and on arcadeai-labs/safeword#31, so any run can go red without a defect

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-23T16:41:00Z Implementation-exit review of the final files: Codex (cross-agent) approved with no findings (f762d9de-5313-41b0-b086-112f4cf142c8). Evidence is in `verify.md`. The parent session relayed the owner's approval to close this ticket, mark the pull request Ready and merge it when green.
- 2026-12-23T16:40:00Z GREEN for the final version, Node 24.18.1. The original test with the launcher paused 25 s: the retry limit fails as the review predicted, the final version passes (a 12 s pause did not reach the limit). Whole `job.test.ts`, 109/109 each: normal timing, overwrite forced on every review, and a slow launcher with a worker that takes 600 ms to exit. The original test alone: 25/25 at normal timing. A fake worker whose launcher dies before registering it exits about 3 ms later and publishes nothing, so it cannot hang a run. ESLint, Prettier and typecheck are clean.
- 2026-12-23T16:33:00Z Codex requested changes (review aad980af-9451-4d71-90d9-1824550da896): the wait gave up after 2,000 tries and published anyway, which brings the first failure back. Valid. The fake worker now waits for as long as the launcher is alive and exits without publishing if it dies. No further hardening after this unless a check or review finds a real failure.
- 2026-12-23T16:31:00Z GREEN for the third version, Node 24.18.1. Whole `job.test.ts`: 109/109 at normal timing, 109/109 with the overwrite forced on every review, and 109/109 with a slow launcher (400 ms) and a worker that takes 600 ms to exit. The five exposed tests: 5/5 with a normal launcher and the same slow exit. ESLint, Prettier, typecheck and the diff-scoped audit are clean. Codex (cross-agent) approved the final test file with no findings (review 5973a577-6740-42e5-960d-f2b05f8b0574). CI was dropped from done-when because the merge queue already requires it.
- 2026-12-23T16:20:00Z Found that the wait exposed five tests. They expect an approval right after a review starts, but the gate answers "blocked" while the worker is still exiting. With a normal launcher and a worker that takes 600 ms to exit, they already failed. With a slow launcher they used to pass by accident, because the leftover launcher ID hid the live worker; with the wait they fail there too (5 of 109). Fix: those five checks wait for the exit, using the `vi.waitFor` pattern already in the file.
- 2026-12-23T16:17:00Z GREEN for the second version on Node 24.18.1, whole `job.test.ts` (109 tests) each time: overwrite forced on every review 1/1, launcher paused 400 ms 1/1, paused 60 ms 3/3, normal timing 3/3. 'deduplicates identical executable-RED review requests' alone at normal timing: 25/25. Typecheck, ESLint and Prettier are clean. Codex (cross-agent) approved the final test file with no findings (review bda64e18-4eab-4f93-8287-065e1c7173dd).
- 2026-12-23T15:58:00Z Decided: the fake worker waits until the launcher has saved its process ID (at most about 10 seconds), and the per-test edit goes. Rejected: saving the worker's own ID in the shared fixture. It does not stop the overwrite (58 failures either way). Also rejected: only asserting that the per-test edit applied, which leaves the overwrite in place.
- 2026-12-23T15:56:00Z Found a second random failure with the same trigger. The fake worker publishes without the record lock, so a launcher that saves the worker's ID late can overwrite a finished result; the review then reads as "worker exited". Seen once by chance in 'refuses a stamp citing an approval a later objection overturned' with a 60 ms pause, and once in 75 runs of a pause-length sweep. Forced on every review, it fails 58 of 109 tests, including the one this ticket started from, with or without the first fix.
- 2026-12-23T15:33:00Z Reopened the approach after a second review: the first fix used `.replace()` on a line of the fake worker, which silently does nothing if that line is reworded. Confirmed from the code.
- 2026-12-23T07:06:00Z GREEN on Node 24.18.1. With the launcher paused after the spawn: 10/10 pass at 400 ms and 5/5 at 40 ms, and the saved process ID is the worker's every time. Normal timing: 25/25. Whole `job.test.ts`: 109/109. Typecheck, ESLint, Prettier and the diff-scoped audit are clean. Codex (cross-agent) approved the changed test with no findings (review c1581ab7-01dd-4ccb-9bce-26e733caf89a). The full suite was not run locally; the pull request's CI covers it.
- 2026-12-23T07:03:00Z Decided: change only this test's worker, not the shared `COMPLETE_WORKER`, so no other test's behavior moves.
- 2026-12-23T07:02:00Z RED: the unmodified test fails 5/5 with the launcher paused 400 ms after the spawn, at the same line and with the same assertion as CI (`expected blocked, received approved`). The saved process ID was the launcher's in all five. The pause came from a preload script outside the repository.
- 2026-12-23T06:57:00Z Cause read from the code. The launcher saves its own process ID in the review record, spawns the worker, then replaces it with the worker's. The real worker also saves its own ID first, under the record lock (`reviewJobWorkerInput` in `packages/cli/src/review/job.ts`). The fake worker does not, so if the launcher is slow after the spawn, the approved record keeps the launcher's ID. `executableRedGate` then sees a process that is not this review's worker, treats the worker as exited, and approves while it is still running. Both public failures (`main` at e61c333f5 on Node 22, and the first attempt on arcadeai-labs/safeword#31 on Node 24) stop at that first gate check, before the second request is made.
- 2026-12-23T06:55:42.702Z Started: Created ticket F8F7N9
- 2026-12-23T07:07:06.571Z Phase: intake → implement
- 2026-12-23T16:41:18.175Z Phase: implement → verify
- 2026-12-23T16:42:26.327Z Phase: verify → done
