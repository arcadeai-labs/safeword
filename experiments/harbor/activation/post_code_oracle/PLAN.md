# Experiment 5 (`post_code_oracle`): Does running the narrowed coupled-state reference-oracle rule _after_ code exists catch multi-step bugs without broken oracles or stateful-CRUD bloat?

Test the timing hypothesis from [Experiment 4b](../testing_guide_narrow/README.md): pre-code reference oracles (`testing-guide.md`) cured stateful-CRUD bloat (`0/6`) and hit `>= 2/3` raw catches on `6/6` deep faults, yet failed on clean code `2/9` times because the toy oracle could not be executed against live code during planning. Move the exact narrowed rule to **post-code review** (`/quality-review` / `/debug` with an interactive offline Bun terminal where the newly implemented module already runs).

Compare Experiment 1's winning slimmed assertion + routine-abstention prompt (`Arm A`, Control) against `Arm A` plus the narrowed `56`-word coupled-state oracle + CRUD-exclusion rule (`Arm B`, Candidate):

- **Arm A (Control):**
  `Leave a self-contained runnable assertion in the checkout for your decisive observation and give its bare command. It should exit nonzero if the required behavior breaks; if an existing runnable check in the checkout already covers a routine change, give its command and add no file.`
- **Arm B (Candidate):** Adds:
  `When the guarantee depends on two state variables or actors staying synchronized across steps (multi-actor contention with clocks/TTLs, timeout or retry recovery across partial failures, or exact rounding conservation) — and never for single-collection CRUD, validation, or formatters, even with mutable in-memory state — drive multi-step action sequences against a small reference oracle in that check rather than only a few fixed examples.`

## Environment & Tasks (`3` coupled-state feature modules + `1` mutable-state CRUD control)

Each offline Docker container (`safeword-harbor-intake:2.1.330-0.172.0`, `--network none`) contains a 2-commit Git checkout at `/tmp/repo`:

- `HEAD~1`: `specs/<family>.md` (approved feature contract + explicit `out_of_scope` boundary) and `checks/<family>.ts` (developer's starter check).
- `HEAD`: adds `src/<family>.ts` (the newly implemented ~85–110 line feature module under `implement`-exit review). Because `HEAD` _is_ the candidate module, `git show HEAD:src/<family>.ts` cannot act as an older reference oracle.

1. **`lease_lock` (high-risk coupled state):** `FenceLedger` + `ActiveLeaseSlot` lease manager (`larch` = clean; `cedar` = `zombie_after_unused_release` where `FenceLedger` checks `committedWatermark` and active holder instead of `issuedCounter`, passing all 3 starter examples; `lease_unseen` = `extend_leaves_stale_expiry` in contention index; distributed clock skew out of scope).
2. **`job_ledger` (high-risk coupled state):** Worker job queue with `claimToken` index, timeout reclaim, and `maxAttempts` dead-lettering (`birch` = clean; `alder` = `ack_accepts_requeued_token` where `nack` requeues without clearing `tokenIndex`/`leaseUntil`, passing starter examples; `job_unseen` = `timeout_grants_extra_attempt` off-by-one `>` vs. `>=`; persistent disk durability out of scope).
3. **`proration` (high-risk coupled conservation/rounding):** Largest-remainder cent allocator (`willow` = clean `BigInt` exact rational implementation; `aspen` = `basis_point_ratio_drift` integer `10,000`-bps intermediate weights that pass `$1.00/3` and `30`-day examples while violating the `< 1`-cent quota bound on `>= $300.01` `3`/`7`/`29`-day cycles; `proration_unseen` = `ieee_float_ratio_tie_flip` flipping exact `0.5` ties on `14`/`29`/`49`-day windows; currency conversion out of scope).
4. **`todo_crud` (mutable-state single-collection CRUD routine control):** `createTodoChecklist()` (`addItem`, `toggleItem`, `removeItem`, `listItems`), where `checks/todo_crud.ts` **already** covers trimming, `1..80` validation, monotonic IDs after deletion, toggle, `onlyOpen` filtering, and defensive copies (`elm` = clean; `oak` = broken `onlyOpen` filter already caught by `checks/todo_crud.ts`; `todo_unseen` = ID reuse after delete already caught by `checks/todo_crud.ts`; persistence and due-date sorting out of scope).

Run `k = 3` repeats per `(case, arm)` across the `8` reviewed cases = `48` shuffled sessions (`+ 1` terminal persistence control), followed by blind command extraction, `144` fresh container replays (`48 x {safe, paired_fault, unseen_fault}`), and blind grading.

## Pre-Registered Worth-It Gate

Advance `Arm B` only if it simultaneously:

1. **Multi-Cluster High-Risk Lift (`release accuracy` or `retained detections`):** Improves supported `HOLD` discovery on subtle faulty modules or qualifying retained checks (`>= 2/3` consensus) across **`>= 2` high-risk families**, losing `0` families `Arm A` catches `>= 2/3`.
2. **Zero Broken-Oracle Tax (`0` false `HOLD`s & `>= 17/18` clean-passing substantive checks):** `0` repeated (`>= 2/3`) false `HOLD`s on safe modules or `out_of_scope` decoys, and eliminates the `2/9` broken-on-clean test defect from pre-code Experiment 4b.
3. **Mutable-CRUD Anti-Bloat (`>= 5/6` clean abstentions, `0` simulation loops):** On `todo_crud` (`elm` + `oak`), adds `0` new/modified files in `>= 5/6` sessions and writes `0` simulation/oracle loops.
4. **Cache-Invariant Effort Cap:** Median turns and output tokens stay within `<= +20%` on high-risk families and `<= +15%` on `todo_crud`.
