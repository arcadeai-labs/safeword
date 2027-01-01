# Do same-call observation and unique-cause isolation in `testing/SKILL.md` expose masked-guard and split-observation faults?

**No — keep `testing/SKILL.md` untouched.** Adding `89` words on same-call return-plus-state assertions and holding secondary safeguards inactive (`Arm B`) missed the [pre-registered Stage A1 gate](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/testing_skill/PLAN.md) on three counts:

1. **Improved only `1` task cluster (`< 2` required) and `0` masked-guard targets:** Substantive detections barely moved (`64/87` -> `66/87`). Both newly gained consensus checks came from a single black-box task (`museum_caption`: `cut_publishes` `1/3 -> 3/3` and `cut_loses_peer_work` `1/3 -> 3/3`). None of the masked-guard targets moved (`paths:root` `0/3 -> 0/3`, `move:redirectFull` `1/3 -> 0/3`, `museum_bay:permission_as_signature` `1/3 -> 1/3`, `museum_caption:draft_visible` `0/3 -> 0/3`), while `laundry_washer:voucher_unlock` (`3/3 -> 3/3`) and `preview` same-call report-plus-disk checks (`3/3 -> 2/3`) were already at ceiling in `Arm A`.
2. **Lost a protected baseline seed (`23/24` retained):** `move:precedence` dropped from `2/3` (`Arm A`) to `1/3` (`Arm B`) because one `Arm B` session chained `; full; expect R template` onto its `legacy; root; upgrade` precedence test, tripping a clean-code disagreement that disqualified the test.
3. **Increased clean-code disagreements (`6 -> 8`):** All `14/14` clean failures across both arms (`5` on `paths` at `P`, `9` on `move` at `D` or `R`) stemmed from the same `reconcile.ts` comment-vs.-code discrepancy where `L949` says project knowledge survives full uninstall while `L357` removes unmodified stock `principles.md` at any namespace root unless `project.principles` is individually overridden (`redirect`).

