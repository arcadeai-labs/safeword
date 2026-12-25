---
id: AGF2NJ
slug: rerun-scenario-review-after-fallback
type: task
phase: done
status: done
created: 2026-12-23T21:33:29.508Z
last_modified: 2026-12-23T21:40:00.000Z
scope:
  - A scenario review that fell back to the author's own agent returns the command to run it again, as the first planning step already does. This applies on Claude and Codex while the ticket is waiting for scenario approval.
  - Checking the status of that fallback review no longer stops the assistant's turn.
  - The scenario and fallback instructions say to run the review again before asking for approval.
  - Approval opens however the review status check was launched, including through `npx` and the `bun.exe` command Safeword prints itself.
  - The README and configuration docs say which two steps need another agent.
out_of_scope:
  - Counting a review by the author's own agent as enough for scenario approval.
  - Letting people with only one provider past the first planning step.
  - Why Codex returned output Safeword could not use.
done_when:
  - A test shows the fallback result asks for another review, and that approval counts after one.
  - Later phases, Cursor, OpenCode and projects that turned the check off see no change.
  - A real Claude build and a real Codex build pass the release check with this fix.
---

# Tell the assistant how to get scenarios approved after a fallback review

**Goal:** When the other provider's scenario review fails, the assistant is told to run it again, and the user's approval then counts.

**Why:** Claude and Codex users get stuck: the fallback review passes, but their approval is ignored and nothing says how to continue.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-23T21:33:29.508Z Started: Created ticket AGF2NJ
- 2026-12-23T21:32Z The user chose "Fix it first": this fix goes in before 3.0.5, with one more Claude build (up to $6) and one more Codex build (up to $9).
- 2026-12-23T21:35Z Found in a real Claude build. Codex's fourth scenario review returned output Safeword could not use, Claude reviewed its own scenarios, and the approval was never recorded. Version 3.0.4 has the same rule.
- 2026-12-23T21:56:44.970Z Phase: intake → implement
- 2026-12-23T22:05Z Fixed, with new tests that failed first. Codex approved the change (review `81d935b5-63d5-4706-9173-056985a4c745`). One guide sentence and one test type changed after that, so it needs a fresh review before the pull request is ready.
- 2026-12-24T01:09Z Local checks finished. The unit and acceptance failures on this Mac also happen without the fix or come from the checkout's folder; `verify.md` has the evidence. Public CI and both release builds are still to run.
- 2026-12-24T01:44Z Public CI passed on `e8bef5341` (pull request 48).
- 2026-12-24T04:16Z The Claude build failed at scenario approval again, for a second reason. Codex had approved the scenarios, but Claude checked the review through `npx` and then `bun.exe`. Safeword only recognized a short list of launchers, so it never opened the approval question and refused the user's approval 11 times. The earlier Claude build also used `npx`. Version 3.0.4 has the same list.
- 2026-12-24T04:20Z Replaced that list, with a test that failed first. Not in a release build yet.
- 2026-12-24T04:32Z The Codex build got past scenario approval and built a working feature, but could not close its ticket. Three scenarios already passed when first run, and Safeword accepts only a reviewed failing run. The user asked for a separate session to fix that.
- 2026-12-24T04:48Z All local checks pass with both fixes, with no test failures. Next: public CI and a fresh Codex review.
- 2026-12-24T05:20Z Codex approved `ca76d6304` with no findings (review `66954565-0d3b-4e38-ac74-c942b78cc176`), and public CI passed on it.
- 2026-12-24T16:31Z The user chose "Combine and rerun": merge `finish-already-passing-scenarios` (ZT2RJ9) into this pull request, then run one more Claude build (up to $6) and one more Codex build (up to $9).
- 2026-12-24T16:54Z Merged. Only four generated fixture files conflicted. Every local check passes on the combined version; `verify.md` has the numbers.
- 2026-12-24T16:56Z Codex approved the main changed files at `c59339a16` with no findings (review `55f7857e-352f-4123-b7c6-6f96b25b4c83`).
- 2026-12-24T17:16Z Public CI passed on `c59339a16`.
- 2026-12-24T17:30Z Scenario approval worked in both real builds. Neither passed the release check: both reached their spending caps, Claude after 1 of 8 scenarios and Codex while closing its ticket. A separate Safeword bug used up part of both budgets: a `REFACTOR skip:` row makes approved scenarios count as changed.
- 2026-12-24T23:40Z Scenario approval worked again in two more real builds. Codex passed the release check. Claude finished all 12 scenarios but reached its $9 cap while closing its ticket, so the real-build item here stays open.
- 2026-12-25T02:49Z A real Claude build (`release-claude-6`) passed the release check on `4985067c1`. Three of its scenario reviews fell back to Claude's own agent. Each time Safeword told it to run the review again, it did, and the approval then counted. With Codex's pass on 2026-12-24, both hosts have now passed with this fix.
- 2026-12-25T17:21Z The user chose "Close and merge" for arcadeai-labs/safeword#48. The implement exit is a skip that cites Codex's approval (review `02a95315-08ba-404e-835b-6aa31278c9d8`), because `origin` in this checkout is the private archive and shares no history with the public repository.
- 2026-12-25T17:22:33.640Z Phase: implement → verify
- 2026-12-25T17:23:18.776Z Phase: verify → done
