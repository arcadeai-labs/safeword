---
id: HCQT7E
slug: run-main-tests-alongside-host-contract-tests
type: task
phase: done
status: done
created: 2027-01-02T07:09:29.296Z
last_modified: 2027-01-02T07:09:29.296Z
---

# Cut pull request wait time by starting the main tests sooner

**Goal:** The main test job starts with the host contract tests instead of after them, and both still have to pass before merging

**Why:** The wait added 8 to 10 minutes to every pull request ([issue 139](https://github.com/arcadeai-labs/safeword/issues/139), Part 1)

**Out of Scope:** The number of host contract shards, the Node versions, `merge-ready`, the contents of the `test` job, and Parts 2 and 3 of the issue.

**Done When:** `test` starts without waiting for `host-contract-tests`, and `merge-ready` still requires both.

**Tests:** `packages/cli/tests/ci-merge-queue.test.ts` fails if `test` waits on `host-contract-tests` again. It already checks that `merge-ready` rejects a failed, cancelled, skipped or missing result from either job.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2027-01-02T07:09:29.296Z Started: Created ticket HCQT7E after the work was done, because making the pull request Ready requires one.
- The first version also made the three retro deploy jobs require `host-contract-tests`. Pull request 126 then removed those jobs, so merging main dropped that part.
- An early version of the regression test failed when `test` had no `needs` at all. Fixed before merging main.
- The first CI attempt on `3d17fc0b` failed on 60-second timeouts in one host contract shard. It passed when rerun.
- 2027-01-02T07:10:29.989Z Phase: intake → done
