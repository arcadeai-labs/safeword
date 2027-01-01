# Does writing the decisive comparison first help?

**Keep the evidence-first change in Figure It Out. Leave Scope Discovery at its previous shared version.** The local Arcade Reasoning 0.5.1 snapshot contains that combination. This was an exploratory follow-up to the [first comparison](README.md), with three attempts per case. The results describe one model on small, mostly familiar tasks.

## Figure It Out

A reminder to calculate before choosing still let the model write a verdict and then contradict it. The second revision changes what readers see. When a rule decides the outcome, the opening line shows the decisive comparison. A single recommendation follows. Judgment calls still open with the recommendation.

| Format and scoring                             | Shared 0.5.0 |   Reminder | Evidence first |
| ---------------------------------------------- | -----------: | ---------: | -------------: |
| Prose, first recommendation                    |        16/24 |      16/24 |          24/24 |
| JSON schema lists choice first, selected field |        15/24 |      19/24 |          17/24 |
| JSON schema lists reply first, selected field  |        17/24 | Unmeasured |          24/24 |

The first two rows combine the original 18 decisions with six new decisions. In the new pair, an approved rule cancels a run when **more than** 2.5% of 800 batches miss a cutoff. Exactly 20 misses allow the run to continue. A twenty-first miss requires cancellation. Both the evidence-first and reminder variants saw the same prompts. The reminder was the first variant tested. The evidence-first revision and schema comparison came after inspecting those answers.

For prose, score the first explicit recommendation. The first two versions led with a choice. The last opens with evidence that can name both options, so the scorer reads the first bold recommendation and skips calculation labels. For JSON, score the selected field even when the text corrects it. Both schema orders used the same prompt and required the same fields. Only their order in the schema's properties and required list changed. Trials ran separately. This tests a schema choice on this harness and cannot guarantee generation order on other clients.

**A correct field can still come with misleading prose.** In two reply-first trials, the initial calculation said 1,990 out of 2,000 was 99.0%. Both corrected it to 99.5% and selected Ship. On the same guide with choice first, all three answers at that boundary still selected Hold. For automated release gates, compute the comparison in code.

In prose the retained guide ended all 24 answers with a usable handoff and kept 18 within the 150-word limit. In reply-first JSON it kept 21 within the limit but placed two handoffs mid-paragraph, where the re-entry hook misses them. The prior guide had 24 usable handoffs in that format.

## Scope Discovery

The trial asked authors to make two competing rules active simultaneously, isolate them from other safeguards and change one condition to reverse the outcome.

| Fault detections        | Shared 0.5.0 | Trial |
| ----------------------- | -----------: | ----: |
| Safeword reconciliation |        47/54 | 38/54 |
| Museum                  |        27/39 | 32/39 |
| Laundry                 |        29/39 | 29/39 |
| New fare rules          |        11/12 | 10/12 |

The trial caught the temporary-room conflict and wool-specific limit in all three repeats each, up from zero and one. It also missed the Safeword path precedence fault every time and caught the nested override just once. Safeword disagreements on the clean build rose from seven to ten, with two additional invalid examples. One exceeded the command budget and one asserted absence before the first operation. Two laundry examples also failed on clean code.

The new fare task allowed four tests. The grader checks whether a correct example distinguishes festival pricing from free child travel, student from festival pricing, local from student pricing and a missing local discount. One earlier example failed on the clean fare rule. All 12 trial examples passed. This task was written for this follow-up and was not independently blinded.

## Verification

The [follow-up archive](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/followup.json.gz) holds 204 new sessions with estimated CLI usage of $3.60. The [original archive](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/shared_reasoning/evidence.json.gz) supplies the earlier scores on familiar tasks. Both use Claude Code 2.1.337 with Sonnet 5.5 at medium effort. There were no model retries. Scope tasks used the existing Harbor authors with a local adapter, the frozen public briefs, the same controlled reads, and local grading. Decision tasks used fresh CLI sessions and supplied evidence. The archive omits raw logs and substitutes `[owner]` for a personal name in replies.

From `experiments/harbor`, run the following using the [original prerequisites](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/RUN.md). The rebuild option also recompiles the pinned Safeword engines and verifies 390 scenario executions. Neither command calls a model.

```sh
.venv/bin/python -m shared_reasoning.followup
../../scripts/dev .venv/bin/python -m shared_reasoning.followup --rebuild
```
