---
name: pr-readiness
description: Prepare a pull request for human review and decide whether it may leave Draft. Use when creating or rewriting a PR description, marking a PR ready, responding to review, or checking whether a change is mergeable. Keeps incomplete evidence Draft. Do NOT use as a substitute for human approval or repository merge policy.
allowed-tools: Bash, Read, Glob, Grep
---

# PR Readiness: Treat the Reviewer as the Customer

Make the pull request cheap to understand, verify, and approve. Ready means the
author believes the current head can enter the merge queue or merge under
the target branch’s rules immediately after approval.

## Observe and preserve

Read the ticket, merge-base diff, commits, current PR body, check rollup, reviews,
and unresolved threads at the current head SHA. Generated summaries may
supplement this evidence, never replace or obscure it.

For Codex, perform authorized Ready promotion through the same installed or
bundled Safeword CLI used for verification, with these arguments:
`project pr-ready [pull] --cwd <delivery-worktree>`. In a native plugin session,
use its bundled runtime rather than assuming a globally installed executable.
The optional pull operand is a positive PR number; omit it for the current branch.
The command selects its actual worktree, requires that checkout's verified
ticket and exact-HEAD closure receipt, checks that the open PR's head matches,
then promotes the inspected PR from the same checkout. It rechecks local evidence
before promotion; GitHub's Ready API has no atomic expected-head precondition.

