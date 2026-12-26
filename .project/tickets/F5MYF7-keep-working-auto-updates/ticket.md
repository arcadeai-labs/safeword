---
id: F5MYF7
slug: keep-working-auto-updates
type: task
phase: implement
status: in_progress
created: 2026-12-26T00:13:53.626Z
last_modified: 2026-12-26T00:13:53.626Z
scope:
  - "The updater keeps and commits an update when the install command reports that the project was updated, whatever happened to the Claude or Codex plugin."
  - "The updater still undoes an update when the project part failed, or when the command never got as far as the project."
  - "After a kept update, the notice repeats the next step the command gave, such as reloading Claude."
out_of_scope:
  - "The install command, its exit codes and its output"
  - "Lockfile changes that an update leaves uncommitted"
  - "Cursor projects set up by 3.0.3, which keep the updater they already have"
  - "Automatic project updates for the Claude and Codex plugins, which do not run this updater"
done_when:
  - "A test runs the updater against a command that updates the project and exits 2, and the update stays and is committed. It fails without the fix."
  - "The same holds when the command exits 1 only because Claude or Codex is not installed."
  - "Tests show that a failed project update, and a command that never reached the project, are still undone and counted as failures."
  - "By hand, with the real claude and codex commands and throwaway profiles, a 3.0.3 project ends on 3.0.4."
---

# Keep automatic updates that worked

**Goal:** An automatic update stays in place when the project was updated, even if Claude or Codex still needs a reload or is not installed.

**Why:** The updater treats every non-zero exit as a failure, so it undoes good updates and then says the update failed.

## Root Cause

The install command exits 2 when Claude or Codex needs a reload, and 1 when either one is not installed, even though the project itself was updated. `runAutoUpgrade` calls it through `execFileSync`, which throws on any non-zero exit, so it lands in the `catch` block that undoes the update and records a failure.

The exit code alone cannot settle it. Exit 2 can also mean the command stopped before touching the project (offline, or run inside another project). Exit 1 can mean the project failed. With `--json` the command states the project's own result in `data.surfaces`, so the updater reads that.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2026-12-26T00:13:53.626Z Started: Created ticket F5MYF7
- 2026-12-26T00:16Z Reproduced on `main` at 0d286e2369 with the real `claude` and `codex` commands, throwaway profiles and a `bunx` stand-in that runs the local build. With both hosts the command exits 2, and three sessions in a row went back to 3.0.3. With one host or neither it exits 1, still reporting the project as updated, and is undone too.
- 2026-12-26T00:20Z Who runs this updater: projects started on early versions that still have their own Claude hooks (checked 0.58.0 and 0.70.0), and Grok Build. The Claude and Codex plugins do not run it. So most 4.0.0 projects cannot hit this.
- 2026-12-26T00:26Z A scratch copy of the fix ends on 3.0.4 and commits, through the Grok dispatcher with both hosts, only Claude and only Codex, and through an old project's Claude hook. The unfixed control goes back to 3.0.3 in both.
- 2026-12-26T00:29Z Found, not fixed here: the update commit includes `package.json` but not the lockfile, which is left modified. `npm ci` then fails in a clean clone, and the modified file stops the next automatic update. Updates that exit 0 already do this.
- 2026-12-26T00:29Z Found, not fixed here: updating a 3.0.3 project set up for Cursor alone selects Claude and Codex, and removes `.safeword/SAFEWORD.md` while its old Cursor hooks stay.
- 2026-12-26T00:55Z The new test failed as expected: both "keep" cases were undone, and both "undo" cases passed. Committed in 162dfb0e5a.
- 2026-12-26T00:58Z With the fix, 43 updater tests pass. The generated-copy check only refreshed the template checksum in the lifecycle fixtures, and neither release snapshot changed.
- 2026-12-26T01:01Z Repeated the trial with the built Grok plugin. With both hosts (exit 2), only Claude (exit 1) and only Codex (exit 1), the project ends on 3.0.4, committed, with no failure recorded.
- 2026-12-26T01:02Z Codex (gpt-6.1-sol, a different agent) approved the fix, the test and this ticket with no findings (review `bf1dfd74-8d95-403d-863a-f3b66d967bf2`).
- 2026-12-26T01:02:22.227Z Phase: intake → implement
- 2026-12-26T02:30Z Full run: 551 scenarios pass and 9 tests failed. Eight of them pass on rerun with the fix committed. The ninth builds a path too long for macOS and fails the same way on `main`. Details in `verify.md`.
