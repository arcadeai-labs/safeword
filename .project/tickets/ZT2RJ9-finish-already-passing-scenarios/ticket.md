---
id: ZT2RJ9
slug: finish-already-passing-scenarios
type: task
phase: done
status: done
created: 2026-12-24T04:53:01.281Z
last_modified: 2026-12-24T04:53:01.281Z
scope:
  - "The TDD guide says what to do when a scenario already passes: temporarily break the code it relies on so its Given still passes and its Then fails, get that failing run reviewed, restore the code and rerun"
  - "`safeword review run executable-red` takes an optional `--temporary-break <what>`. The reviewer sees it in the trusted run record, and it is saved with the approval"
  - "The reviewer instructions accept a declared break only when the scenario's own When or Then fails because of it, and name the break as the correction when the reviewed command passed"
  - "The refusal shown when GREEN is blocked names this way forward"
  - "The TDD guide advises getting every failure the next code change could satisfy reviewed first, when the scenario already reaches its When or Then"
out_of_scope:
  - "What the GREEN check accepts: it still needs a reviewed run that failed, for every scenario outside `@manual` and `@live`"
  - "Safeword making or undoing the break itself"
  - "Ledger notes and `skip:` rows counting as changes to the approved scenarios, which blocks code edits until they are reviewed again"
  - "The CKWE2D-only `VERIFIED` path"
done_when:
  - "A test drives the real CLI and hook through an already-passing scenario: GREEN is refused after a passing run, the refusal names the way forward, and GREEN is allowed after the declared break is reviewed and the code is restored"
  - "The same test shows a scenario with no reviewed failing run is still refused, also when a break is declared but the command passes"
  - "A real reviewer approves a declared break that fails at Then, and rejects one that stops the scenario in its Given"
  - "Claude, Codex, Cursor and OpenCode copies agree, generated surfaces are current, and the full unit suite, acceptance scenarios, lint and type check pass"
---

# Let assistants finish a scenario that already passes

**Goal:** An assistant can finish a scenario that already passes on its first run, by showing its test catches a real mistake.

**Why:** A real Codex build got stuck on 2026-12-24: the feature worked and the user approved closing, but three scenarios had passed on their first run and Safeword gave no supported way to complete them.

## Root Cause

The instructions and the check contradict each other. `TDD.md` says "If the bound scenario already passes, do not invent a failure or claim missing behavior" and stops there. The GREEN check (`executableRedGate` in `packages/cli/src/review/job.ts`) accepts only a reviewed run that exited non-zero with the expected failure. An assistant that follows the guide honestly can never tick GREEN.

Confirmed from the stuck build (`release-codex-4`):

- Codex marked three scenarios `RED skip: scenario passed with the foundation implementation`. The hook refused GREEN and asked for an `executable-red` review.
- Codex ran those reviews. The reviewer refused all three because the command passed, and told Codex to "record this scenario as already passing", which the check does not accept.
- The refusal, the guide and the reviewer never mentioned a way to get a failing run.

Ruled out:

- Working in a better order is enough. `release-codex-3` had every failure reviewed before coding, and three of those reviews were refused because the scenarios stopped in their `Given`. "Decline a repeated request when the item is still sold out" can never fail by itself: its `Given` needs the same sold-out code its `Then` checks.
- The approval goes stale when the code changes. It covers the declared proof files, scenario and plans, not the implementation, so it survives restoring the code.

## Decision

Keep the check as strict as it is and give the assistant a supported way to pass it: a deliberate, declared, temporary break.

- Accepting a passing run was rejected. Nobody would have seen the test catch anything.
- Reviewing every failure before coding was kept as advice only, for the reason above.
- Having Safeword apply the break in a separate copy would be stronger evidence. It was rejected for now because it needs a per-project environment and far more code.
- Declaring the break in the ledger was rejected. During `implement`, any ledger text beyond a commit in a checkbox makes the approved scenarios count as changed, and the hook then blocks every production edit, including the break. `release-codex-4` hit that block right after it wrote its `RED skip:` rows. A review option avoids it and is saved with the approval.

A break left behind by mistake is caught when the ticket closes, because the test that was just reviewed fails on it.

Evidence: James Shore says an unexpected pass needs investigating as much as an unexpected failure (https://www.jamesshore.com/v2/books/aoad2/test-driven_development). Mark Seemann changes the production code to a wrong result to see the assertion fail (https://blog.ploeh.dk/2019/10/21/a-red-green-refactor-checklist/). Anthropic advises that errors shown to agents name a specific next step (https://www.anthropic.com/engineering/writing-tools-for-agents).

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-24T04:53:01.281Z Started: Created ticket ZT2RJ9
- 2026-12-24T04:55:17.669Z Phase: intake → implement
- 2026-12-24T04:56:38Z Found: before the change, `already-passing-scenario.test.ts` failed because the GREEN refusal named no way forward. Its two "still refused" checks passed.
- 2026-12-24T05:07:16Z Found: a real Claude reviewer refused a passing run and told the author to declare a temporary break. It also asked for the broken file to be declared, which would make the approval stale on restore. The reviewer instructions now rule that out.
- 2026-12-24T05:08:03Z Found: real Claude and Codex reviewers both approved a declared break in a scratch project. The GREEN check accepted the Claude approval after the code was restored. Codex also refused the passing run and named the break as the fix.
- 2026-12-24T05:17:26Z Found: with every planning gate on, a scratch journey took an already-passing scenario to GREEN. It also showed that a `REFACTOR skip:` row blocks every later code edit until the scenarios are reviewed again, which is out of scope here.
- 2026-12-24T05:46:04Z Complete: full suite, acceptance scenarios, lint, types and live reviewer cases pass; details and two environment-caused failures are in `verify.md`.
- 2026-12-24T17:26Z Found: a real Codex build (`release-codex-5`) used the temporary break for three scenarios. Claude approved each one, and all four scenarios were finished. It reached its $9 cap before the ticket closed.
- 2026-12-24T17:30Z Found: the `REFACTOR skip:` problem left out of scope here cost more than expected. In both real builds it forced the scenarios and both plans to be reviewed again, about $2.70 for Codex and at least $1.50 for Claude.
- 2026-12-24T23:09Z Found: a real Codex build (`release-codex-6`) passed the release check, ticket closed. One scenario already passed, and Claude approved a temporary break for it. Codex also wrote a `RED skip:` row there, which the guide says not to do, so the scenarios were reviewed once more.
- 2026-12-25T02:49Z Found: a real Claude build (`release-claude-6`) passed the release check, ticket closed. It used a temporary break for 7 of its 10 scenarios, and Codex approved each one.
- 2026-12-25T04:20Z Found: a real Codex build (`release-codex-7`) passed too. It used a temporary break for two of its five scenarios, and Claude approved both.
- 2026-12-25T17:21Z The user chose "Close and merge" for arcadeai-labs/safeword#48. The implement exit is a skip that cites Codex's approval (review `02a95315-08ba-404e-835b-6aa31278c9d8`), because `origin` in this checkout is the private archive and shares no history with the public repository.
- 2026-12-25T17:22:34.649Z Phase: implement → verify
- 2026-12-25T17:23:20.113Z Phase: verify → done
