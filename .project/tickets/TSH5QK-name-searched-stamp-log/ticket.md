---
id: TSH5QK
slug: name-searched-stamp-log
type: task
phase: done
status: done
created: 2026-12-23T01:20:19.707Z
last_modified: 2026-12-23T01:20:19.707Z
scope:
  - "The receipt lookup lets its last (often only) CLI route use what is left of the existing 12-second budget, instead of giving up after 5 seconds and reporting a stamp it found as missing"
  - "When the phase gate refuses a `phase:` change for want of a review stamp, its remedy names the absolute path of the stamp log it read: the edited ticket's checkout's `<namespace-root>/skill-invocations.log`"
  - "A regression test that launches the hook for one enrolled checkout and edits a ticket in a second one: the second checkout's stamp allows the change, and a stamp only in the launch checkout is refused with the second checkout's log named"
out_of_scope:
  - "Which Safeword CLI answers for a review receipt, what it must confirm, or the 12-second total budget"
  - "Reporting why a recorded stamp no longer counts (arcadeai-labs/safeword issue 8, on its own branch)"
  - "Other gates' messages"
done_when:
  - "A stamp whose only CLI route needs more than 5 seconds to confirm it, within the budget, allows the phase change"
  - "A refused phase change names the stamp log the gate read"
  - "Launched for checkout A, the gate decides an edit to checkout B's ticket from B's stamps"
  - "The phase-gate tests, typecheck and lint pass, generated surfaces are current, and public CI passes on the pull request"
---

# Say where the phase gate looked for review stamps when it refuses a phase change

**Goal:** A refused phase change names the review-stamp log the gate read, so a missing stamp can be told apart from a stamp written in another checkout.

**Why:** arcadeai-labs/safeword issue 16: a session launched in one checkout stamped a ticket in another, and the refusal gave no way to tell whether the gate had looked in the wrong folder.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-23T01:20:19.707Z Started: Created ticket TSH5QK
- 2026-12-23T01:25:00Z Reproduced with throwaway fixtures: two enrolled git checkouts A and B, a phase stamp written from B's directory with `CLAUDE_PROJECT_DIR=A`, then the pre-tool hook launched for A (cwd and `CLAUDE_PROJECT_DIR` both A) on an Edit of B's `phase:` line. Current source, the `b4dfa7d` dogfood hooks and the installed 3.0.3 plugin hooks all allow it: `resolveProjectDirectory` resolves the edit to B by the edited file, and the gate reads B's log. No copy picked A, so the wrong-folder explanation is ruled out.
- 2026-12-23T01:21:31.196Z Phase: intake → implement
- 2026-12-23T01:40:00Z Root cause: the receipt lookup timed out. The incident's stamp cited a review, and the gate keeps such a stamp only after a Safeword CLI confirms the review. `readReviewReceipt` gives each route 5 seconds, even when it is the only one, and treats a timeout as no witness, so the refusal says the stamp is missing. Timings from the session records, 27 phase edits: every allowed edit returned in under 4.5 s, refusals with no stamp in about 0.06 s, and the only two unexplained refusals, the incident and the one-off in issue 16, in 5.41 s and 5.59 s. The same stamp was accepted 8 minutes later with no restamp. The project hooks' only route is `bun x --bun safeword@1.2.0` (the version pinned in `.safeword/version`), measured at 2.0 to 2.9 s when cached. Scope widened from the message alone to include this fix, after the intake review; the implement review covers both.
- 2026-12-23T03:15:00Z Phase: implement → verify. The last route in the receipt lookup now uses what is left of the 12-second budget, and the refusal names the log it read. Codex approved the code and test (review 28062013). Codex then became unavailable, so the review that also covers the regenerated fixture hashes (c4aab6e3) was done by Claude and is stamped as degraded, not independent.
- 2026-12-23T03:42:00Z Public CI passed on `d1ef97c`: Merge ready, lint, and the full suite in one run each on Node 22 and Node 24. That meets the last done criterion, which `verify.md` lists as pending. Its review (f3383b75) approved it, again by Claude and stamped as degraded.
- 2026-12-23T03:11:55.388Z Phase: implement → verify
- 2026-12-23T03:41:42.348Z Phase: verify → done
