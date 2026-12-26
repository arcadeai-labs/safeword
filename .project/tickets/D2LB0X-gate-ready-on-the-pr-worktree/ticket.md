---
id: D2LB0X
slug: gate-ready-on-the-pr-worktree
type: task
phase: implement
scope: The PreToolUse PR-ready guard evaluates the checkout the gh command targets — a leading literal `cd <dir>`, the local worktree that has the PR's head branch checked out, or the current directory when it sits at the PR's head commit — before falling back to the shell cwd.
out_of_scope: Moving the readiness receipt writer (post-tool commit observer) to command targets; non-literal cd targets; searching other worktrees that have no branch checked out.
done_when: From a session whose shell stays in the launch checkout, `gh pr ready` aimed at a worktree is allowed when that worktree's ticket is verified done at HEAD and denied when it is not; a verified worktree at the PR head with no branch checked out is still allowed; a plain `gh pr ready` still gates the shell cwd; regression tests failed before the fix.
status: in_progress
created: 2026-12-22T15:27:25.000Z
last_modified: 2026-12-26T03:17:00.000Z
---

# Let worktree PRs become Ready from a session launched elsewhere

**Goal:** `gh pr ready` is gated on the PR's own worktree, not the session's launch checkout.

**Why:** A worktree delivery was blocked by an unrelated launch-checkout ticket, and the only way past was an internal function call.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-22T15:27:25.000Z Started: Created ticket D2LB0X
- 2026-12-26T03:10:00.000Z Reapplied to public `main` at `0d286e2369`. Its worktree tests fail there without the change.
- 2026-12-26T03:17:00.000Z Found and fixed a regression in the first version: it denied a verified worktree with no branch checked out, as Codex worktrees often are, which `main` allows. Two tests failed on that version, pass on `main`, and pass now.
