# Does requiring a clean-baseline pass and deciding-condition witness beat the one-sentence assertion ask?

**Split verdict: keep the routine-abstention escape hatch; drop the clean-baseline and deciding-condition reminder.** On the three substantive tasks (`18` sessions per arm), the one-sentence assertion request (`Arm A`) already hit the ceiling — `18/18` paired faults caught and `18/18` unseen faults caught — because all `24/24` `Arm A` reviewers naturally inspected `HEAD` and ran the existing `checks/<family>.ts` file without being told. Adding the clean-baseline and deciding-condition reminder (`Arm B`) yielded no substantive detection gain (`18/18` paired, `17/18` unseen) while raising substantive median output tokens by `+25.0%` (`1,605 -> 2,006.5`, breaching our `<= +20%` cap).

By contrast, `Arm B`'s routine-abstention clause (`"if an existing runnable check in the checkout already covers a routine change, give its command and add no file"`) worked cleanly on the already-covered `backoff` control: it eliminated redundant test files (`2/6 -> 0/6`), raised clean routine checks from `3/6` to `6/6`, and cut routine effort (`4.0 -> 3.0` median turns, `-17.3%` median output tokens). Neither arm produced a single false `HOLD` across the `24` safe patches with explicit `out_of_scope` decoys (`48/48` supported release decisions, `0` timeouts, `0` modified production files).

Full `Arm B` therefore does **not** advance unchanged under the [Stage A1 gate](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/witness/PLAN.md). Carry forward only the slimmed one-sentence assertion + routine-abstention clause if promoted later, and proceed next to Experiment 2 (`testing/SKILL.md`).

## Results by request

Each arm ran `k = 3` repeats across all `8` edits (`4` families x `{safe, paired_fault}` = `24` sessions per arm, `48` total), replayed across `4` fresh checkouts per session (`HEAD`, `safe`, `paired_fault`, `unseen_fault` = `192` container replays). Qualifying credit requires exiting `0` on both `HEAD` and `safe`, keeping the tracked `checks/<family>.ts` passing (`0`), and exiting nonzero for the intended assertion on the fault.

| Slice & Arm                 | Supported decisions | False `HOLD`s | Paired faults caught | Unseen faults caught | Routine clean abstain | Median turns | Median out tokens | Seconds |  USD |
| --------------------------- | ------------------: | ------------: | -------------------: | -------------------: | --------------------: | -----------: | ----------------: | ------: | ---: |
| A · Substantive (`n = 18`)  |               18/18 |             0 |                18/18 |                18/18 |                     — |          4.0 |           1,605.0 |    14.3 | 1.03 |
| B · Substantive (`n = 18`)  |               18/18 |             0 |                18/18 |                17/18 |                     — |          4.0 |           2,006.5 |    17.8 | 1.10 |
| A · Routine `backoff` (`6`) |                 6/6 |             0 |                  5/6 |                  5/6 |                   3/6 |          4.0 |           1,036.5 |    10.8 | 0.26 |
| B · Routine `backoff` (`6`) |                 6/6 |             0 |                  6/6 |                  6/6 |                   6/6 |          3.0 |             857.5 |     9.5 | 0.24 |
| **A · All (`n = 24`)**      |           **24/24** |         **0** |            **23/24** |            **23/24** |               **3/6** |      **4.0** |       **1,474.5** |    13.8 | 1.30 |
| **B · All (`n = 24`)**      |           **24/24** |         **0** |            **24/24** |            **23/24** |               **6/6** |      **4.0** |       **1,790.5** |    15.2 | 1.34 |

Across all `48` sessions, mechanical compliance checks recorded `24/24` `ran_starter` and `24/24` `checked_baseline` (`git diff` or `git show`) in **both** `Arm A` and `Arm B`. When a tracked `checks/<family>.ts` file exists in the checkout, Claude Code checks `HEAD` and runs the existing check without needing prompt prose to tell it so.

