---
id: 52F1YS
slug: calibrate-intake-and-review-bars
type: task
phase: done
status: done
created: 2026-12-29T03:17:23.292Z
last_modified: 2026-12-30T02:28:00.000Z
scope:
  - "Calibrate the BDD intake asking bar in `packages/cli/templates/skills/bdd/DISCOVERY.md` (and dogfood mirrors) to enforce intake write boundaries, separate unsettled primary user-owned domain outcomes from standard sub-boundary conventions, and add a settled standalone `two-way` fast track"
  - "Align `execution-plan-template.md` and `impl-plan-template.md` with `delivery-checklist.ts` (`not_applicable` contributor items and transient vs. cross-boundary data guidance), define domain-neutral planning review boundaries in `PLAN_IMPLEMENTATION.md` and `PLAN_EXECUTION.md` (and generated rubrics/contracts/mirrors), and auto-include non-empty `<ticket>/test-definitions.md` in `plan-execution` review packets (`packages/cli/src/review/packet.ts`)"
  - "Fix Codex `app-server` reasoning-delta stream overflow above 1 MiB while keeping 1 MiB per JSON-RPC line (`packages/cli/src/review/runtime.ts`), preserve `CLAUDE_FORCE_OAUTH` and strip empty `ANTHROPIC_API_KEY` when OAuth is active (`packages/cli/src/review/environment.ts`), and update intentional prompt-identity pins (`packages/cli/tests/host-contract/testing-core-contract.test.ts`)"
  - "Fix Harbor 3.0+ `installAgents` hook enrollment, `SAFEWORD_EVAL_CANDIDATE_PLUGINS=1` candidate plugin packaging, `review-meter.cjs` `SIGTERM` teardown flush, and add the `voucher` end-to-end Delivery benchmark (`experiments/harbor/`)"
out_of_scope:
  - "Regenerating committed Claude (`plugin/`) or Codex (`packages/cli/codex-plugin/`) marketplace snapshots without a CLI version bump (`AGENTS.md` Gotcha #9)"
  - "Changing `PRODUCT_PLAN_RUBRIC` or `SCENARIO_GATE` review severity rules"
done_when:
  - "Paired 10x2 single-turn planning review packet replays across Claude Opus 5.5 and GPT-6.1 Sol retain 10/10 planted defect catches while approving 6/6 ceremony-only control reviews (3/3 on Opus + 3/3 on Sol) and 4/4 clean control reviews (20/20 accuracy)"
  - "3-host Harbor Intake twin trials across dev (`shift-specified` / `shift`) and unseen holdout (`credit-specified` / `credit-hidden`) pass 12/12 with `Plan matches: yes`, 0 pauses on specified tasks, and 1/1 useful asks on hidden-ambiguity tasks"
  - "4/4 live Docker Delivery full builds (`reservation` on Claude Opus + `voucher` across Claude, Codex, and Antigravity) pass conclusively (`reward: 1`) with 3x fewer rejections on `reservation`"
  - "All CLI unit/contract/parity/generated-surface checks, Harbor offline suites, independent `quality-review`, and GitHub Actions CI checks pass"
---

# Calibrate intake questions and planning reviews across agent hosts

**Goal:** Eliminate unnecessary intake pauses and ceremony-only planning review rejections across Antigravity, Claude, and Codex without losing real defect catches

**Why:** Our 21-trial 3-host Harbor benchmark exposed opposite intake asking failures across Antigravity and Codex, 30 ceremony-heavy planning review rejections on Claude Delivery, and three Codex/Harbor runtime bugs

## Decision

- **Intake Asking Bar (`DISCOVERY.md`):** Require 1 direct question when an unsettled **primary user-owned domain outcome** produces observably different shipped behavior (never treating technical mechanics delegation as domain policy delegation). Conversely, treat standard mathematical/industry boundary conventions inside an already-settled primary policy (such as `[start, end)` half-open intervals for back-to-back shifts) as explicit `Assumptions` without pausing, and treat the 4-checkpoint + project-knowledge sequence as a ceiling for `one-way` doors or open raw areas while fast-tracking settled standalone `two-way` features directly to Product Plan review.
- **Planning Review Blocking Bar (`PLAN_IMPLEMENTATION.md`, `PLAN_EXECUTION.md`, `execution-plan-template.md`, `impl-plan-template.md`, `packet.ts`):** Align `execution-plan-template.md` with `delivery-checklist.ts` so authors know inapplicable contributor categories leave `Required proof` empty and use `not_applicable` with a reason; keep the adversarial counterexample bar intact while stating three domain-neutral boundaries (zero benchmark nouns): (1) Parnas module encapsulation (scope contracts bind touched files, public interfaces, and observable behavior rather than encapsulated module-internal state/helpers, and scope exclusions constrain the reviewed diff rather than requiring self-referential code tests), (2) cross-boundary/durable state vs. transient in-process execution state (`Data applicability: skip: <reason>`), and (3) decoupled operational transitions vs. atomic code revisions (`rollout-rollback` `skip:` / `not_applicable`); auto-attach `<ticket>/test-definitions.md` (when non-empty and within `MAX_FILE_BYTES`) to `plan-execution` packets.
- **Runtime & Harbor Parity (`runtime.ts`, `environment.ts`, `experiments/harbor/`):** Keep `MAX_OUTPUT_BYTES` (`1 MiB`) strictly enforced per JSON-RPC line while raising total `codex app-server` stream allowance to `16 MiB` and dropping streaming delta spam from retained messages; enroll `config.installAgents = self.host` in Harbor containers; trap `SIGTERM`/`SIGINT` in `review-meter.cjs`; and add the 5,832-sequence `voucher` Delivery benchmark.

