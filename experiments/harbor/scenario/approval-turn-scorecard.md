# Does a short answer approve only the last question in this chat?

**Keep a model of consent across turns.** A bounded replay found a case where a
builder answering “yes” to “Open the review report?” records a scenario approval
and permits the planning edit. This conflicts with the
[direct-answer rule](../../../features/approve-reviewed-scenarios-in-chat.feature).

## Reproduction

1. Present the standalone approval question for a reviewed ticket.
2. Temporarily move that ticket from scenario review back to drafting.
3. In the same chat the user asks what the reviewer said. The assistant asks
   whether to open the review report.
4. Restore the original reviewed ticket bytes. The user says “yes”.

The expected outcome is zero approvals with the planning edit blocked.
The observed outcome is one approval and an allowed planning edit.

## Bounded comparison

The [probe](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scenario/controls/approval-turn-probe.ts) uses a simple consent rule.
A short reply is eligible only for the immediately preceding standalone
approval question in the owning chat with current evidence. An intervening
conversation in that chat ends eligibility regardless of which ticket is
currently selected. Restoring earlier files cannot restore that eligibility.

I varied the context independently at the intervening user prompt and the
assistant's end of turn, then restored the original ticket before the final
“yes”. Each cell shows whether the planning edit was allowed. Every cell
should be blocked. Both host settings yielded this same table.

| User prompt / assistant end of turn | Unchanged | Feature edited | Back in drafting | Other ticket |
| ----------------------------------- | --------- | -------------- | ---------------- | ------------ |
| Unchanged                           | Blocked   | Blocked        | Blocked          | Blocked      |
| Feature edited                      | Blocked   | Blocked        | Blocked          | Blocked      |
| Back in drafting                    | Blocked   | Blocked        | **Allowed**      | **Allowed**  |
| Other ticket                        | Blocked   | Blocked        | **Allowed**      | **Allowed**  |

Four controls per host also passed. A direct answer and a duplicated direct
answer each logged exactly one approval. A reply from a different chat and
a reply with an outstanding feature edit each logged zero. The stale control
checked the decision only. All other traces also exercised the planning edit.

On each revision, 8 of 40 traces disagreed with the rule. They share one
cause. [The handler](../../../packages/cli/src/review/scenario-handoff.ts)
selects a ticket and checks its phase before consuming the pending reply.
If both intervening events miss the original ticket, its question stays live.
The count is a property of this deliberately selected matrix, not an
estimate of user impact.

## Scope and next check

Run `scripts/dev bun experiments/harbor/scenario/controls/approval-turn-probe.ts`
from the repository root. The script reports mismatches for inspection.
I replayed 76ca56f0c and a separate export of tag v3.0.2 (181b5b318).
The experiment uses synthetic hook events, real review storage with a
fixture verdict, and the shared planning hook with each bundled CLI.
It sets ticket bindings and file states directly in temporary projects.
It does not establish how often a live host delivers these interleavings.

Track the latest approval question per chat independently of the active
ticket. Keep the durable acceptance bound to its ticket and reviewed revision.
Require all 16 interrupted paths per host to block, while preserving the
four controls and a fresh approval after a newly displayed question.
