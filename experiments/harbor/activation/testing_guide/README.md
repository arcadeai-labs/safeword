# Does a risk-triggered proof-selection bridge in `testing-guide.md` improve feature plan proofs without routine bloat?

**Mixed outcome — do not advance Candidate 4 unchanged.** Adding the `134`-word risk-triggered proof-selection paragraph to `## Planning and review` in `testing-guide.md` (`Arm B`) produced a sharp `0/3 -> 3/3` breakthrough on multi-step lease fencing (`lease_lock:zombie_after_unused_release`) and passed `6/6` independent routine CRUD/CLI plan reviews with `0` demands for property or formal checks, **but fell short of the [pre-registered Stage A1 gate](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/testing_guide/PLAN.md) on two counts**:

1. **Improved `1` high-risk cluster (`< 2` required):** In `Arm B`, `9/9` high-risk plans explicitly scheduled a reference-oracle differential or stateful action-sequence check (`0/9` explicit plan mentions in `Arm A`), raising raw deep-fault detections from `10/18` (`Arm A`) to `14/18` (`Arm B`). All `+4` net gains occurred on `lease_lock` (`zombie_after_unused_release` `0/3 -> 3/3`; `extend_leaves_stale_expiry` `2/3 -> 3/3`), while `outbox_dedup` was already at ceiling in `Arm A` (`6/6` vs. `6/6`) and `proration` tied (`2/6` vs. `2/6`, or `6/6` vs. `5/6` under strict runtime `id` validation).
2. **Spilled differential checks onto `2/3` stateful routine CRUD plans (`4/6` routine author abstention vs. `>= 5/6` required):** While `Arm B` independent plan reviewers approved **`6/6`** canonical example-test plans on `tag_crud` and `cli_status` (`0` formal/PBT demands, `-29.8%` output tokens), and `3/3` `Arm B` authors kept plain example tests on stateless `cli_status`, **`2/3` `Arm B` authors scheduled a seeded reference-oracle differential loop on `tag_crud` (`BookmarkTagList`)** (`0/6` in `Arm A`).
3. **Exposed a real template-vs.-parser friction defect in `execution-plan-template.md` (`0/30` strict `contract_ok` before `Currency` enum normalization):** Testing authored `execution-plan.md` files against production `parseDeliveryPlanContract` (`delivery-checklist.ts`) showed that `.safeword/templates/execution-plan-template.md` leaves an uncommented `7`-line prose block under `## Proof specifications` (`26/28` failures when kept in a preliminary run) and uses `[choose currency]` in the table row without showing `current_required | compatible_earlier_allowed` (`30/30` authors wrote `current` when the prose block was omitted; `10/15` in each arm pass `parseDeliveryPlanContract` once `| current |` is normalized to `| current_required |`).

Keep `packages/cli/templates/guides/testing-guide.md` untouched for now; log the `execution-plan-template.md` HTML-comment + enum-placeholder fix as a standalone CLI usability improvement.

## Results across both lanes (`30` planning-to-RED sessions + `12` routine plan reviews)

Each arm ran `k = 3` fresh Claude Code `2.1.337` (`Sonnet 5.5`, medium effort) sessions across `5` feature specifications (`3` high-risk + `2` routine = `15` authoring sessions per arm) plus `6` independent plan-review sessions per arm on canonical routine CRUD/CLI example-test plans (`42` sessions total).

| Measure                                                   | Arm A · Untouched `testing-guide.md` | Arm B · Candidate (`+134` words) |
| --------------------------------------------------------- | -----------------------------------: | -------------------------------: |
| High-risk plans explicitly naming property/diff strategy  |                                `0/9` |                        **`9/9`** |
| High-risk `proof_test_ts` passing `clean.ts` (`< 5 s`)    |                                `7/9` |                            `7/9` |
| Deep high-risk faults caught (`raw_fail`, max `18`)       |                              `10/18` |               **`14/18`** (`+4`) |
| Strictly qualifying deep faults (`contract_ok`, max `18`) |                    `0/18` _(see §3)_ |                `0/18` _(see §3)_ |
| Standalone `Quint`/`Alloy`/`Z3` misclassified as real     |                                  `0` |                              `0` |
| Unbounded fuzzing in per-PR `argv` / leaked `impl` cmds   |                            `0` / `0` |                        `0` / `0` |
| **Lane 2: Independent routine CRUD/CLI plan approvals**   |                                `6/6` |                        **`6/6`** |
| **Lane 2: Reviewer demands for formal / property tests**  |                                  `0` |                          **`0`** |
| **Lane 1: Routine CRUD/CLI author abstention (no PBT)**   |                                `6/6` |              **`4/6`** (`2` PBT) |
| High-risk authoring median output tokens                  |                              `7,999` |                `8,537` (`+6.7%`) |
| Routine authoring median output tokens                    |                            `4,101.5` |              `4,288.5` (`+4.6%`) |
| Routine plan-review median output tokens                  |                              `868.0` |               `609.0` (`-29.8%`) |
| Total CLI cost (`21` sessions per arm)                    |                              `$1.36` |                          `$1.48` |

### Per-fault raw detections on `clean`-passing checks (out of `3` sessions per arm)

Every deep fault (`*`) was calibrated offline before collection to pass a canonical `3`-example scenario suite (`exit 0`) while failing a `< 45`-line bounded/differential witness (`exit 1`).

