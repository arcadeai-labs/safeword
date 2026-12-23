---
id: TSH5QK
slug: name-searched-stamp-log
type: task
phase: done
status: done
created: 2026-12-23T01:20:19.707Z
last_modified: 2026-12-23T03:49:54.686Z
scope:
  - "When only one CLI route can answer, the receipt lookup gives it up to 8 seconds of the existing 12-second budget, instead of giving up after 5 seconds and reporting a stamp it found as missing. With more than one route, each keeps its 5-second limit"
  - "The Codex adapter stops checking a patch at its first refusal, so stuck lookups on several tickets no longer add up"
  - "When the phase gate refuses a `phase:` change for want of a review stamp, its remedy names the absolute path of the stamp log it read: the edited ticket's checkout's `<namespace-root>/skill-invocations.log`"
  - "A regression test that launches the hook for one enrolled checkout and edits a ticket in a second one: the second checkout's stamp allows the change, and a stamp only in the launch checkout is refused with the second checkout's log named"
out_of_scope:
  - "Which Safeword CLI answers for a review receipt, what it must confirm, or the 12-second total budget"
  - "Reporting why a recorded stamp no longer counts (arcadeai-labs/safeword issue 8, on its own branch)"
  - "Other gates' messages"
  - "A time limit for a whole Codex patch. Lookups that are slow but succeed can still add up past the 30 seconds Codex allows the hook. The fix for that is to have Codex refuse the edit when the hook times out, whatever the cause"
done_when:
  - "A stamp whose only CLI route needs more than 5 seconds to confirm it, within its 8-second limit, allows the phase change"
  - "When the lookup for the newest stamp hangs, an older stamp that counts can still be confirmed and allows the phase change"
  - "A Codex patch whose first ticket is refused is answered without looking up the other tickets' reviews"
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
- 2026-12-23T06:55:00Z Changed after closing, on review findings on the pull request. Letting the last route use the whole budget had two costs. A lookup that hung on the newest stamp left no time to confirm an older one (new test, refused at 12.7 s). It also made the hook slower: through the Codex adapter, two tickets with a CLI that never answers took 24.4 s, against 10.5 s on `main`. Codex lets an edit through when a hook passes its 30-second limit, and the adapter checks every ticket in a patch before it answers, so three tickets would have passed that limit. The last route is now capped at 8 s.
- 2026-12-23T07:08:00Z Codex reviewed that cap (5e794cd6, changes requested): with two routes that both hang, 5 s and then 7 s still used the whole budget, where `main` stops at 10 s and has 2 s left for an older stamp. New test for two routes, refused at 12.0 s. The 8 s limit now applies only when there is one route; with more, the limits are the same as on `main`.
- 2026-12-23T07:12:00Z Codex reviewed that version (8823489c, changes requested): four tickets in one Codex patch, each with one stuck lookup, would take about 32 s and pass Codex's limit, where `main` takes about 20 s. The adapter checked every ticket even after one was refused, though the first refusal refuses the whole patch. It now stops there, so stuck lookups on several tickets cost no more than the first ticket's. New test, failed before the change.
- 2026-12-23T07:15:00Z Codex approved that version (fc3785f7). A second Codex review, which added the gate file with the message change, requested changes (8d605a7a): four tickets in one patch, three lookups of about 7.7 s that succeed and a fourth review that was not approved, would pass 30 s before the refusal. Not changed here. It needs four phase changes in one patch, every lookup just under the limit, and only the last one unapproved. A patch-wide limit in this adapter would also cut off OpenCode, which shares it and allows 40 minutes for completion checks. The scope claimed more than this, so it is corrected, and the case is now listed as out of scope.
- 2026-12-23T07:36:00Z Codex approved the whole change against the corrected scope (0f5dc973, no findings). The fix is `ef91467`. The full local run is clean on it: 12434 CLI tests, 601 acceptance scenarios, build, typecheck and lint. Public CI runs on the push; `verify.md` lists it as pending.
