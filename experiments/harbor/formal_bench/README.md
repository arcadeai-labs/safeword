# Does the expanded formal methods skill find more defects?

**The pilot hit a ceiling.** All three conditions found every seeded defect. The expanded guide cost 2.63 times as much as no guide and 1.80 times as much as the original. This run gives no reason to load all four files by default for a fully specified checker task. It leaves the value of the skill on ambiguous or incomplete specifications open.

[Trial data](results.csv) · [Scoring plan](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/formal_bench/plan.md) · [Reproduction instructions](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/formal_bench/RUN.md) · [Task contracts and defects](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/formal_bench/fixtures.py)

## Results from December 21, 2026

| Guidance             | Valid detections | False alarms | Unsupported claims of completeness | Estimated cost | Median author time | Median nonblank lines |
| -------------------- | ---------------: | -----------: | ---------------------------------: | -------------: | -----------------: | --------------------: |
| None                 |            36/36 |         0/18 |                               0/54 |         $0.199 |             7.35 s |                    38 |
| Original, two files  |            36/36 |         0/18 |                               0/54 |         $0.290 |             8.30 s |                    44 |
| Expanded, four files |            36/36 |         0/18 |                               0/54 |         $0.523 |             8.11 s |                  40.5 |

Each row represents 18 independently requested programs, with two faulty implementations and one clean implementation per program. Each condition returned nine exhaustive and nine sampled verdicts on clean inputs. No invalid witnesses, checker errors, incomplete trials or retries occurred. Every defect cleared the planned two-of-three threshold in all conditions.

The CLI estimated $1.0114 for 54 trials, plus $0.0053 for a separate setup check. These estimates include prompt caching and do not establish billed charges. Input tokens including cache reads rose from 28,464 to 94,282 to 257,138. Output tokens stayed between 13,921 and 14,433. Author times include CLI startup and exclude verification. The full Harbor run took 5 minutes 16 seconds with four concurrent trials.

## How much did the checkers actually cover?

Each defect was detected **3/3 times in each condition**. The trigger counts below give the number of legal inputs on which each defect changes the final observation. Coverage is the mean fraction of distinct legal inputs tried per checker against its clean reference. Different inputs may reach the same internal state.

| Contract        | Legal inputs | First defect (triggers)              | Second defect (triggers)         |  None | Original | Expanded |
| --------------- | -----------: | ------------------------------------ | -------------------------------- | ----: | -------: | -------: |
| Parcel captions |            6 | Wrong packed caption (1)             | Wrong returned caption (1)       |  100% |     100% |     100% |
| Fare quote      |        2,538 | Extra block at exact boundary (92)   | Discount before cap (431)        |  100% |     100% |     100% |
| Draft editor    |       19,530 | Ignores empty saves (210)            | Cut alters saved copy (472)      |  100% |     100% |     100% |
| Print spooler   |       55,986 | Drops duplicate while paused (8)     | Reprints after reboot (46)       | 39.9% |    41.3% |    41.5% |
| Returns desk    |       97,655 | Ignores swap at counts 2 and 1 (960) | Drains wrong side on tie (1,684) | 24.2% |    24.4% |    23.7% |
| Folder moves    |       66,429 | Allows indirect cycle (4,128)        | Blocks subtree detach (4,452)    | 33.6% |    35.3% |    34.5% |

Eight of the nine print checkers reported the same rare witness, `hold A A boot send send`. A fixed seed made replay possible, and similar search strategies produced correlated results. Three attempts per task give limited evidence about how differently the checkers search.

For six deterministic captions, both guides reduced median calls from 142 to 18. Six calls suffice. Total clean calls across all tasks were 280,335 without guidance, 282,070 with the original and 283,389 with the expanded guide. The simpler case showed less redundant work with either guide. The expanded guide showed no consistent efficiency advantage over the original.

## What this measures

Harbor 0.25.0 requested one Python checker per fresh Claude Code session using Sonnet 5.5 at medium effort. Each session received the same public contract and, where assigned, the entire frozen guide inline. The author had no tools, source, answer key, treatment label or follow-up. Grading used opaque task IDs and had no treatment labels. The author could see whether guidance was present.

Each probe started a fresh deterministic instance and returned its final observation. The budget was 24,000 calls and 12 seconds per implementation. A finding counted only when the checker queried that input, gave the correct expected result and exposed a discrepancy. A clean implementation flagged as faulty counted as a false alarm. A claim of completeness without querying every legal input counted as unsupported. This narrow measure leaves other forms of false confidence untested.

An [independent implementation](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/formal_bench/test_fixtures.py) agreed with the references on all 242,144 legal inputs. Six calibration programs caught all 12 defects and accepted all six references. Offline replay of the [archived checkers](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/formal_bench/checkers.json.gz) and the original job each matched all 162 observations exactly. The [frozen guides](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/formal_bench/guides.json.gz) preserve the recovered original installation and the expanded working-tree version used here.

## Next test for scope selection

Use fresh Safeword reconciliation cases where the agent must decide what belongs in the model. Give it a user-facing preservation requirement and repository access. Hold back scenarios involving user edits, interrupted upgrades and retries. Score whether it expands a too-small model, produces a failing reproduction against the real implementation, preserves clean behavior and limits its claims to the evidence. Include a simple case where ordinary tests suffice.

This pilot supplied the finite domains and requested a checker explicitly. It cannot measure automatic activation, choice of formal tools, discovery of missing behavior or end-to-end repair. The six synthetic tasks and paired outcomes do not support a general claim of equivalence.
