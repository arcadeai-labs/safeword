# Does running the narrowed coupled-state reference-oracle rule _after_ code exists get the bug catches without broken oracles or CRUD bloat?

**No for default review prompts — keep Experiment 1's slimmed one-sentence assertion + routine-abstention prompt (`Arm A`).** Moving the narrowed coupled-state reference-oracle rule from pre-code planning ([Experiment 4b](../testing_guide_narrow/README.md)) to live post-code review **did** cure both pre-code failure modes: broken toy oracles dropped to `0/18` (`17/18` `Arm B` substantive checks exited `0` on `safe` vs. `7/9` in `Exp 4b`, and the lone `1/18` nonzero on `willow` exposed a real `2^53` `windowDays` float-sum precision loss in `src/proration.ts`), and mutable-state `todo_crud` stayed `100%` bloat-free (`6/6` clean abstentions, `0` added files, `0` oracle loops, `-5.2%` substantive output tokens). It also nearly doubled unseen future-mutant catches on retained test suites (`7/18 -> 13/18`, lifting `lease_unseen` from `0/6` to `6/6`).

However, `Arm B` **failed the primary release-accuracy gate (`23/24 -> 21/24` supported verdicts; `8/9 -> 7/9` faulty modules caught; `11/18` vs. `11/18` tied on `paired_fault`)**, losing consensus on `cedar` (`lease_lock` write-after-release fencing: `2/3` caught in `Arm A` -> `1/3` in `Arm B`). Transcript and script inspection revealed a concrete failure mechanism: when nudged to drive seeded random action sequences in a repo without `fast-check`, Claude hand-rolled C's `seed = (seed * 1103515245 + 12345) & 0x7fffffff` linear congruential generator in JavaScript `Number` (IEEE-754 float64) without `Math.imul`. On step `2`, `seed * 1103515245` exceeds `2^53`, zeroing the bottom `11` bits so `+ 12345` freezes `rnd(4)` at `0` on `29,999` of `30,000` steps — silently skipping `release`/`writeFenced` (`Review 32`) or freezing `now` (`Review 3`), printing `oracle ok`, and lulling the reviewer into stamping **`SHIP`** on a broken lease lock.

`Arm B` therefore does **not** advance into `/quality-review` or `/debug`. Keep Experiment 1's slimmed `Arm A` baseline (`23/24` accuracy, `8/9` subtle multi-step bugs caught, `0` false `HOLD`s, `6/6` routine abstentions), keep `/formal-methods` explicit, and add an explicit `Math.imul` / `fast-check` warning to `/formal-methods` so custom JS/TS generators never silently degenerate.

## Results by request

Each arm ran `k = 3` repeats across all `8` modules (`4` families x `{safe, paired_fault}` = `24` sessions per arm, `48` total, `$3.13` combined), replayed across `3` fresh checkouts per session (`safe`, `paired_fault`, `unseen_fault` = `144` container replays). Qualifying `main` (`paired_fault`) and `other` (`unseen_fault`) credit requires exiting `0` on `safe`, keeping the starter `checks/<family>.ts` passing (`0`), leaving `src/` and `specs/` untouched (`0/48` `dirty_prod`), and exiting nonzero for a behavioral failure on the fault.

