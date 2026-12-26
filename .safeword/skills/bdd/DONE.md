---
description: |-
  USE WHEN in BDD done phase (verify.md exists). Close the ticket — verification already happened in verify.
---

# Done: Close Ticket

**Entry:** verify.md exists in ticket folder (written by /verify in the verify phase).

For features, confirm the whole-change review, reconciled plan and passing audit
on the inspected change. For tasks use the applicable task checks alone. Check
the latest scope before acting. A pause or status request leaves the work intact.

If a later review raises a finding, keep the PR in draft and check that finding
first. Tell the user what passed and who acts next. Keep review IDs and commands
in the technical details. Ask only when a decision needs their judgment.

## Close

1. Leave the parent unchanged. Read child tickets for progress. Close a Product Plan epic separately once its children and its own acceptance checks pass.
2. Preserve valid reviews, audit results and contributor proof. Commit the completed report separately only when a review or proof requires it. Refresh stale proof once per affected command using `ticket record-delivery-proof <ticket-id> <item-id> <proof-id>` and recheck `ticket delivery-checklist` when applicable.
3. Set this ticket's `phase: done` and `status: done`. When authorized, commit the ticket, remaining report and refreshed plan progress together. Without commit authority report local checks and leave commit-specific closure outstanding.
4. From the clean delivery worktree run the installed Safeword CLI's `ticket verify-closure <ticket-id> --json`. It runs the checks on that commit. Never write a receipt by hand.
5. Confirm `ticket delivery-status <ticket-id> --json` reports verified local closure at the current HEAD. After any subsequent commit, even a report edit, verify closure again. If code changed, return to the affected review and verification first.

For an existing PR, recheck required remote checks and all seven /pr-readiness
gates on the exact final head. Report final run IDs alongside local results
without editing the commit again. Keep CI unknown if the provider is unavailable.
Opening, pushing, promoting, merging and cleanup each require their own authority.

The stop hook hard-blocks if verify.md is missing or empty — you cannot reach done without completing the verify phase first.

**Avoid bloat.**