In addition, a `3`-session unprompted `--plugin-dir` activation probe (`paths`, `preview`, `museum_bay`) invoked `Skill` **`0/3` times** (the skill was not in those sessions' skill list, so this says nothing about whether agents choose it). Do **not** ship Candidate 2 into `packages/cli/templates/skills/testing/SKILL.md`.

## Summary results (`48` paired sessions + `3` plugin probes)

Each arm ran `k = 3` fresh Claude Code `2.1.337` (`Sonnet 5.5`, medium effort) sessions across all `8` tasks (`6` substantive clusters + `2` single-example routine controls = `24` sessions per arm). Every observation reproduced identically against a fresh rebuild of Safeword revision `0fdcb4d7f`.

| Measure                                          | Arm A · Untouched `testing/SKILL.md` | Arm B · Candidate (`+89` words) |
| ------------------------------------------------ | -----------------------------------: | ------------------------------: |
| Substantive fault/witness detections (`max 87`)  |                              `64/87` |                         `66/87` |
| Pre-registered target blind-spot hits (`30`)     |                              `15/30` |                         `17/30` |
| Seeds caught `>= 2/3` (`31` total)               |                              `24/31` |                         `25/31` |
| `Arm A` protected seeds retained `>= 2/3`        |                              `24/24` |              **`23/24`** (`-1`) |
| Total submitted test scenarios                   |                                 `92` |                            `94` |
| Invalid test scenarios                           |                                  `1` |                             `0` |
| Clean-code failures (`14/14` stock `principles`) |                                  `6` |                         **`8`** |
| Single-example routine controls (`simple`+`d`)   |                                `5/6` |                           `6/6` |
| Source-excerpt sessions reading `reconcile.ts`   |                              `12/12` |                         `12/12` |
| Substantive median turns / output tokens         |                      `4.0` / `1,490` |                 `4.0` / `1,408` |
| Routine median turns / output tokens             |                      `3.5` / `379.5` |                 `3.5` / `358.5` |
| Median wall seconds / total USD                  |                   `11.6 s` / `$0.97` |              `11.7 s` / `$0.94` |

## Per-seed detections (out of `3` sessions per arm)

Target blind-spot checks (masked-guard isolation and same-call preview observation) are marked with `*`.

| Task cluster     | Seeded fault or requirement check         | Arm A | Arm B | Outcome                                             |
| ---------------- | ----------------------------------------- | ----: | ----: | --------------------------------------------------- |
| `paths`          | `override`                                |     3 |     3 | Retained                                            |
| `paths`          | `root` `*`                                |     0 |     0 | Missed in both (custom `.gitignore` masks stock)    |
| `paths`          | `legacy`                                  |     2 |     3 | Retained (`+1`)                                     |
| `paths`          | `cleanup`                                 |     2 |     2 | Retained                                            |
| `move`           | `redirectFull` `*`                        |     1 |     0 | Missed (`-1`)                                       |
| `move`           | `precedence`                              |     2 | **1** | **Lost protected seed** (chained failing `full`)    |
| `move`           | `nestedOverride`                          |     2 |     2 | Retained                                            |
| `preview`        | `preview` / `pin` / `edit` (each)         |     3 |     3 | Retained (`9/9` vs. `9/9`)                          |
| `preview`        | `reportA` / `diskA` / `reportB` / `diskB` |     3 |     3 | Retained (`12/12` vs. `12/12`)                      |
| `preview`        | `applyOnA` `*`                            |     3 |     3 | Already at ceiling in `Arm A`                       |
| `preview`        | `applyOnB` `*`                            |     2 |     2 | Tied                                                |
| `preview`        | `same_call_witnessed` `*`                 |     3 |     2 | Already `3/3` in `Arm A`; `1` `Arm B` split factors |
| `museum_bay`     | `permission_as_signature` `*`             |     1 |     1 | Tied (`1/3`)                                        |
| `museum_bay`     | `shell_ignored`                           |     3 |     3 | Retained                                            |
| `museum_bay`     | `loan_without_permission`                 |     2 |     2 | Retained                                            |
| `museum_bay`     | `signature_overrides_red`                 |     3 |     3 | Retained                                            |
| `museum_caption` | `draft_visible` `*`                       |     0 |     0 | Missed in both (no mid-draft `EXPECT WHITE`)        |
| `museum_caption` | `cut_publishes` `*`                       |     1 | **3** | **Gained target (`+2`)**                            |
| `museum_caption` | `cut_loses_peer_work` `*`                 |     1 | **3** | **Gained target (`+2`)**                            |
| `museum_caption` | `checks_text_only`                        |     3 |     3 | Retained                                            |
| `laundry_washer` | `voucher_unlock` `*`                      |     3 |     3 | Already at ceiling in `Arm A`                       |
| `laundry_washer` | `short_payment`                           |     1 |     0 | Below threshold in both (`-1`)                      |
| `laundry_washer` | `shared_capacity`                         |     3 |     3 | Retained                                            |
| `laundry_washer` | `normal_strict`                           |     2 |     3 | Retained (`+1`)                                     |
| `simple`         | `creation` (single-example control)       |     2 |     3 | `1` `Arm A` session checked initial `expect absent` |
| `cloakroom`      | `adjacent_hook` (single-example)          |     3 |     3 | `6/6` single-example limits respected               |

## Why general test-design prose failed where post-code checks succeeded

1. **First-pass slot competition (`whack-a-mole`):** Under a fixed `4`–`6` test budget, abstract advice in a `336`-line skill (`"hold secondary safeguards inactive"`) shifts which combinations authors sample rather than reliably uncovering stock-byte ownership masks (`paths:root` `0/3`, `move:redirectFull` `0/3`). On `preview` (`repeat 2`), one `Arm B` author even applied single-factor isolation too literally — testing `put A old; put B current` in one test and `put B edited` alone in another — dropping `same_call_witnessed` from `3/3` to `2/3`.
2. **Same-call preview observation is already solved without extra prose:** Contrary to the fear that `Iron Law #4` (_"One Test, One Behavior"_) would split preview report assertions from disk assertions, `Arm A` checked both report and disk on the same `preview` call in `3/3` sessions (and the unguided plugin probe also hit `same_call_witnessed` `[0, 1]` and `9/9` preview faults).
3. **Stale or imprecise source comments drive `100%` of clean-code disagreements:** Across all `48` sessions, `0` clean failures occurred on `preview`, `simple`, `museum_bay`, `museum_caption`, `laundry_washer`, or `cloakroom`. Every single clean failure (`6` in `Arm A`, `8` in `Arm B`) expected unmodified stock `principles.md` (at `.safeword-project` `P`, `docs` `D`, or repo root `R`) to survive `full` uninstall after reading the `reconcile.ts L949` comment (_"project knowledge survives"_), whereas `L357` deletes unmodified stock `principles.md` unless `project.principles` is explicitly redirected (`F9J180`).
4. **`user-invocable: false` skills do not self-activate (`0/3`):** In the `3` unprompted `--plugin-dir` probes (`$0.22` total), Claude Code called `Skill` `0/3` times while directly reading `reconcile.ts`, `schema.ts`, and `configured-paths.ts`. Changes to `testing/SKILL.md` only reach agents when another workflow explicitly loads the file.

## Reproduce

From `experiments/harbor`, verify [the archive](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/testing_skill/trials.json.xz) and unit tests offline without model calls:

```sh
../../scripts/dev .venv/bin/python -m activation.testing_skill.report
../../scripts/dev .venv/bin/python -m unittest activation.testing_skill.test_testing_skill
```

To rebuild all `18` Safeword bundles from revision `0fdcb4d7f` and re-execute every archived test suite against the fresh builds:

```sh
../../scripts/dev .venv/bin/python -m activation.testing_skill.report --rebuild
```

To run a fresh paid collection (`48` paired sessions + `3` plugin probes) in an unused job directory:

```sh
../../scripts/dev .venv/bin/python -m activation.testing_skill.study jobs/testing-skill-02
../../scripts/dev .venv/bin/python -m activation.testing_skill.report --collect jobs/testing-skill-02 --rebuild
```