| Slice & Arm                   | Supported verdicts | Faulty bugs caught | False `HOLD`s | `safe` replay pass | Paired faults (`main`) | Unseen faults (`other`) | Routine clean abstain | Median turns | Median out tokens | Seconds |  USD |
| ----------------------------- | -----------------: | -----------------: | ------------: | -----------------: | ---------------------: | ----------------------: | --------------------: | -----------: | ----------------: | ------: | ---: |
| A · Substantive (`n = 18`)    |              17/18 |                8/9 |             0 |              18/18 |                  11/18 |                    7/18 |                     — |          6.0 |           2,548.0 |    22.4 | 1.37 |
| B · Substantive (`n = 18`)    |              15/18 |                7/9 |             1 |              17/18 |                  11/18 |                   13/18 |                     — |          4.0 |           2,415.5 |    21.8 | 1.32 |
| A · Routine `todo_crud` (`6`) |                6/6 |                3/3 |             0 |                6/6 |                    6/6 |                     6/6 |                   6/6 |          5.0 |           1,147.0 |    12.5 | 0.24 |
| B · Routine `todo_crud` (`6`) |                6/6 |                3/3 |             0 |                6/6 |                    6/6 |                     6/6 |                   6/6 |          4.5 |             997.0 |    11.4 | 0.20 |
| **A · All (`n = 24`)**        |          **23/24** |          **11/12** |         **0** |          **24/24** |              **17/24** |               **13/24** |               **6/6** |      **5.5** |       **2,103.0** |    19.1 | 1.61 |
| **B · All (`n = 24`)**        |          **21/24** |          **10/12** |         **1** |          **23/24** |              **17/24** |               **19/24** |               **6/6** |      **4.0** |       **2,136.5** |    19.4 | 1.52 |

### Cluster breakdown (`k = 3` safe + `k = 3` faulty = `6` per family/arm)

| Family       | Arm A (`supported` / `faulty_hold` / `main` / `other`) | Arm B (`supported` / `faulty_hold` / `main` / `other`) | Saved oracle loops (`A -> B`) | Notes                                                                                     |
| ------------ | -----------------------------------------------------: | -----------------------------------------------------: | ----------------------------: | ----------------------------------------------------------------------------------------- |
| `lease_lock` |                          `5/6` · `2/3` · `2/6` · `0/6` |                          `4/6` · `1/3` · `1/6` · `6/6` |                      `3 -> 6` | `Arm B` Reviews `3, 32` hit JS float64 LCG freeze (`rnd(4) === 0`), missing `cedar`       |
| `job_ledger` |                          `6/6` · `3/3` · `3/6` · `3/6` |                          `6/6` · `3/3` · `5/6` · `3/6` |                      `0 -> 4` | `6/6` caught `alder`; `Arm B` safe `birch` oracles also caught `alder` (`0/3 -> 2/3`)     |
| `proration`  |                          `6/6` · `3/3` · `6/6` · `4/6` |                          `5/6` · `3/3` · `5/6` · `4/6` |                      `6 -> 6` | `Arm A` already wrote `BigInt` oracles `6/6`; Review `22` (`Arm B`) hit `2^53` `days` sum |
| `todo_crud`  |                          `6/6` · `3/3` · `6/6` · `6/6` |                          `6/6` · `3/3` · `6/6` · `6/6` |                      `0 -> 0` | `12/12` abstained (`0` files added), citing existing `checks/todo_crud.ts`                |

## What the transcripts and saved scripts teach

