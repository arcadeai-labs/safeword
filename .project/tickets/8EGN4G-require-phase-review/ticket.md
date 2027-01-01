---
id: 8EGN4G
slug: require-phase-review
type: task
phase: verify
status: in_progress
created: 2026-12-31T16:50:17.923Z
last_modified: 2027-01-01T17:49:40Z
---

# Keep required reviews in place for builders

**Goal:** A recorded reason alone cannot advance a phase that requires review.

**Why:** A skip currently bypasses review and scenario acceptance.

## Scope

Reject reason-only waivers at required phase exits. Keep the configured review policy,
the coordinator's existing review routes and the separate scenario acceptance check.
Historical entries remain readable.

## Out of Scope

No current host provides an independently verifiable user waiver. Do not add a
grant format, change project opt-outs, or change optional asset and design checks.

## Done When

Both a requested skip and an edited log leave the exit blocked with a way to recover.
A current review still works. Scenario acceptance remains necessary on enforcing hosts.

## Tests

Exercise the command, receipt check, log reader and real edit and write hooks. Include
reopened tickets, a skip after a review, opt-outs and the optional checks.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2026-12-31T16:50:17.923Z Started: Created ticket 8EGN4G
- 2026-12-31 Reproduced the shortcut in eight checks. Reject phase skips on write and read. Keep recorded asset skips and ordinary review receipts.
- 2026-12-31 Claude identified a missing recovery command when the newest entry was a skip. Reproduced it and restored the full scenario instructions.
- 2027-01-01 The edit hook checked only the phase being left. Reproduced jumps over required reviews through `phase_skips`, including on feature creation and conversion. Stop at the first required review and preserve skips for unguarded phases.
- 2027-01-01 Claude caught a blocked recovery path for a task converted to a feature. Reproduced it and allowed a restart at intake. The new feature still needs intake review before advancing.
