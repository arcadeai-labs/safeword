---
id: 16NXRK
slug: run-grok-build-in-harbor
type: task
phase: done
status: done
created: 2026-12-28T16:11:12.144Z
last_modified: 2027-01-01T09:20:23.737Z
---

# Run Grok Build in Harbor evaluations

**Goal:** Run Grok Build across Harbor intake, scenario, and delivery evaluations in Docker with account login and shared spend metering

**Why:** Claude, Codex, and Antigravity already run in Harbor; Grok Build has no Harbor runner, Docker setup, account login, or spend meter

## Scope

- Package and install Safeword's Grok Build profile plugins inside Harbor Docker fixtures.
- Provision a signed-in Grok account and delete it when a trial ends.
- Pin the unified Linux CLI, resolve `grok-4.6`, and meter author spend.
- Support `grok` and `grok-build` on intake, delivery, and scenario, with Claude reviewing.

## Out of Scope

- Refactoring `compare.sh`.
- Grok Build IDE trials.
- Paid live account trials in CI.

## Done When

- `grok` and `grok-build` normalize to the Harbor host, and prepare pins the unified Linux CLI plus Safeword's Grok profile plugins.
- `python -m intake.grok_auth login` writes a mode `0600` account file, and trials wipe the container login on setup failure and exit.
- Spend metering prices grok-4.6 uncached input, cache reads, and output, including the long-context tier.
- Intake, delivery, and scenario runners accept Grok, with Claude as the assigned cross-agent reviewer. Delivery also counts a Codex approval, because EAKS54 gives Grok authors the Claude-then-Codex review chain that Antigravity uses.

## Tests

- `experiments/harbor/test_model_spend.py`, `test-trial-spend.cjs`, `test_intake_cutoff.py`, `intake/test_runner.py`, `intake/test_agent_cleanup.py`, `delivery/test_delivery.py`, `scenario/test_approval_order.py`, `scenario/test_approval_delivery.py`, `scenario/test_score.py`, `scenario/test_review_policy.py`, `scenario/test_verifier.py`

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-28T16:11:12.144Z Started: Created ticket 16NXRK
- 2026-12-28T16:45:00.000Z Offline Harbor suites passed with Grok host, account login, spend, and grader coverage. Grok Build review stamps identify as `cursor`; intake and scenario graders accept that author. Non-planning quality-review for a Cursor author still exhausts in Safeword, so a live delivery trial cannot yet earn implementation reviews the way Antigravity does.
- 2026-12-28T17:05:00.000Z Docker image built with unified grok 2.0.25. Packaged `grok-plugin/runtime/cli.js install --agents=grok-build --offline` enabled `safeword` and `safeword-cursor`. The first install failed until `grok-plugin/package.json` was added beside `runtime/cli.js`.
- 2026-12-28T20:51:35Z Harbor now stamps Grok trials as `SAFEWORD_AGENT_RUNTIME=grok`. Offline Harbor suites passed: 74 unittest cases plus 9 spend tests, including Grok long-context pricing. Paid live trials were not run. Ticket stays in intake.
- 2026-12-28T22:07:03Z Shared Cursor-plugin hooks now keep a Grok Harbor session stamped as Grok through stop, edit, closeout, and review-stamp crash/identity paths. Paid live trials were not run. Ticket stays in intake.
- 2027-01-01T07:47:29Z Closed. Review led to fixes for logins left behind after late or cancelled setup, Grok spend that was undercounted or unpriced, and invalid runs that could pass. Recorded that delivery counts a Claude or Codex approval. Paid live trials were not run. Evidence is in `verify.md`.
- 2027-01-01T07:47:30.413Z Phase: intake → done
