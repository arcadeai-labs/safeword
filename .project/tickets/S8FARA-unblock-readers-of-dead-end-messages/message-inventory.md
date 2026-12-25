# The 39 approved messages, checked against the merged code

The user approved these on 2026-12-23, from a review of 325 messages. On 2026-12-25 a script compared the approved text of each one with the TypeScript source on the merged branch. It split each text at its filled-in values and skipped pieces shorter than 12 characters. Any difference was read by hand.

- **33 are in the code.** 23 match the approved text, and 10 differ for the reason given.
- **6 are left out** (4, 5, 15, 16, 17 and 31). They belong to the OpenCode integration that pull request 44 replaced.
- **None of the 33 old messages remains.** Where part of an old one still appears, it is wording the new message keeps or it belongs to a different message.

| # | File | New message begins | Difference from the approved text |
| --- | --- | --- | --- |
| 1 | `templates/hooks/pre-tool-quality.ts` | Run safeword review run … on …, then record it with… | None |
| 2 | `templates/hooks/stop-quality.ts` | Architecture review check: the current impl-plan.md has no… | Says "gate", because a test looks for that word. The text moved to `architecture-review-gate.ts` with pull request 44 |
| 3 | `src/tracker-sync/index.ts` | The tracker map is …, so sync stopped to avoid duplicate… | None |
| 6 | `templates/hooks/pre-tool-quality.ts` | Run safeword review status <review-id> with the scenario… | None |
| 7 | `src/commands/plan-approval.ts` | The Implementation Plan has no current recorded independent… | Same text. The recording command comes from the shared constant `RECORD_PLAN_REVIEW` |
| 8 | `src/commands/plan-approval.ts` | If impl-plan.md has no current recorded review, run… | Same text. The recording command comes from the shared constant `RECORD_PLAN_REVIEW` |
| 9 | `src/tracker-connect/handoff.ts` | Safeword cannot connect Linear yet, so there is nothing to… | None |
| 10 | `src/tracker-connect/verify.ts` | Safeword cannot connect Linear yet. Link an existing issue… | None |
| 11 | `src/execution-plan/delivery-checklist.ts` | execution-plan.md changed while proof was being recorded.… | None |
| 12 | `src/commands/retro.ts` | retro relay: could not rearm …; run safeword… | None |
| 13 | `src/commands/delivery-checklist.ts` | This proof asks for a review receipt other than… | Kept for review kinds that cannot be recorded, now naming quality-review as allowed. A missing quality review gets the command that runs one |
| 14 | `src/codex-plugin/finalization.ts` | Codex recovery stopped: … no longer matches the version the… | None |
| 18 | `src/claude-plugin/cleanup.ts` | Claude cleanup record … is malformed, so recovery cannot… | None |
| 19 | `src/claude-plugin/cleanup.ts` | Claude recovery stopped: … was edited after cleanup was… | Says "recovery conflict", because the next instruction (number 20) uses those words |
| 20 | `src/claude-plugin/cleanup.ts` | fix the problem reported above, then run safeword claude… | None |
| 21 | `src/claude-plugin/runtime/dispatch.ts` | Safeword blocked your prompt because one of its hooks… | None |
| 22 | `src/claude-plugin/status.ts` | run safeword claude status --json and check data.legacy:… | None |
| 23 | `src/cli-protocol/codex-handlers.ts` | Your Codex profile guidance does not exactly match an old… | None |
| 24 | `src/cli-protocol/codex-handlers.ts` | Cleanup stopped: the backup file … already exists. Move or… | None |
| 25 | `src/cli-protocol/codex-handlers.ts` | The guidance file changed during cleanup, so Safeword… | None |
| 26 | `src/cli-protocol/public-handlers.ts` | Supply a ticket id and a phase: product-plan,… | None |
| 27 | `src/cli-protocol/review-handlers.ts` | Cannot tell which agent is running this. Run safeword… | Also lists Antigravity, which `main` added |
| 28 | `src/cli-protocol/review-handlers.ts` | Provide a review id, --tier fresh-context\|self-review, and… | None |
| 29 | `src/commands/codex-hook.ts` | Your reply doesn't match a current scenario approval… | None |
| 30 | `src/execution-plan/delivery-checklist.ts` | Another Delivery Checklist update is in progress. Retry… | Same text. The lock file path is filled in |
| 32 | `src/review/planning-context-error.ts` | Safeword could not use the required planning … at …: it is… | None |
| 33 | `src/tracker-sync/index.ts` | No tracker configured; run safeword tracker connect… | Suggests github only, because Linear cannot be connected yet |
| 34 | `templates/hooks/lib/inspiration.ts` | Complete one evidence record and keep every required field… | None |
| 35 | `templates/hooks/lib/inspiration.ts` | The Product Inspiration table is not in the required… | Same text. The two lines come from the constants the validator uses |
| 36 | `templates/hooks/lib/inspiration.ts` | The ### Product Unsuccessful Search table is not in the… | Quotes both exact lines, from the constants the validator uses |
| 37 | `templates/hooks/lib/inspiration.ts` | No usable entry in ## Decisions > ### Recorded Decisions.… | None |
| 38 | `templates/hooks/run-review.ts` | No Safeword CLI that can run reviews was found. Install or… | None |
| 39 | `templates/hooks/scenario-handoff.ts` | That approval does not match a current scenario request in… | None |
