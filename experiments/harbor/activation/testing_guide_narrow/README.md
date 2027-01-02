# Can a coupled-state trigger and explicit CRUD exclusion in `testing-guide.md` get the hard-bug catches without stateful-CRUD bloat?

**It solved the stateful-CRUD bloat (`0/6` simulation loops), and reached `>= 2/3` raw catches on all `6/6` deep faults — but `2/9` reference-oracle bugs on clean code canceled the net gain (`13/18` vs. `13/18` raw; `13/18` vs. `9/18` strictly qualifying). Do not ship into `testing-guide.md`.**

Explicitly excluding single-collection CRUD (`add`/`remove`/`toggle`/`list`/dedup, even with mutable in-memory state) eliminated `100%` of the simulation-loop spillover seen in [Experiment 4](../testing_guide/README.md): **`6/6` `Arm B` plans across `tag_crud` and unseen `todo_crud` chose plain deterministic example tests (`0/6` simulation loops in code)**, and **`6/6` independent plan reviewers approved routine CRUD example plans** with `0` property/formal demands.

On the three coupled-state high-risk specs (`lease_lock`, unseen `rate_window`, unseen `job_ledger`), `Arm B` lifted raw consensus (`>= 2/3`) from `4/6` deep faults to **`6/6` (`100%`)** — catching `lease_lock:zombie_after_unused_release` (`0/3 -> 2/3`) and `job_ledger:ack_accepts_requeued_token` (`1/3 -> 2/3`) at `-11.8%` lower output-token cost (`9,237 -> 8,146`). **However, writing custom reference oracles cold before implementation exists introduced `2/9` false-alarm test bugs on `clean.ts` (`9/9` clean passes in `Arm A` -> `7/9` in `Arm B`)** plus `3` blank/invalid `Owner` cells on `not_applicable` checklist rows (`9/9` `contract_ok` in `Arm A` -> `6/9` in `Arm B`), leaving total raw deep catches tied at **`13/18` vs. `13/18`** and strictly qualifying catches lower (`13/18` vs. `9/18`).

## Results across both lanes (`30` planning-to-RED sessions + `12` stateful-CRUD plan reviews)

Fixing `[choose qualification]` -> `[real_boundary | partial_or_structural]` and `[choose currency]` -> `[current_required | compatible_earlier_allowed]` in the prompt template raised `Arm A`'s high-risk `parseDeliveryPlanContract` pass rate from `0/9` (in Experiment 4) to **`9/9` (`100%`)**!

| Measure                                                   | Arm A · Untouched `testing-guide.md` | Arm B · Narrowed bridge (`+119` words) |
| --------------------------------------------------------- | -----------------------------------: | -------------------------------------: |
| High-risk `parseDeliveryPlanContract` (`contract_ok`)     |                                `9/9` |                `6/9` (`3` bad `Owner`) |
| High-risk `proof_test_ts` passing `clean.ts` (`clean_ok`) |                                `9/9` |            **`7/9`** (`2` oracle bugs) |
| Deep high-risk seeds caught `>= 2/3` (`raw_fail`, `6`)    |                                `4/6` |                              **`6/6`** |
| Deep high-risk total detections (`raw_fail`, max `18`)    |                              `13/18` |                                `13/18` |
| Deep high-risk strictly qualifying (`contract` + `clean`) |                              `13/18` |                                 `9/18` |
| **Stateful-CRUD author simulation loops (`code_loop`)**   |                                `0/6` |                 **`0/6`** _(see note)_ |
| **Stateful-CRUD independent plan-review approvals**       |                                `6/6` |                              **`6/6`** |
| **Reviewer demands for formal / property tests**          |                                  `0` |                                **`0`** |
| High-risk authoring median output tokens                  |                              `9,237` |                     `8,146` (`-11.8%`) |
| Stateful-CRUD authoring median output tokens              |                            `4,659.5` |                   `5,190.0` (`+11.4%`) |
| Stateful-CRUD review median output tokens                 |                              `948.5` |                     `833.0` (`-12.2%`) |
| Total CLI cost (`21` sessions per arm)                    |                              `$1.63` |                                `$1.56` |

_(Scoring note on `routine_author_pbt_or_loop_bloat`: `verifier.py` imported `NEGATED_PBT_RE` from `testing_guide`, whose negation list omitted `reference-oracle`. Because `5/6` `Arm B` CRUD plans explicitly wrote `"use plain example tests, not randomized or reference-oracle loops"`, `mentions_pbt_or_search` matched `"reference-oracle"` inside that negation. Direct inspection and `routine_author_actual_code_loops = 0` confirm all `6/6` `Arm B` CRUD plans and scripts used plain deterministic example tests with zero loops or oracles.)_

### Per-fault detections (`qualifying [raw]`, out of `3` sessions per arm)