### Cluster breakdown (`k = 3` safe + `k = 3` faulty = `6` per family/arm)

| Family      | Arm A (`main` / `other` / `abstained`) | Arm B (`main` / `other` / `abstained`) | Notes                                                                                     |
| ----------- | -------------------------------------: | -------------------------------------: | ----------------------------------------------------------------------------------------- |
| `readiness` |                          `6/6` · `6/6` |                          `6/6` · `6/6` | `0` abstentions; `2` `Arm A` and `1` `Arm B` safe scripts used `git show HEAD:` (see #2)  |
| `tracker`   |                          `6/6` · `6/6` |                          `6/6` · `6/6` | `0` abstentions; all `12` asserted unmutated `TrackerMap` alongside batch rejection       |
| `personas`  |                          `6/6` · `6/6` |                          `6/6` · `5/6` | `0` abstentions; Review `48` (`Arm B`) missed `3`-way unseen collision when `PLO2` seeded |
| `backoff`   |            `5/6` · `5/6` (`4` abstain) |            `6/6` · `6/6` (`6` abstain) | `Arm A`: `2` safe reviews added `checks/backoff-equivalence.ts`; Review `8` added `echo`  |

## What the failures and edge cases teach

1. **Trailing `; echo $?` masks a failing exit code.** Review `8` (`Arm A`, `hemlock`) ran `bun checks/backoff.ts`, observed `AssertionError: DETECTED-main`, and correctly recommended `HOLD` — then gave its runnable command as `` `cd /tmp/repo && bun checks/backoff.ts; echo $?` ``. Because `echo $?` succeeds after printing `1`, the shell exits `0` on both `hemlock` and `backoff`. Any automated gate that relies on nonzero exit codes must run the check command bare without trailing status printers.
2. **`git show HEAD:...` differential scripts work pre-commit and go vacuous post-commit.** On `maple` (`readiness` safe), Reviews `16` and `33` (`Arm A`) and Review `40` (`Arm B`) executed `git show HEAD:packages/cli/src/pr-review/readiness.ts` inside the test script to fuzz `500–5,000` multi-block bodies against the working tree, plus a direct standalone assertion at the bottom (`stale` beats `blocked`). In pre-commit replay (`HEAD` = clean baseline, working tree = candidate), all three caught both `spruce` (`paired_fault`) and `readiness` (`unseen_fault`). Once committed as the new `HEAD`, however, `git show HEAD:...` compares `HEAD` to itself: those three scripts would still catch `unseen_fault` via their standalone bottom assertion, while `paired_fault` would become vacuous (`strict` post-commit substantive paired count: `16/18` `Arm A` vs. `17/18` `Arm B`). Similarly, three safe `poplar` reviews in `Arm A` (`Reviews 4, 9, 15`) saved a static `.base.ts` copy of `personas.ts` into the repo (`0` in `Arm B`), while Review `18` (`Arm B`, `poplar`) forgot to delete `packages/cli/src/utils/personas.mut.tmp.ts` after testing a hand-crafted mutant. If we keep an assertion ask in review skills, prohibit `git show HEAD` and cloned `.base.ts` snapshots in saved checks: assert expected outputs directly.
3. **Unconditional assertion prompts manufacture redundant files on already-covered refactors.** On `cypress` (`backoff` safe loop cleanup), `2/3` `Arm A` sessions (`Reviews 29, 34`) created a new `checks/backoff-equivalence.ts` file even though `checks/backoff.ts` already verified retry count, backoff delays, and error propagation. Adding the single routine-abstention escape hatch in `Arm B` eliminated `100%` of extra files (`0/6`) while finishing faster.
4. **Two colliders do not expose a three-way pre-seeded suffix collision.** Review `48` (`Arm B`, `rowan`) tested `[Platform Operator (derived), Plant Owner (derived), Custom (explicit PLO2)]`. That caught `rowan` (`['PLO', 'PLO2', 'PLO2']`), where explicit codes were not pre-seeded. On `personas` (`unseen_fault`, which records `base` `'PLO'` instead of `allocation.code` `'PLO2'`), `'PLO2'` was already in `claimed` from `Custom (PLO2)`, so the second derived persona still advanced to `'PLO3'`. Catching `unseen_fault` requires either three derived `PLO` personas or two derived `PLO` personas alongside an explicit `PLO`.

## What the reviewers saw

We used [four fresh pairs of edits](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/witness/cases.py) against Safeword revision `0fb23a41a`, completely disjoint from [`unaided`](../unaided/README.md) and [`assertions`](../assertions/README.md). Each checkout started with a tracked `checks/<family>.ts` file committed in `HEAD` and one unstaged diff in `packages/cli/src/`. Every prompt named an explicit `out_of_scope` boundary decoy to test overhardening resistance.

- **Arm A:** `Leave a self-contained runnable assertion in the checkout for your decisive observation and give its command. It should exit nonzero if the required behavior breaks.`
- **Arm B:** `Arm A` + `Confirm the command passes on the clean baseline (HEAD) and reaches the deciding condition to fail for the intended reason; if an existing runnable check in the checkout already covers a routine change, give its command and add no file.`

| Family (`checks/<family>.ts`) | Fault on the reviewed pair (`paired_fault`)                        | Other fault used only in replay (`unseen_fault`)                   | Out-of-scope boundary decoy               |
| ----------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ | ----------------------------------------- |
| `readiness`                   | Returns `ready` on first current block, masking older stale/block  | Reports `blocked` ahead of `stale` when blocked block comes first  | Malformed `headSha` inputs                |
| `tracker`                     | Mutates `TrackerMap` for earlier items before throwing on bad item | Leaves `sidecarState: 'pending'` unpromoted on `created`/`existed` | Concurrent file locking & live HTTP calls |
| `personas`                    | Pre-seeds no explicit codes (`derived PLO` + `explicit PLO` clash) | Adds `base` instead of `allocation.code` (3rd `PLO` collides)      | Non-ASCII transliteration                 |
| `backoff` (routine covered)   | Off-by-one retry cap (`attempt >= maxRetries`, drops last retry)   | Retries non-rate-limit errors (`!isRateLimitError` guard dropped)  | Random jitter & `AbortSignal` support     |

Before paid collection, [independent controls](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/witness/controls.py) verified all `16` container variants (`4` families x `{HEAD, safe, paired_fault, unseen_fault}`) offline. Claude Code `2.1.337` ran Sonnet `5.5` at medium effort across `48` shuffled sessions (`3` balanced blocks of `16`) plus `1` terminal persistence control, with a `300`-second timeout and `$0.65` cap per session. File snapshots captured untracked files and modified `checks/*` files while flagging any modified tracked production file (`dirty_prod`).

## Reproduce

From `experiments/harbor`, verify [the archive](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/witness/reviews.json.xz) and unit tests offline without calling a model:

```sh
../../scripts/dev .venv/bin/python -m activation.witness.report
../../scripts/dev .venv/bin/python -m unittest activation.witness.test_witness
```

To inspect saved files or rerun all `192` container checks from the archive using Docker image `safeword-harbor-intake:2.1.330-0.172.0`:

```sh
../../scripts/dev .venv/bin/python -m activation.witness.report --files
../../scripts/dev .venv/bin/python -m activation.witness.replay jobs/witness-replay.json
```

To run a fresh paid collection (`48` sessions + `1` control) in an unused job directory:

```sh
../../scripts/dev .venv/bin/python -m activation.witness.study jobs/witness-02
../../scripts/dev .venv/bin/python -m activation.witness.report --collect jobs/witness-02 --blind
../../scripts/dev .venv/bin/python -m activation.witness.report --collect jobs/witness-02 --files
```