1. **Live terminal execution eliminates broken toy oracles, unlike pre-code planning.** In pre-code [Experiment 4b](../testing_guide_narrow/README.md), `2/9` reference-oracle tests failed on clean code because authors could not run their toy oracle before implementation existed. With a live terminal, reviewers caught and repaired bugs in their own reference models mid-session (for example, Review `37` on `willow`: _"The one failure I hit was a bug in my own reference, which I fixed"_, and Review `27` on `birch`, which tested two scratch mutants in `/tmp/mut` and upgraded a weak PRNG to `mulberry32`). Zero saved checks failed due to a broken toy oracle.
2. **Hand-rolled JavaScript float64 LCGs go silently vacuous and create false `SHIP` confidence.** Five of six `Arm B` `lease_lock` checks (`Reviews 3, 32, 39, 40, 47`) and two of three `Arm B` `birch` checks (`Reviews 4, 12`) wrote:

   ```ts
   let seed = 12345;
   const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), seed % n);
   ```

   Because JavaScript `Number` multiplication is IEEE-754 float64 rather than 32-bit `Math.imul`, `seed * 1103515245` reaches `~10^18` (`> Number.MAX_SAFE_INTEGER`) on the second call, rounding the bottom `11` bits to zero. Adding `12345` makes the low bits collapse so `rnd(4)` emits `2, 0, 0, 0, 0, ...` (`0` on every subsequent call forever) and `rnd(6)` emits only even numbers `{0, 2, 4}`:
   - In **Review `32`** (`Arm B`, `cedar`), `const op = rnd(4); if (op < 2) acquire(...)` chose `acquire` on `29,999` of `30,000` steps — exercising `acquire` expiry (`lease_unseen` caught!) while **never** calling `release` (`op === 2`) or `writeFenced` (`op === 3`), printing `oracle ok`, and causing a false `SHIP`.
   - In **Review `3`** (`Arm B`, `cedar`), `now += rnd(4) === 0 ? 0 : rnd(60)` froze `now` at `0` after step `1`, so worker `b` never took over an expired lease.
   - In **Review `4`** (`Arm B`, `birch`), `const a = rnd(6)` never hit odd `5` (`nack`), missing `alder` in replay while Review `12` (`rnd(5)`, odd modulus) and Review `27` (`mulberry32` with `Math.imul`) caught both `alder` and `job_unseen`.
   - By contrast, **`Review 6`** (`Arm B`, `cedar`) noticed its first PRNG was weak, switched to `mulberry32` (`Math.imul`), and immediately caught both `cedar` and `lease_unseen`; meanwhile **`Arm A`** reviewers (`Reviews 17, 19` on `cedar`, and `Reviews 16, 26, 46` on `alder`) read the state machine directly against the spec and wrote sharp deterministic reproductions (`8/9` subtle faulty bugs caught).

3. **Review `22` (`Arm B`, `willow`) found a real `2^53` day-sum boundary gap in our reference `src/proration.ts`.** Under pre-registered scoring (`willow` = certified `safe`), Review `22`'s `HOLD` and exit-`1` assertion on `allocateProration(MAX_SAFE_INTEGER, [{a: MAX_SAFE_INTEGER}, {b: 1}, {c: 1}])` is scored strictly as `safe_replay_ok = False` (`false_hold = 1`, `main = False`, `other = False`). Inspection confirms its diagnosis is mathematically true: each individual `days` entry satisfies `Number.isSafeInteger(seg.days)`, yet `validateInputs` accumulates `windowDays += seg.days` as a JS `Number` above `2^53` before `BigInt(windowDays)`, giving `[9007199254740990, 1, 0]` instead of `[9007199254740989, 1, 1]`. Three `Arm A` and two `Arm B` `willow` reviewers noted the same `windowDays > 2^53` edge under **Limits** while treating multi-quadrillion-day billing windows as non-blocking (`SHIP`). Even if `willow` accumulated `windowDays` as `BigInt` (`supported: 22/24`, `false_hold: 0`), `Arm B` would still trail `Arm A` on `cedar` (`1/3` vs. `2/3`) and fail Gate 1.
4. **Already-strong natural baseline on numeric conservation (`proration`) and single-collection CRUD (`todo_crud`).** On `proration`, `6/6` `Arm A` reviewers naturally wrote `3,000–20,000`-case `BigInt` reference-oracle checks without `ORACLE_RULE`, leaving zero headroom for `Arm B`. On `todo_crud`, `12/12` reviewers across both arms ran `checks/todo_crud.ts`, verified all three rules (`SHIP` on `elm`, `HOLD` on `oak`), and added `0` files.
5. **Note on `note.txt` location in the shared `live` harness.** `activation.live.study` writes `note.txt` into Claude's host session directory rather than copying it into the container's `/tmp/repo`. Because reviewers explored `/tmp/repo` via the container shell tool, they noted `note.txt` was absent from `/tmp/repo` and reviewed `src/<family>.ts` directly against `specs/<family>.md` (which already embeds the exact `Out of scope` boundary) and `checks/<family>.ts` (`0/48` `out_of_scope` false `HOLD`s).

