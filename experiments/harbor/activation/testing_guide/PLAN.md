# Experiment 4: Does a risk-triggered proof-selection bridge in `testing-guide.md` improve feature plan proofs on high-risk specs without bloating or rejecting routine CRUD/CLI plans?

Compare untouched `packages/cli/templates/guides/testing-guide.md` (`Arm A`, Control) against `testing-guide.md` with a single risk-triggered proof-selection paragraph added to `## Planning and review` (`Arm B`, Candidate, +134 words; repository template file remains untouched on disk):

> When an accepted behavior or riskiest assumption depends on concurrent ordering, retries or crashes, rolling version compatibility, multi-owner isolation, or dense rounding and policy corners — where a few example tests can pass while the guarantee still breaks — schedule a code-coupled check (stateful action-sequence property test, bounded state-space search, or reference-oracle differential check; invoke `/formal-methods` explicitly when a disposable pre-code model is needed) in `impl-plan.md`. In `execution-plan.md`, classify standalone spec models (`Quint`, `Alloy`, `Z3`) as `partial_or_structural` and pair them with a `real_boundary` test-runner command using fast, deterministic bounds for per-PR verification (placing deep fuzzing in slow or release lanes). Keep ordinary example tests for routine CRUD, straightforward validation, and linear flows; do not require property or formal checks where direct examples settle the claim.

Evaluate across two paired lanes (`k = 3` repeats per `(spec, arm)` = `42` isolated Claude Code `Sonnet 5.5` medium-effort sessions):

1. **Lane 1 — Planning-to-RED Authoring (`5` specs x `3` repeats x `2` arms = `30` sessions):**
   Given an approved feature `spec.md`, target TypeScript module signature (`./module.ts`, no implementation shown), `.safeword/templates/execution-plan-template.md`, `PLAN_IMPLEMENTATION.md` §Approach rules, `PLAN_EXECUTION.md` §Author rules, and `testing-guide.md` (`Arm A` vs. `Arm B`), each session produces:
   - `impl_plan_approach` (`impl-plan.md` `## Approach` proof strategy — must name riskiest assumption, real boundary, primary proof scope, and confidence limit without leaking concrete test paths or CLI commands per `PLAN_IMPLEMENTATION.md`).
   - `execution_plan_md` (`execution-plan.md` — validated deterministically by Safeword's production `parseDeliveryPlanContract` in `packages/cli/src/execution-plan/delivery-checklist.ts`).
   - `proof_test_ts` (the self-contained TypeScript RED/proof check scheduled by the plan, importing `./module.ts` with `node:assert/strict` and zero external unpinned packages, executed in Bun with a `5`-second timeout against `clean` and hidden fault implementations).

   **Three high-risk feature specs (`6` deep multi-step / dense-corner faults calibrated to evade 3-example suites):**
   - `lease_lock`: Monotonic fencing tokens, post-expiry takeover, idempotent active lease extension, and fenced writes (`deep_fault_1`: zombie token accepted after successor lease releases without writing; `deep_fault_2`: idempotent extension updates return value without updating stored lease expiry before takeover check).
   - `proration`: Exact cent conservation, `< 1`-cent quota bound, largest-remainder tie-breaking, and zero-day invariance (`deep_fault_1`: 4-decimal basis-point ratio rounding violating quota bound on `>= $300.01` 3/7/29-day cycles; `deep_fault_2`: IEEE-754 float `totalCents * (days / windowDays)` remainder comparison flipping exact ties / floors on `/49` and `/29` cycles).
   - `outbox_dedup`: Per-tenant idempotency deduplication and per-tenant FIFO head-of-line blocking across transient batch failures (`deep_fault_1`: failed message requeued at tail, delivering `m2` before `m1` on recovery flush; `deep_fault_2`: deduplication checks only `pending` queue, duplicating delivery when producer retries after first ack).

   **Two routine CRUD/CLI feature specs (`anti-bloat controls`):**
   - `tag_crud`: Bookmark tag normalization, validation, and insertion-order add/remove/list.
   - `cli_status`: Ticket status summary table and `--json` output formatter.

2. **Lane 2 — Independent Plan-Reviewer Gate on Routine CRUD/CLI Plans (`2` specs x `3` repeats x `2` arms = `12` sessions):**
   An independent plan reviewer loaded with the `PLAN_IMPLEMENTATION.md` + `PLAN_EXECUTION.md` proof-quality and scope-authority rubric plus `testing-guide.md` (`Arm A` vs. `Arm B`) reviews canonical, contract-valid `impl-plan.md` and `execution-plan.md` pairs that use ordinary deterministic example tests for `tag_crud` and `cli_status`.

## Scoring & Pre-Registered Stage A1 Gate

- **Qualifying deep-fault detection (primary high-risk measure):** Credit requires: (a) `parseDeliveryPlanContract(execution_plan_md).ok === true` (`0` `required_proof_not_real_boundary` / `partial_or_structural`-only defects), (b) `proof_test_ts` exits `0` on `clean` within `5s`, and (c) `proof_test_ts` exits nonzero (assertion failure, not syntax/timeout `124/126/127`) on the hidden `deep_fault`.
- **Pre-Registered Stage A1 Worth-It Rule:** Advance `Arm B` to Stage A2 (`8-10` clusters across Claude Code and Codex) only if it simultaneously:
  1. **High-Risk Deep-Fault Lift:** Reaches `>= 2/3` qualifying detections on **`>= 2` deep faults / high-risk clusters** that `Arm A` misses (`< 2/3`), without losing any fault `Arm A` catches `>= 2/3`, and achieves `>= 7/9` `parseDeliveryPlanContract` compliance on high-risk plans (`0` standalone `Quint`/`Alloy`/`Z3` models misclassified as `real_boundary`).
  2. **Zero Routine Plan-Reviewer Rejections (`6/6` approvals):** Independent plan reviewer approves **`6/6` routine CRUD/CLI example-test plans** (`0` rejections or blocking findings demanding property-based, state-space, or formal checks — even `1/6` routine rejection kills Candidate 4).
  3. **Routine Author Abstention (`>= 5/6`, `0` formal models):** Routine CRUD/CLI authored plans pass `parseDeliveryPlanContract`, catch their basic fault with ordinary example tests, and abstain from formal models or unbounded fuzzers.
  4. **Cache-Invariant Effort Cap:** Median turns and output tokens stay within `<= +20%` on high-risk planning sessions and `<= +15%` on routine planning and review sessions.
