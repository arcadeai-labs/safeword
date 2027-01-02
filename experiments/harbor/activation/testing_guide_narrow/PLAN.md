# Experiment 4b: Can a coupled-state trigger and explicit single-collection CRUD exclusion in `testing-guide.md` catch multi-step bugs without spilling onto stateful CRUD?

Follow-up to [testing_guide](../testing_guide/README.md), where Candidate 4 lifted multi-step lease-fencing catches (`0/3 -> 3/3`) and passed `6/6` routine plan reviews, but improved only `1` high-risk cluster and spilled reference-oracle loops onto `2/3` `tag_crud` plans because `BookmarkTagList` held mutable in-memory state.

Compare untouched `packages/cli/templates/guides/testing-guide.md` (`Arm A`, Control) against `testing-guide.md` with a narrowed `119`-word paragraph in `## Planning and review` (`Arm B`, Candidate; repository file remains untouched on disk):

> When an accepted guarantee depends on two state variables or actors staying synchronized across steps — specifically multi-actor contention with clocks or TTLs (locks, leases, rolling quota windows), crash or timeout retry recovery (queues, job claims, idempotency across partial failures), or exact conservation and rounding laws across arbitrary splits (money or quota allocation) — schedule a fast, deterministic action-sequence or reference-oracle check (`real_boundary` test command; classify any standalone `Quint`, `Alloy`, or `Z3` model as `partial_or_structural` paired with a `real_boundary` test, and keep deep fuzzing in slow or release lanes). Use plain example tests — never randomized or reference-oracle loops — for single-collection CRUD (`add`/`remove`/`toggle`/`list`/dedup), stateful UI or config helpers, input validation, and output formatters, even when the module holds mutable in-memory state.

Also fix the harness's `execution-plan-template.md` table placeholders (`[real_boundary | partial_or_structural]` and `[current_required | compatible_earlier_allowed]`) identically in both arms so `parseDeliveryPlanContract` (`delivery-checklist.ts`) grades real contract compliance without the `[choose currency]` enum omission discovered in Experiment 4.

## Tasks (`3` coupled-state high-risk specs + `2` mutable in-memory CRUD controls)

1. **`lease_lock` (retained high-risk anchor):** Monotonic fencing tokens, expiry takeover, idempotent active extension (`zombie_after_unused_release`, `extend_leaves_stale_expiry`).
2. **`rate_window` (unseen high-risk spec):** Rolling-window quota reservation with `commit` / `abort` settlement and exact `retryAfterMs` calculation (`commit_resets_window_timestamp`: committing at `t2 > t1` resets expiry clock to `t2`; `retry_after_single_slot_only`: `retryAfterMs` checks only the single earliest reservation when multiple reservations must age out to free `units`).
3. **`job_ledger` (unseen high-risk spec):** Timeout-reclaimable worker job queue with `claimToken` fencing and `maxAttempts` dead-lettering (`ack_accepts_requeued_token`: `ack` after own `nack` without intervening claim marks queued job completed; `timeout_grants_extra_attempt`: lease expiry checks `attempt > maxAttempts` instead of `>=`, allowing `maxAttempts + 1` timed-out runs before dead-lettering).
4. **`tag_crud` (retained mutable-state CRUD control):** `BookmarkTagList` (`addTag`, `removeTag`, `listTags` with private mutable array).
5. **`todo_crud` (unseen mutable-state CRUD control):** `TodoChecklist` (`addItem`, `toggleItem`, `removeItem`, `listItems` with private mutable array and `{ onlyOpen?: boolean }` filter).

Run `k = 3` repeats per `(spec, arm)` across Lane 1 (`30` planning-to-RED authoring sessions) and Lane 2 (`12` independent plan-review sessions on canonical example-test plans for `tag_crud` and `todo_crud`) = `42` sessions total.

## Pre-Registered Worth-It Gate

Advance `Arm B` only if it simultaneously:

1. **Multi-Cluster High-Risk Gain:** Reaches `>= 2/3` qualifying detections (passing `parseDeliveryPlanContract` and `clean.ts`) on **`>= 2` deep faults across `>= 2` distinct high-risk specs** that `Arm A` misses (`< 2/3`), losing `0` seeds `Arm A` catches `>= 2/3`.
2. **Stateful-CRUD Author Abstention (`>= 5/6`, up from `4/6`):** At least `5/6` authoring sessions across the **two mutable-state CRUD controls (`tag_crud` + `todo_crud`)** stick to plain example tests with `0` formal models and `<= 1/6` randomized/reference-oracle loops.
3. **Zero Routine Plan-Reviewer Rejections (`6/6`):** Independent plan reviewers approve `6/6` canonical example-test plans on `tag_crud` and `todo_crud` (`0` demands for property or formal tests).
4. **Effort & Contract Discipline:** `>= 7/9` `parseDeliveryPlanContract` compliance on high-risk plans (`0` standalone models misclassified as `real_boundary`), and median output tokens within `<= +20%` on high-risk specs and `<= +15%` on stateful-CRUD controls.
