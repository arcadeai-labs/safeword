---
id: GQ96DF
slug: check-reasoning-experiments
type: task
phase: done
status: done
created: 2027-01-02T02:31:01.016Z
last_modified: 2027-01-02T02:31:01.016Z
---

# Let maintainers check what the reasoning experiments showed

**Goal:** Publish the experiment records behind the optional reasoning skills, with their limits stated

**Why:** Claims about the skills could not be checked without the recorded runs

**Out of Scope:** New model trials, changing default prompts, annotating old experiment code to the strict type standard, and deciding the open research questions in P5PCW1 and 81QE43.

**Done When:** The records and their archives are in `experiments/harbor/`. The README says which archived replays still match and which do not. Harbor's complete check passes in CI. The root type check reports no errors from the archived experiments and still reports every error that `main` has.

**Tests:** Harbor's `check.sh` runs the experiment tests and controls. The type check is compared with `main` in `verify.md`.

## Decision

This ticket was written after the work, to separate publishing the records from the open research. It is a task, so it has no
formal acceptance scenarios.

`mypy.ini` leaves out the archived experiment folders. Most of their 2,155 errors are missing annotations, and rewriting the
scripts would change the code that produced the recorded results. Their tests still run.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2027-01-02T02:31:01.016Z Started: Created ticket GQ96DF
- 2027-01-02T03:13:44.051Z Phase: intake → done
