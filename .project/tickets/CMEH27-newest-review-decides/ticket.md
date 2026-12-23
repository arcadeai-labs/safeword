---
id: CMEH27
slug: newest-review-decides
type: task
phase: done
status: done
created: 2026-12-22T09:02:48.833Z
last_modified: 2026-12-22T16:57:36.232Z
scope:
  - "`review status <id>` reports an approved quality-review, scenario-gate, plan-implementation or plan-execution review as `superseded` while another review of the same kind with overlapping targets is still in flight, or finished with changes requested at or after this approval started"
  - "The superseded result names the newer review and what to do (wait for it, or address its findings and re-review)"
  - "Every reader that trusts `review status` inherits the rule: the stamp writer, the phase-edit gate, plan admission, intake advance, and scenario sign-off"
  - "Scenario sign-off picks the newest scenario review that did not fail or get cancelled"
out_of_scope:
  - "The `review record` command that writes stamps (follows this ticket)"
  - "Which checkout's review records count across linked worktrees"
  - "Reviews waiting on a host continuation; they count once they return a verdict"
  - "Executable-RED, delivery-compatibility and retrospective reviews, which do not gate phase exits"
  - "Scenario acceptance on Cursor and OpenCode"
done_when:
  - "An approval stops counting after a later objection on the same unchanged files, at the plan-implementation exit and at the stamp writer"
  - "Re-review after an objection clears it; failed and cancelled reviews never block; a running review holds the exit until it finishes or is cancelled"
  - "Objections on unrelated files do not block; an objection that finished at or after the approval started wins, including a tie"
  - "A user-approved skip stamp still exits"
  - "Targeted tests fail before the change and pass after it; the full suite, lint and generated surfaces pass"
---

# Stop older approvals from outvoting newer review objections at phase exits

**Goal:** A phase exits only when the newest finished review of that phase's current work approves; an older approval no longer counts once a newer review of the same work objects or is still running.

**Why:** On main, an agent can stamp an approval after a newer review of the same unchanged files asked for changes, and the plan-implementation phase still advances (reproduced on the real phase-edit gate). Scenario sign-off already lets only the newest review count; the phase-edit gate and plan admission do not.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-22T22:55:00Z Public CI on 9e1477830 (the change rebased onto main 6879b6717): both full test jobs, Merge ready and every other check pass. Verify review fad4e5b8 (Codex, cross-agent) approved the public verify.md and was stamped (an earlier approval, 7d426319, went stale when this log changed).
- 2026-12-22T22:40:00Z Ported to this repository in arcadeai-labs/safeword#2, after the public baseline repair (arcadeai-labs/safeword#1). Commit references in the entries below point to development history from before the repository was exported, which this repository does not include; the change itself is the single commit on that pull request.
- 2026-12-22T16:30:00Z Implement-exit review (Codex, cross-agent, e1a92170) requested changes. Scenario sign-off hashed every attempt into its acceptance evidence, so a newer review that was cancelled or left waiting on a host continuation unbound an acceptance the builder had already recorded. That violates "failed and cancelled reviews never block". This predates the branch. Fix: hash only the attempts that can decide (`scenario-handoff.ts` `reviewEvidence`). New test "reads an accepted sign-off as …": cancelled and continuation-pending attempts keep the acceptance; a newer objection still unbinds it. RED on the first two rows before the fix. A mutation that drops completed reviews from the hash is caught by the objection row.
- 2026-12-22T16:02:00Z End-user walkthrough with real Codex reviews of this ticket.md, run against this branch's CLI. Review e3b4e1a5 approved. Review 51625374, on the same unchanged file, requested changes. `safeword review status e3b4e1a5` then reported that the approval no longer counts and named 51625374. The stamp writer, run through a candidate plugin built from this branch, refused to stamp e3b4e1a5 and named the newer review. A fresh review, c450553e, started after the objection, approved, and was stamped. CI on 4aebf2e8c: 16 checks pass, including the full test suites on Node 22 and Node 24.
- 2026-12-22T15:40:00Z Scope discovery + formal methods: no defect. Gates re-read each stamp's receipt at advance (`verifiedStamps`), a crashed review never holds an approval, and the implement-exit coverage check closes partial-target burial. A bounded model of status + sign-off (3 reviews × times 0–5, widened to 4×3 and 3×6; 1.6M histories each) found no burial, no unrecoverable state, and no reader disagreement beyond one poll when the newest scenario review is stuck. That transient predates this change. Four injected faults were each detected. No code change (refs: scratchpad model `precedence-model.ts`, not committed)
- 2026-12-22T10:05:00Z Audit: dependency-cruiser clean (65 modules), no config drift; one documentation gap (CLI reference did not describe `superseded`) fixed (refs: 4b8eeefba). Refactor: no change warranted; the repeated review-record scan across five existing callers is deferred to its own refactor.
- 2026-12-22T09:55:00Z Mutation check: seven rule mutations (running reviews ignored, tie to approval, any kind decides, every kind gated, overlap ignored, accepted path unchecked, pending continuation decides) and the plan-implementation kind removal each fail exactly their intended test (refs: 7cfc37865, 5e89a6227)
- 2026-12-22T09:45:00Z Quality review pass 2: Codex (gpt-6.1-sol, cross-agent) approved with no findings (review 4111eca5-07de-4ebf-8f74-8fc4e2248233)
- 2026-12-22T09:40:00Z Fixed: pass 1 errors — accepted scenario approvals now go through the supersession check, and sign-off only counts attempts that are running or returned a verdict (`canDecideReview`) (refs: 7cfc37865)
- 2026-12-22T09:30:00Z Quality review pass 1: Codex requested changes (review 8b2ea972-0fd3-44a6-8231-dab0a8459a81) — accepted-preimage path skipped supersession; sign-off treated continuation-pending attempts as newest
- 2026-12-22T09:28:00Z Full suite: 12399 passed; 2 failed in tests/hooks/lint-go-context.test.ts (`go test .` rejected by local Go 1.27.1 toolchain; untouched by this change) (refs: df9316c02)
- 2026-12-22T09:24:00Z GREEN: `review status` reports an approved phase-exit review as `superseded` (with `superseded_by`) while a same-kind review sharing a target runs, or after one finished with changes requested at or after the approval started; receipt gate names the newer review; sign-off ignores failed/cancelled attempts. 10/10 new tests pass; job, sign-off and receipt suites 244/244 (refs: packages/cli/src/review/job.ts `supersedingReview`)
- 2026-12-22T09:20:00Z RED: 9 of 10 new tests fail for the expected reason (older approval still `approved`, plan admission `admitted`, sign-off `withheld` on a cancelled newer review); the failed/cancelled guard passes today by design (refs: tests/review/job.test.ts "CMEH27", tests/review/scenario-handoff.test.ts)
- 2026-12-22T09:12:00Z Decided: objections block regardless of their own currency, so editing an unrelated file in an objection's target set cannot revive an older approval; the remedy is the normal re-review. Same-target concurrency cannot arise because `review run` joins a running review of identical bytes, so the overlap race only occurs with partially shared targets.
- 2026-12-22T09:08:24Z Intake review: Codex (gpt-6.1-sol, cross-agent) approved scope with no findings (review af2ab36e-cd52-4e5b-8224-16f473c0d2a8); stamped by hand.
- 2026-12-22T09:02:48.833Z Started: Created ticket CMEH27
- 2026-12-22T09:08:27.529Z Phase: intake → implement
- 2026-12-22T16:45:35.231Z Phase: implement → verify
- 2026-12-22T22:52:47.127Z Phase: verify → done