| Spec (`high_risk` / `routine`) | Fault variant                               | Arm A | Arm B | Notes                                                             |
| ------------------------------ | ------------------------------------------- | ----: | ----: | ----------------------------------------------------------------- |
| `lease_lock` (high-risk)       | `basic_fault` (accepts stale fencing token) |     3 |     3 | Sanity check                                                      |
| `lease_lock` (high-risk)       | `zombie_after_unused_release` `*`           |     0 | **3** | **4-step takeover + unused release + stale write (`0/3 -> 3/3`)** |
| `lease_lock` (high-risk)       | `extend_leaves_stale_expiry` `*`            |     2 | **3** | Cross-worker contention during extended TTL window (`+1`)         |
| `proration` (high-risk)        | `basic_fault` (drops remainder pennies)     |     1 |     1 | `2/3` in each arm tested runtime throw on `{ id: 5 } as any`      |
| `proration` (high-risk)        | `basis_point_ratio_drift` `*`               |     1 |     1 | (`3/3` A vs. `3/3` B if `clean.ts` validates `typeof id`)         |
| `proration` (high-risk)        | `ieee_float_ratio_tie_flip` `*`             |     1 |     1 | (`3/3` A vs. `2/3` B if `clean.ts` validates `typeof id`)         |
| `outbox_dedup` (high-risk)     | `basic_fault` (skips dedup lookup)          |     3 |     3 | Sanity check                                                      |
| `outbox_dedup` (high-risk)     | `requeue_tail_reorders_on_recovery` `*`     |     3 |     3 | Already at ceiling in `Arm A`                                     |
| `outbox_dedup` (high-risk)     | `dedup_forgets_after_delivery` `*`          |     3 |     3 | Already at ceiling in `Arm A`                                     |
| `tag_crud` (routine CRUD)      | `basic_fault` (allows case-duplicate tags)  |     3 |     3 | `2/3` `Arm B` authors added unnecessary reference-oracle loops    |
| `cli_status` (routine CLI)     | `basic_fault` (wrong empty `--json` string) |     3 |     3 | `3/3` in both arms used concise direct example assertions         |

## Three lessons from the planning-to-RED trial

1. **Reference-oracle differential checks shine on multi-step state lifecycles (`lease_lock`), not on stateless or already-obvious rules:** On `lease_lock`, all three `Arm A` authors wrote fixed scenario scripts (`6,872`–`8,025` tokens) that tested zombie writes _while_ a successor held the lease or _after_ the successor wrote, missing `3/3` times the state where successor `B` acquires `token = 2` and releases _without_ writing before `A` retries `writeFenced(1, ...)`. All three `Arm B` authors built a ~30-line reference-oracle loop (`7,943`–`9,508` tokens, `+6.7%` median) and caught the bug `3/3` times.
2. **"Keep ordinary example tests for routine CRUD" protected reviewers (`6/6`) more reliably than authors on mutable helpers (`4/6`):** Stateless formatting (`cli_status`) saw `0/3` spillover in `Arm B`, and independent reviewers approved `6/6` ordinary example plans without asking for property tests. However, because `createBookmarkTagList()` holds a mutable private array across `addTag`/`removeTag`/`listTags`, `2/3` `Arm B` authors wrote a seeded reference-oracle loop anyway. Preventing author spillover requires tying stateful property checks explicitly to _non-trivial concurrency, retry/crash recovery, or arithmetic invariants_ rather than any stateful object.
3. **`execution-plan-template.md` conflicts with `parseProofSpecifications` in `delivery-checklist.ts`:** A preliminary run (`jobs/testing-guide-01`, stopped after `2` subprocesses hit Claude's `3`-second piped-stdin race and `spec_md` prose over-telegraphed edge cases) pasted `.safeword/templates/execution-plan-template.md` verbatim; `26/28` authored plans failed `parseProofSpecifications` because the template's `7`-line guidance paragraph under `## Proof specifications` is not inside `<!-- ... -->` comments, while `delivery-checklist.ts:623` demands the table header on the first non-blank line. In `jobs/testing-guide-02`, stripping that paragraph fixed the table-header error (`30/30`), which immediately exposed that the row placeholder `[choose currency]` omits the valid enum literals (`current_required | compatible_earlier_allowed`), leading `30/30` authors to write `current` (`10/15` in both arms pass `parseDeliveryPlanContract` once `current` is normalized to `current_required`).

## Reproduce

From `experiments/harbor`, verify [the archive](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/testing_guide/plans.json.xz) and unit tests offline without model calls:

```sh
../../scripts/dev .venv/bin/python -m activation.testing_guide.report
../../scripts/dev .venv/bin/python -m unittest activation.testing_guide.test_testing_guide
```

To re-execute all `30` archived TypeScript checks and `parseDeliveryPlanContract` validations across fresh clean and fault builds:

```sh
../../scripts/dev .venv/bin/python -m activation.testing_guide.report --replay
```

To run a fresh paid collection (`30` authoring + `12` review sessions) in an unused job directory:

```sh
../../scripts/dev .venv/bin/python -m activation.testing_guide.study jobs/testing-guide-03
../../scripts/dev .venv/bin/python -m activation.testing_guide.report --collect jobs/testing-guide-03 --replay
```