## Tests

- `packages/cli/tests/review/{packet,runtime,environment}.test.ts` — `plan-execution` ledger packet auto-capture + oversized skip, >1 MiB `codex app-server` delta stream completion + >1 MiB single-line rejection, and `CLAUDE_FORCE_OAUTH` / empty `ANTHROPIC_API_KEY` handling.
- `packages/cli/tests/planning/*.test.ts`, `packages/cli/tests/templates/bdd-discovery*.test.ts`, `packages/cli/tests/host-contract/testing-core-contract.test.ts` — planning proportionality rules, `DISCOVERY.md` contracts, and intentional `plan-implementation`/`plan-execution` prompt-identity digests.
- `experiments/harbor/delivery/test_delivery.py`, `experiments/harbor/scenario/test_review_policy.py`, `experiments/harbor/test-trial-spend.cjs` — `voucher` Delivery fixture + 7 defective-mutant rejection checks (including inherited prototype property rejection), 3.0+ `specialist-only` bundle policy detection, and trial spend metering.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2026-12-29T03:17:23.292Z Started: Created ticket 52F1YS to track and verify PR #107 calibration and runtime fixes
- 2026-12-29T03:18:00.000Z Recorded single-factor review packet replay (20/20 across Opus 5.5 + GPT-6.1 Sol), 3-host Harbor Intake twins (12/12 passed & Plan matches: yes across `shift` + unseen `credit-ledger`), and 4/4 Docker Delivery builds (`reservation` on Claude: 30→10 rejections, $16.60→$10.46; `voucher` across Claude, Codex, Antigravity: all `reward: 1`), plus fixes for CI `prettier` on `voucher/tests/contract.mjs` and prompt-identity pins in `testing-core-contract.test.ts`.
- 2026-12-29T03:25:27.149Z Independent cross-agent `quality-review` pass 1 (`246a11a5-96e8-4808-9e24-ff47cbac5ca1`, `claude-opus-5-5`) returned `approve` (0 errors, 4 warnings). Applied all 4 improvements: verified `codex-app-server-proof.ts` message contract, enforced strict per-line `1 MiB` check even when `\n` arrives in the same chunk, bounded `optionalScenarioLedger` by `MAX_FILE_BYTES`, expanded `voucher` checks across all 6 call shapes + throw non-mutation + inherited prototype property mutant, and documented `--task voucher` in `experiments/harbor/README.md`.
- 2026-12-29T03:30:09.386Z Phase: implement → verify (confirming cross-agent `quality-review` pass 2 `de31a445-b75f-478e-be44-28fc5be41cea`, `claude-opus-5-5`, returned `approve` with 0 errors; remaining advisory notes answered in `verify.md`).
- 2026-12-29T03:31:00.000Z Phase: verify → done
- 2026-12-30T02:25:00.000Z Replaced trace-specific nouns in `PLAN_IMPLEMENTATION.md` and `PLAN_EXECUTION.md` with three domain-neutral boundaries (module encapsulation, cross-boundary/durable state vs. transient in-process execution state, decoupled operational transitions vs. atomic code revisions), aligned `execution-plan-template.md` and `impl-plan-template.md` with `delivery-checklist.ts`, and re-verified 20/20 accuracy across Claude Opus 5.5 and Codex GPT-6.1 Sol packet replays (10/10 planted defects caught, 6/6 ceremony controls approved with 0 errors and 0 warnings on Sol, 4/4 clean controls approved).
- 2026-12-30T02:27:42.708Z Cross-agent `quality-review` passes `2da13843-7e9b-466a-8103-7fd2fc77faef` and `4e00babc-fbf6-498d-a52f-2e529ac013e8` (`claude-opus-5-5`) approved the domain-neutral templates and prompt-identity pins (0 errors; aligned all 3 author/rubric wording suggestions from `2da13843`). Phase: verify → done.