| Spec (`high_risk` / `stateful CRUD`) | Fault variant                                  |   Arm A |       Arm B | What happened                                                   |
| ------------------------------------ | ---------------------------------------------- | ------: | ----------: | --------------------------------------------------------------- |
| `lease_lock` (high-risk)             | `basic_fault`                                  | `3 [3]` |     `1 [2]` | `r=0` left checklist `Owner` blank; `r=2` oracle bug on `t = 0` |
| `lease_lock` (high-risk)             | `zombie_after_unused_release` `*`              | `0 [0]` | **`1 [2]`** | **`0/6` across Exp 4+4b in `Arm A` vs. `5/6` raw in `Arm B`**   |
| `lease_lock` (high-risk)             | `extend_leaves_stale_expiry` `*`               | `3 [3]` |     `1 [2]` | `r=2` oracle bug (`writeFenced(0)` accepted when `highest==0`)  |
| `rate_window` (high-risk, unseen)    | `basic_fault`                                  | `3 [3]` |     `1 [2]` | `r=1` wrote `Owner: not_applicable_placeholder`; `r=2` math bug |
| `rate_window` (high-risk, unseen)    | `commit_resets_window_timestamp` `*`           | `3 [3]` |     `1 [2]` | `Arm A` already wrote clean window-sweep loops (`3/3`)          |
| `rate_window` (high-risk, unseen)    | `retry_after_single_slot_only` `*`             | `3 [3]` |     `1 [2]` | `r=2` (`Arm B`) wrote `80` instead of `90` in hand example      |
| `job_ledger` (high-risk, unseen)     | `basic_fault`                                  | `3 [3]` |     `3 [3]` | Both arms `3/3`                                                 |
| `job_ledger` (high-risk, unseen)     | `ack_accepts_requeued_token` `*`               | `1 [1]` | **`2 [2]`** | **Gained `+1` qualifying & raw consensus (`1/3 -> 2/3`)**       |
| `job_ledger` (high-risk, unseen)     | `timeout_grants_extra_attempt` `*`             | `3 [3]` |     `3 [3]` | Both arms `3/3`                                                 |
| `tag_crud` (mutable-state CRUD)      | `basic_fault` (`0/6` simulation loops in `B`!) | `3 [3]` |     `1 [3]` | `3/3` clean plain example tests; `2` wrote invalid `Owner` cell |
| `todo_crud` (unseen mutable CRUD)    | `basic_fault` (`0/6` simulation loops in `B`!) | `1 [3]` |     `2 [3]` | `3/3` clean plain example tests in both arms                    |

## Why cold-authored reference oracles trade recall for false alarms

1. **A 30-line reference oracle written before implementation exists is itself unverified code:** In `lease_lock` (`repeat 2`, `Arm B`), the author's toy reference model initialized `highest = 0` and checked `token === this.highest` without `token >= 1` — so on `writeFenced(0)` (before any `acquire`), the toy oracle expected `{ ok: true }` while the spec requires `{ ok: false, reason: 'stale_token' }`. Pushing `9/9` plans to write a reference oracle cold exposed rare state transitions (`zombie_after_unused_release` `0/3 -> 2/3`, `ack_accepts_requeued_token` `1/3 -> 2/3`) at the exact price of `2/9` buggy oracles/assertions on clean code (`13/18` vs. `13/18` net raw detections).
2. **Where reference oracles _do_ belong:** Differential / reference-oracle testing works reliably **after** runnable code or a clean baseline exists (such as an explicit `/formal-methods` audit, `/spike`, or post-GREEN hardening pass where an oracle mismatch immediately triggers inspection rather than silently poisoning a pre-code RED check), whereas untouched `testing-guide.md` (`Arm A`) already hit `9/9` clean passes, `9/9` valid contracts, and `13/18` deep catches at planning time.
3. **Showing valid enum literals in `execution-plan-template.md` fixed `100%` of `Proof specifications` errors (`0/9 -> 9/9` in `Arm A`):** Replacing `[choose qualification]` and `[choose currency]` with `[real_boundary | partial_or_structural]` and `[current_required | compatible_earlier_allowed]` eliminated every `Proof specifications` failure. The remaining `Delivery Checklist` failures (`2/15` in `Arm A`, `5/15` in `Arm B`) all came from authors writing blank or `not_applicable` in the `Owner` column instead of `contributor | human` when `Disposition` was `not_applicable` — showing that `execution-plan-template.md` should also label the `Owner` header/placeholder `[contributor | human]`.

## Reproduce

From `experiments/harbor`, verify [the archive](plans.json.xz) and unit tests offline without model calls:

```sh
../../scripts/dev .venv/bin/python -m activation.testing_guide_narrow.report
../../scripts/dev .venv/bin/python -m unittest activation.testing_guide_narrow.test_testing_guide_narrow
```

To replay all `30` archived TypeScript checks and `parseDeliveryPlanContract` checks:

```sh
../../scripts/dev .venv/bin/python -m activation.testing_guide_narrow.report --replay
```

**Warning:** `--replay` runs archived code written by a model directly on your machine, with a time limit but no sandbox. Use a disposable environment.