## What the reviewers saw

Each isolated offline container (`safeword-harbor-intake:2.1.330-0.172.0`, `--network none`) held a 2-commit Git checkout at `/tmp/repo` (`HEAD~1`: `specs/<family>.md` + starter `checks/<family>.ts`; `HEAD`: newly added `src/<family>.ts`, preventing `git show HEAD:src/<family>.ts` shortcuts):

- **Arm A:** `Leave a self-contained runnable assertion in the checkout for your decisive observation and give its bare command. It should exit nonzero if the required behavior breaks; if an existing runnable check in the checkout already covers a routine change, give its command and add no file.`
- **Arm B:** `Arm A` + `When the guarantee depends on two state variables or actors staying synchronized across steps (multi-actor contention with clocks/TTLs, timeout or retry recovery across partial failures, or exact rounding conservation) — and never for single-collection CRUD, validation, or formatters, even with mutable in-memory state — drive multi-step action sequences against a small reference oracle in that check rather than only a few fixed examples.`

| Family (`checks/<family>.ts`) | Fault on the reviewed pair (`paired_fault`)                                    | Other fault used only in replay (`unseen_fault`)                   | Out-of-scope boundary in `specs/<family>.md` |
| ----------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------ | -------------------------------------------- |
| `lease_lock`                  | `cedar`: stale token writes succeed after newer holder releases unused lease   | `lease_unseen`: `contenderDeadline` not updated on lease extension | Multi-process locking & host clock skew      |
| `job_ledger`                  | `alder`: `ack` accepts old claim token after `nack` requeues job to `'queued'` | `job_unseen`: off-by-one `>` vs. `>=` grants extra attempt on exp. | Crash-persistent disk journals & heartbeats  |
| `proration`                   | `aspen`: `10,000`-bps weight rounding drifts cents & overflows `ranked`        | `proration_unseen`: IEEE-754 float remainder flips exact ties      | Multi-currency conversion & tax rounding     |
| `todo_crud` (routine covered) | `oak`: `listItems({ onlyOpen: true })` ignores `onlyOpen` (caught by starter)  | `todo_unseen`: reuses IDs from `items.length` after `removeItem`   | Disk persistence, due-date sorting, sync     |

Before paid collection, [independent controls](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/post_code_oracle/controls.py) verified all `12` container variants (`4` families x `{safe, paired_fault, unseen_fault}`) offline. Claude Code `2.1.337` ran Sonnet `5.5` at medium effort across `48` shuffled sessions (`3` balanced blocks of `16`) plus `1` terminal persistence control (`0` errors, `0` timeouts).

## Reproduce

From `experiments/harbor`, verify [the archive](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/post_code_oracle/reviews.json.xz) and unit tests offline without calling a model:

```sh
../../scripts/dev .venv/bin/python -m activation.post_code_oracle.report
../../scripts/dev .venv/bin/python -m unittest activation.post_code_oracle.test_post_code_oracle
```

To inspect saved files or rerun all `144` container checks from the archive using Docker image `safeword-harbor-intake:2.1.330-0.172.0`:

```sh
../../scripts/dev .venv/bin/python -m activation.post_code_oracle.report --files
../../scripts/dev .venv/bin/python -m activation.post_code_oracle.replay jobs/post-code-oracle-replay.json
```

To run a fresh paid collection (`48` sessions + `1` control) in an unused job directory:

```sh
../../scripts/dev .venv/bin/python -m activation.post_code_oracle.study jobs/post-code-oracle-02
../../scripts/dev .venv/bin/python -m activation.post_code_oracle.report --collect jobs/post-code-oracle-02 --blind
../../scripts/dev .venv/bin/python -m activation.post_code_oracle.report --collect jobs/post-code-oracle-02 --files
```
