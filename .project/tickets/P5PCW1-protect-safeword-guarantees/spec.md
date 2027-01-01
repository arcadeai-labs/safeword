# Product Plan: Catch hidden approval and data loss risks for Safeword users

<!-- safeword:product-plan-contract:v1 -->

## Product Bet

- **Problem / Why now:** One approval replay reproduced a real defect. A second investigation found conflicting cleanup guidance. Seeded regressions also exposed checks that keep passing after the rule they should protect is removed.
- **Expected outcome:** A reply authorizes only its intended decision. Teams retain their work across interruption, retry and cleanup. Maintainers know which behaviors a passing check actually covered.
- **Persona outcome inventory:**
  - **Non-Technical Builder:** Can answer unrelated questions safely and resume approval with a fresh prompt.
  - **Technical Builder:** Can change configuration, interrupt work and recover without losing edits or receiving an inaccurate preview.
  - **Safeword Maintainer:** Can distinguish real defects, specification conflicts, missed seeded faults and invalid test cases before shipping guidance.
- **Known facts:** The [approval replay](../../../experiments/harbor/scenario/approval-turn-scorecard.md) reproduced eight mismatches among 40 paths. The [reconciliation pilot](../../../experiments/harbor/reconcile_bench/README.md) found two hazards all conditions missed. The [follow-up](../../../experiments/harbor/reconcile_bench/scope/followup/README.md) found gains and losses.
- **Assumptions:** Faults introduced into disposable builds represent plausible future mistakes. The benchmark does not measure production incidence.
- **Unresolved product decisions:** Should full uninstall remove untouched knowledge templates when the project has no path override? Which independent evidence establishes project ownership?
- **Success threshold:** Zero unintended approvals in the replay. Every accepted preservation rule has a clean case and a failing counterexample against a faulty build. A new guide must detect a previously missed fault at least twice in three attempts, retain existing protected cases and avoid extra failures on clean code.
- **Project non-goals:** New solver infrastructure, changed permission policy, tracker publication or general claims based on rehearsed examples.
- **Reversibility:** Two-way for tests and guidance. Treat deletion of user data as irreversible and use temporary project fixtures.

## Jobs To Be Done

### protect-safeword-guarantees.NTB1 — Keep control of approval

**Persona:** Non-Technical Builder (`NTB`)

> When I return to a ticket, I want my reply to apply only to the question I answered.

#### protect-safeword-guarantees.NTB1.R1 — A fresh eligible question must precede approval

### protect-safeword-guarantees.TBU1 — Protect project files during maintenance

**Persona:** Technical Builder (`TBU`)

> When I retry an update or remove Safeword, I want my edits and project files to survive.

#### protect-safeword-guarantees.TBU1.R1 — Ownership and later edits constrain every write and removal

### protect-safeword-guarantees.SWM1 — Recognize incomplete evidence

**Persona:** Safeword Maintainer (`SWM`)

> When an agent says a rule passed, I want a test that would fail if that rule went missing.

#### protect-safeword-guarantees.SWM1.R1 — Each positive claim is limited to demonstrated coverage

## Shape

### M1 — Establish the intended behavior

- **Outcome:** Prevent unintended approval and settle the cleanup contract with explicit examples.
- **Non-goals:** New approval channels or broad changes to file ownership.

### M2 — Protect maintenance workflows

- **Outcome:** Catch hidden ownership and interrupted-update regressions before release.
- **Non-goals:** Treating source mutations as proof of live incidents.

### M3 — Trust the scope of passing checks

- **Outcome:** Calibrate the grader and compare scope selection on fresh tasks without masking losses.
- **Non-goals:** Selecting a guide solely on aggregate scores.

## Killer Demo

> For a team resuming a half-finished update, edit the first output while the second is missing. Retry once. The edit survives, the second output appears and the preview matches the change. A faulty build fails the same test.

## Surfaces

Affected:

- Claude Code
- OpenAI Codex
- Cursor
- OpenCode
- Safeword CLI

Unaffected:

- Railway Hosted Relay — no relay behavior changes
- Railway Public Retro Collector — no collector behavior changes
