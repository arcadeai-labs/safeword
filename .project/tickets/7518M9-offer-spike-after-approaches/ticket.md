---
id: 7518M9
slug: offer-spike-after-approaches
type: task
phase: done
status: done
created: 2026-12-27T21:32:16.391Z
last_modified: 2026-12-29T03:34:42.143Z
external_issue: https://github.com/arcadeai-labs/safeword/issues/66
scope:
  - Implementation planning names the riskiest assumption behind the leading approach, after approaches are compared and the codebase is surveyed, and offers `/spike` there when only running code can settle it.
  - The scenario check no longer offers a spike. It goes straight on to implementation planning.
  - The Implementation Plan records one line saying whether a spike was offered, run, declined or not needed.
  - The spike skill tells the agent to keep ticket files out of the spike worktree, because editing them there turns on the planning freeze and blocks the experiment.
  - Planning may not skip a needed spike because a quick check left out the condition that could break the design, or because the build will test it later.
out_of_scope:
  - A hook that forces the spike decision or checks the recorded line.
  - Changing the planning freeze.
  - Running spikes automatically. The user still chooses.
  - Merging the Implementation Plan and Execution Plan.
done_when: A feature that finishes its scenario check moves into planning with no spike offer; planning offers one only after comparing approaches and waits for the user's choice; the spike scenarios pass here and the changed ones fail on main.
---

# Offer a spike once approaches are compared, when the riskiest assumption is known

**Goal:** Move the optional spike offer from the end of the scenario check into implementation planning, after candidate approaches are compared.

**Why:** Today the agent has to judge build risk before it has a design, so it almost never offers a spike.

## Tests

- [x] The scenario check, intake and scenario writing never offer a spike.
- [x] Planning offers a spike after comparing approaches and surveying the code, and before writing the rest of the plan.
- [x] A disproved approach sends planning back to the compared candidates.
- [x] With no qualifying risk, planning continues without an offer and records why.
- [x] A partial check, or a plan to test during the build, is not accepted as a reason to skip a spike.
- [x] On Claude, Codex and Cursor, a spike worktree accepts experimental code during planning, and freezes once its ticket files are edited there.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2026-12-27T21:32:16.391Z Started: Created ticket 7518M9
- 2026-12-27T21:35:00.000Z Brought over commit `05653e7be2`, written on 2026-12-25 against an older main. The one hand-written conflict was in the scenario check guide, where main had since removed the section after the spike step. The other conflicts were generated files, rebuilt from the merged guides.
- 2026-12-27T21:35:00.000Z Ran the new scenarios against main's guides: 5 of 31 fail for the missing behavior. All 31 pass with this change.
- 2026-12-27T22:50:41.000Z Codex review asked for a stronger freeze test. It now checks that the spike edit is allowed, and ties the ticket to a checkout through a real ticket edit instead of written state. The second review found nothing to fix.
- 2026-12-28T16:45:00.000Z Ran four agent trials that started from approved scenarios. All four reached the moved step. On the project that needed a spike, both agents wrote "not needed": Claude had only timed one writer at a time, and Codex left the load test for the build and chose a design that fails it. Alex asked for the rule to be tightened, so when a spike qualifies is now in scope.
- 2026-12-28T17:10:00.000Z Repeated the four trials with the tightened rule, and with the scanner project now saying the work happens on the depot PC. Both agents offered a spike on the project that needed one, and neither did on the other. All four plans recorded the `Spike:` line with a sound reason. One run each, so this shows the direction, not a rate.
- 2026-12-29T03:25:00.000Z Verified and closed. All 31 GitHub checks that ran are green on `66134b4304`. Alex asked for the pull request to be marked ready. [verify.md](./verify.md) has the evidence and its limits.
- 2026-12-29T03:25:42.450Z Phase: intake → done
