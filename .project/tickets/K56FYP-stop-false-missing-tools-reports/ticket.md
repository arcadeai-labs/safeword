---
id: K56FYP
slug: stop-false-missing-tools-reports
type: task
phase: done
status: done
created: 2027-01-02T17:09:00.643Z
last_modified: 2027-01-02T17:09:00.643Z
---

# Stop telling agents to reinstall packages when a test simply failed

**Goal:** A failing test whose output says Not Found is reported as a failing test

**Why:** Agents are sent to reinstall dependencies instead of fixing the test

**Out of Scope:** The names Safeword saves for blocks, the timeout message, and detecting a missing program when a custom command hides exit code 127.

**Done When:** A failing test is reported as a failing test whatever it prints, including the exact line a shell prints for a missing program. A test command that exits 127 is still reported as missing tools.

**Tests:** `packages/cli/tests/hooks/test-runner.test.ts`

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2027-01-02T17:09:00.643Z Started: Created ticket K56FYP
- Cause: the check searched all test output for `: not found` or `command not found`, ignoring case.
- Exit codes for a missing program: npm, npm workspaces, bun and plain pnpm return 127. `pnpm -r` and `pnpm --filter` return 1, and make returns 2.
- Two attempts kept a narrower text match for `pnpm -r` and make. Independent review rejected both: a failing test can quote a shell's error, or print exactly the same line.
- Decision: use exit code 127 alone. Safeword also runs each workspace package's tests directly, so a missing program in a `pnpm -r` project still gives 127.
- Accepted limit: when a root script hides 127 and no package is run directly, such as `make test`, the report says the tests failed. The shell's "command not found" line is still in the output shown.
- Yarn isn't installed on this machine, so it wasn't tried.
- 2027-01-02T17:26:00.049Z Phase: intake → done