Codex 0.160.0 raw shell hooks omit a separate tool `workdir`
([upstream issue](https://github.com/openai/codex/issues/32360)), so their allow
alone does not prove another worktree was checked. Use the checked command for
cross-worktree promotion instead of relying on raw `gh pr ready`. If evidence is
missing or stale, complete verification and ticket closure in the delivery
worktree. Keep tickets, state, and receipts in their own checkout; do not copy
or edit them to repair a context mismatch. This command does not grant authority
to change PR state: explicit user authorization below still applies.

Keep speculative work on a branch. Open a requested PR as Draft only for concrete
CI, AI review, or a narrow human check. Reply before resolving every thread;
leave disagreements for the reviewer to resolve; re-request review after a
material push. Apply or answer every finding.

Changing Draft/Ready state requires explicit authority in the current user
request for that exact change. Otherwise observe and report state only.

After creating a Draft pull request for evidence, return directly to the next
unfinished delivery step instead of reporting the change ready for review.

### Preserve the tested head

When the base advances, keep the PR commit. Never merge the base into the
branch, rebase, push or use Update branch just because the PR is behind.

Check the PR's actual target, including stacked PRs. Set `PR_ID` from
`gh pr view PR_URL --json id --jq .id` and query the same GitHub host.

```sh
gh api graphql -f id="$PR_ID" -f query='
  query($id: ID!) {
    node(id: $id) {
      ... on PullRequest {
        baseRefName headRefOid mergeable mergeStateStatus
        isMergeQueueEnabled isInMergeQueue autoMergeRequest { enabledAt }
      }
    }
  }'
```

- Compare `headRefOid` to `Head:` and `baseRefName` to the target branch
  recorded in gate 7. If either differs or is missing, recheck the diff,
  policy and readiness evidence before proceeding. New commits on the same
  target alone do not invalidate that evidence.
- If already queued or auto-merge is enabled, observe the existing action.
  Do not submit again or change the branch.
- Report a real conflict (`CONFLICTING`), a specific dependency on newer base
  code or a diagnosed integration failure that requires a branch change.
- Without a queue, check active rulesets for the target branch and classic
  branch protection. Only a confirmed strict status-check requirement
  justifies updating a clean branch solely because it is behind.
- If policy or mergeability is unknown, investigate before proceeding.
  A failed lookup, `BLOCKED` or an Update branch button alone proves nothing.

When all gates pass on an already Ready PR, the only action here is to
report `READY`. This includes both a clean PR behind a queue-enabled base
and a clean PR whose base permits direct merging while behind. Never update
the branch, submit to the queue or merge as part of a readiness assessment.

## Seven hard Ready-for-Review gates

Evaluate every gate. Missing, stale, unknown, pending, skipped without an
explained consequence, or contradicted evidence is a **hard blocker**: recommend
Draft and give the recovery action.

1. **Ticket linkage:** the PR links the Linear ticket or the repository's
   authoritative tracker item.
2. **Author comprehension:** inspect the complete diff and understand every change;
   unexplained generated, copied, or agent-authored output blocks readiness.
3. **End-user execution:** exercise the current head through its end-user path.
   Record steps and results; tests alone are insufficient. If no runnable surface
   exists, record `not applicable`, why, and the nearest real delivery boundary.
   Never invent a walkthrough.
4. **Checks:** relevant local checks and CI are terminal and green for the current
   head. If the repository has no CI, record that and use current-head `/verify`
   evidence instead.
5. **AI review:** complete the configured AI review and apply every finding or
   answer it with a reason. Configured policy decides acceptable independence;
   `require unsatisfied` blocks. AI review is evidence, never approval.
6. **Fresh self-review:** read the complete current diff top-to-bottom after the
   final material change. Confirm scope, behavior, clarity, and accidental files.
7. **Merge confidence:** the current head is eligible for the queue or directly
   mergeable after approval, with no known follow-up required to make it safe.

When `/quality-review` or `/finish-review` returns, resume this same readiness run
and evaluate gate 5. Disclose degraded or absent independence. Do not restart the
review loop unless a later material change makes its evidence stale.

## Write for the reviewer

Build the body from the ticket and diff. Keep only applicable sections and write
`None` for a meaningful empty state.

- **Why:** job to be done in plain English.
- **What changed:** concise approach, non-obvious decisions, scope, exclusions,
  and direct dependency when stacked.
- **Verification:** commands, end-user steps, results, and any patch coverage
  below the repository's target, with the reason.
- **Risks and review focus:** blast radius, rollback, open questions, and where
  human judgment is wanted.
- **Readiness evidence:** use this exact durable handoff shape. Use `PASS` only
  for complete gates, `N/A` only for gate 3 with its reason and nearest-boundary
  proof, and `BLOCKED` with the recovery action for all others:

  ```text
  Head: <full current head SHA>
  1. Ticket linkage — PASS: <evidence>
  2. Author comprehension — PASS: <evidence>
  3. End-user execution — <PASS: evidence | N/A: reason + nearest-boundary proof>
  4. Checks — PASS: <evidence>
  5. AI review — PASS: <evidence>
  6. Fresh self-review — PASS: <evidence>
  7. Merge confidence — PASS: target <baseRefName>, <queue or direct merge evidence>
  ```

  Never carry this evidence forward after the head changes. Where the Safeword
  PR review workflow runs, the `safeword/pr-readiness` commit status reports
  this block as current, stale, missing, or blocked for each head; it observes
  the block and never judges the gates behind it.

Never manufacture verification or describe cumulative stack changes as this
slice's work. Prefer a concise reviewer narrative over an implementation manifest.

## Report the decision

Stop at the readiness decision. Queue submission and direct merge belong
to a separately authorized closeout.

Report the current head and each gate as `pass`, gate 3 as justified `n/a`, or
`blocked`, with concrete evidence. Then provide the reviewer-oriented body or
the minimal edits it needs. End with exactly one outcome:

- `READY` when all gates pass (including a valid gate 3 `n/a`) and the PR is
  already Ready, or the user explicitly authorized Ready promotion.
- `GATES PASS — awaiting explicit Ready authorization` when all seven gates pass,
  the pull request is Draft, and the current request did not authorize promotion.
- `DRAFT — <blockers>` when one or more gates are blocked; this recommends state
  and does not authorize demotion.

Do not run `gh pr ready` or `gh pr ready --undo` unless the current user request
explicitly authorizes that exact state change.
