---
id: MYP3XD
slug: leave-full-suite-to-ci
type: task
phase: done
status: done
created: 2027-01-01T22:13:01.968Z
last_modified: 2027-01-02T00:05:00.000Z
---

# Stop local full test runs from blocking other sessions

**Goal:** Agents in this repository run related tests and one quick local check before pushing, and CI runs the full suite

**Why:** One local full run held the shared test lock for over an hour and repeated what CI runs before merge (#35)

**Out of Scope:** CI, merge requirements, the `/verify` skill and command shipped to other projects, and the existing Python type and dependency-check failures in `experiments/`.

**Done When:** `AGENTS.md` says what to run locally and what CI covers. `bun run verify:local` passes on a clean checkout, never starts the full suite, continues after a failure, and reports every failure.

**Tests:** `packages/cli/tests/scripts/verify-local.test.ts` covers which checks run and how failures are reported. A real run is recorded in `verify.md`.

## Decision

Use a script in this repository, not a product setting. A `verify.fullSuite` setting was rejected: where a project's quick and
full commands are the same, it would run the full suite and then say CI would. A `test:verify` script name was rejected
because it hides that it is a subset.

The script leaves out the acceptance tests, because CI runs them and they took over nine minutes here.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2027-01-01T22:13:01.968Z Started: Created ticket MYP3XD
- 2027-01-01T22:27:00.000Z 19 acceptance scenarios failed locally. Cause: the reviewer fixture sat inside a group-writable
  checkout, which reviewer discovery rejects. Moved it to the private folder that the Vitest suites use.
- 2027-01-01T22:40:00.000Z The first `verify:local` ran every `/verify` check and failed on existing `experiments/` problems.
  Reduced it to checks that pass on a clean checkout.
- 2027-01-01T23:10:00.000Z A later `verify:local` failed: two retro-collector tests allow one second for a server to start, and it
  was still starting. All seven tests in the file passed on a rerun. Raised the limit to four seconds.
- 2027-01-02T00:01:01.343Z Phase: intake → done
