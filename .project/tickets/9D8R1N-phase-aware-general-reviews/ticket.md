---
id: 9D8R1N
slug: phase-aware-general-reviews
type: task
phase: done
status: done
created: 2026-12-23T00:20:28.781Z
last_modified: 2026-12-23T00:20:28.781Z
scope:
  - "The general quality-review prompt says how the phase recorded in a supplied ticket.md bounds what evidence can be demanded"
  - "At implement, evidence that the verify phase collects is not demanded"
  - "At verify, an openly recorded pending item is an error only if it could have been checked before the pull request becomes Ready"
  - "The planning guide advises against done_when items that can only pass after Ready"
out_of_scope:
  - "New command options or packet fields; the ticket already carries its phase"
  - "Specialist review prompts: scenarios, plans, executable RED, retrospective and delivery compatibility"
  - "Which reviews a phase exit requires"
done_when:
  - "Tests show the rule is in the general review prompt and absent from the specialist prompts"
  - "Replays of a pending verify record and an implement review, run on the old and new prompts, are recorded with their verdicts"
  - "Replays with a planted code defect and a planted false claim are still rejected under the new prompt"
---

# Give people consistent verdicts on items that are honestly still open

**Goal:** General reviews judge the work of the phase recorded in the ticket, and treat an openly pending item the same way each time.

**Why:** One review approved a verification record and the next rejected the same text; implement reviews demanded evidence that verify collects (arcadeai-labs/safeword#10).

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-23T00:20:28.781Z Started: Created ticket 9D8R1N
- 2026-12-23T00:35:00.000Z Replays through Codex, old prompt then new. Two rebuilt implement packets that were really rejected (08e6b364, bda1479b): 4 of 10 rejected, then 0 of 10. An implement review of the Ready-check fix: 0 of 3 rejected, then 1 of 3, for a missing test rather than missing evidence. Pending verify record in two wordings (after 74cc911d): 0 of 8 rejected on both, so the original flip did not recur and no improvement is shown there. Planted code defect and planted false claim: rejected 3 of 3 each on both.
- 2026-12-23T00:35:00.000Z Accepted effect: an implement review may now approve while a full-suite failure is recorded. The verify phase and the done gate still require a passing suite.
- 2026-12-23T00:20:52.963Z Phase: intake → implement
- 2026-12-23T01:06:38.259Z Phase: implement → verify
- 2026-12-25T19:31:00.000Z Merged into public `main` (54de35e33) with tickets DWGSKA, P885N1 and S8FARA, to land through pull request 46. Only generated files conflicted, and the test no longer names the two retrospective review types that `main` removed. The replays were not repeated, because the rule's text is unchanged.
- 2026-12-25T20:27:27.175Z Phase: verify → done
