---
id: 3X4B3A
slug: require-evidence-on-retry
type: task
phase: done
status: done
created: 2027-01-01T05:59:07.429Z
last_modified: 2027-01-02T17:17:05.181Z
scope:
  - Enforce the existing session skill requirements on every Stop handled by stop-quality.ts.
out_of_scope:
  - Batching, state recovery, changing other hosts' requirements or adding ticket-specific skill attribution.
done_when:
  - Missing required skill records block the first attempt and every retry, even behind a passing ticket.
  - Supplying the missing records lets the ticket finish if all other checks pass.
  - A blocked retry identifies the ticket and only the missing actions, with troubleshooting available on request.
  - Optional reminders and ordinary tasks keep their existing behavior.
---

# Keep verification requirements in force when agents retry

**Goal:** Keep a closed feature pending until the required session evidence exists, including on automatic retries.

**Why:** A second Stop can currently clear a feature after the first Stop reports missing verification or audit records.

## Tests

- Close a feature through the edit hook, alone and after a passing task. Check the Stop decision and saved pending IDs before and after recording the required skills.
- Exercise missing audit, another session's records and a missing whole-ticket quality review on retries.
- Keep the unfinished-scenario check effective with valid skill records. Verify ordinary tasks and generated hook delivery.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2027-01-01T05:59:07.429Z Started: Created ticket 3X4B3A
- 2027-01-01T06:00:27.000Z Claude Opus approved intake in review `d53b4d51-a624-4d4d-9575-36f47933a790`. Keep the existing behavior when there is no session identity. Include a multi-scenario task that requires quality review and a task with no skill requirement.
- 2027-01-01T06:17:25.000Z Before the fix, five of 38 tests failed because a retry did not block. Reproduced missing audit, foreign session, missing whole-ticket review and a feature closed alone or behind a passing task.
- 2027-01-01T06:17:25.000Z Removed only the skill check's retry exemption. All 73 tests in seven suites passed. The unfinished-scenario fixture now records required skills with the installed helper. Parity and all five generated surfaces passed. Only the template digest and hook catalogue entry changed in generated data.
- 2027-01-01T06:17:25.000Z Exercised the candidate Claude plugin offline. In both queue positions it rejected incomplete and foreign records, then cleared the ticket when the session had both records. Confirmed the no-session path still completes. Claude Opus approved all nine changed implementation files in review `ba4ad49c-ba5b-4fe4-9b70-9c921fbb573f`.
- 2027-01-01 Full verification on `7e2b9661` passed with 12,501 tests, 479 scenarios and 45 proof checks after an unrelated reviewer fixture timed out on the first run. Lint and diff audit passed. Claude Opus approved the [verification record](verify.md) in review `4a6d6d5b-9757-45a3-9c3e-68f523181eac`.
- 2027-01-02 Reopened for retry guidance. The hook repeats generic troubleshooting and leaves the user to identify which ticket needs work. Check a single feature and a feature behind a completed task.
- 2027-01-02T16:00:27.721Z Five cases reproduced the unidentified ticket. Bound test sessions to avoid an earlier ticket winning a timestamp tie. The hook now names the folder and the outstanding commands. Independent review 905b1e6e-475c-480d-b3ed-ef154e58aac2 approved. Identity failures retain their helper diagnostic and /explain. Keep that detail off routine retries.
- 2027-01-02T16:00:55.706Z The retry guidance checks in verify.md ran on local changes over c961f17b. All 88 focused checks and verify:local passed. Formatting and two strengthened success checks passed their targeted reruns. Independent verification review ceec4dc1-b178-477c-ad5f-ba238e2284be approved. User authorized local closure after verification.
- 2027-01-02T17:17:05.181Z Synced main at 94a7e0fa. Only the template digest conflicted. Regeneration preserved the installation expectations. The eight retry suites passed all 88 cases. The first run with three additional main suites had one failure in the test reuse added by #166. An isolated rerun failed with the default macOS temporary path. The same folder via /var and /private/var produced different command keys. Using the physical temporary path passed all three additional suites with 161 passes and seven skips. The retry fix does not change the test runner or command resolver.
