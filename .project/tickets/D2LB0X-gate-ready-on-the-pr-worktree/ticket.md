---
id: D2LB0X
slug: gate-ready-on-the-pr-worktree
type: task
phase: done
scope: The PreToolUse PR-ready guard evaluates the checkout the gh command targets — a leading literal `cd <dir>`, the local worktree that has the PR's head branch checked out, or the current directory when it sits at the PR's head commit — before falling back to the shell cwd.
out_of_scope: Moving the readiness receipt writer (post-tool commit observer) to command targets; non-literal cd targets; searching other worktrees that have no branch checked out; comparing the judged checkout's commit with the pull request's latest commit on GitHub, which a plain `gh pr ready` doesn't do either; matching the repository named by `--repo` or a URL to the local one, which `main` doesn't look at and which would block checkouts whose `origin` isn't the repository they ship to; parsing all of shell. The guard is a reminder for people and agents following the process, who are trusted, not protection from commands written to get around it (`gh api` and `bash -c` already do). It reads literal `cd`s joined by `&&`, `;` or `||`, and knows that one pipeline, background job or `( … )` group has its own shell. Combining or nesting those three, functions, loops and steps that fail are left out.
done_when: From a session whose shell stays in the launch checkout, `gh pr ready` aimed at a worktree is allowed when that worktree's ticket is verified done at HEAD and denied when it is not; a verified worktree at the PR head with no branch checked out is still allowed; a plain `gh pr ready` still gates the shell cwd; regression tests failed before the fix.
status: done
created: 2026-12-22T15:27:25.000Z
last_modified: 2026-12-26T17:20:00.000Z
---

# Let worktree PRs become Ready from a session launched elsewhere

**Goal:** `gh pr ready` is gated on the PR's own worktree, not the session's launch checkout.

**Why:** A worktree delivery was blocked by an unrelated launch-checkout ticket, and the only way past was an internal function call.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-22T15:27:25.000Z Started: Created ticket D2LB0X
- 2026-12-26T03:10:00.000Z Reapplied to public `main` at `0d286e2369`. Its worktree tests fail there without the change.
- 2026-12-26T03:17:00.000Z Found and fixed a regression in the first version: it denied a verified worktree with no branch checked out, as Codex worktrees often are, which `main` allows. Two tests failed on that version, pass on `main`, and pass now.
- 2026-12-26T16:08:00.000Z Codex reviews found three more gaps, each fixed with a test that failed first. A command with two promotions checked only the first checkout. The title in `gh pr create --title change` was taken for a branch name. A `cd` inside a pipeline, background job or `( … )` group was followed, though it doesn't move the shell. The guard now follows the command as if every step succeeds. `(cd … && gh pr ready)` without spaces skipped the check entirely, on `main` too.
- 2026-12-26T16:21:00.000Z Later reviews found a group nested inside a group, then a group fed by a pipe. Stopped there and wrote down which commands the guard reads, rather than growing a shell parser.
- 2026-12-26T16:08:00.000Z Declined one Codex finding: a branch's worktree can hold a different commit from the pull request on GitHub. `main` has the same gap, and `safeword project pr-ready` already checks for it.
- 2026-12-26T17:09:00.000Z Declined two findings from the review of the merged version. A pull request in another repository can match a local branch by name: `main` ignores the repository altogether, so this is no looser, and it is now recorded as out of scope. Git was said to quote unusual worktree paths: tested with a path holding an accent, quotes and a tab, and `git worktree list --porcelain` printed it unquoted.
- 2026-12-26T17:20:00.000Z Codex approved the merged version. The user gave the go-ahead to close this, mark the pull request Ready and merge it.
- 2026-12-26T17:19:48.054Z Phase: implement → verify
- 2026-12-26T17:20:34.541Z Phase: verify → done
