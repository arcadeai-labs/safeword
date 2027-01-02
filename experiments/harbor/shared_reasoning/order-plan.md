# Does repeating action-order guidance improve the full guide?

Compare the archived 1,201-word guide with exactly two sentences from the [short prompt](short-plan.md) appended at the end. The full guide already discusses action order, setup writes and missed boundaries. This tests an explicit reminder and fallback at the end of the guide, including the effect of its position.

> Trace the actual starting state and action order in the source, including unrelated work that could happen first. If an intermediate state is uncertain, choose a setup that establishes it or check a guaranteed outcome.

Use five new Safeword assignments on the familiar pinned engine and five new sign printer assignments with an unfamiliar planner. Each group contains one single-check control. Freeze a passing example per assignment. Run four independent pairs per assignment, randomize order, and give each reviewer the same source, brief, budget of one additional example, model and effort. Grade only after collection. No generated code, grader feedback, selection among responses or retries.

Count clean disagreements, invalid cases, scope violations, extra abstentions and additional detections per domain. A detection requires passing the reference and failing a variant the saved example missed. Count each variant once per review. Report per-variant coverage, matched wins, ties and losses, and the number of distinct assignment and fault pairs. Report whether a proposed test actually exercises the requested interruption. Inspect disagreements and omissions separately. Record session costs and incomplete trials.

Consider adoption only if the reminder reduces total clean disagreements, increases none in either domain, preserves each domain's detection count and every previously detected assignment and fault pair, respects all controls, and adds no invalid checks or loss of requested interruption coverage. If the baseline already makes no mistakes the study cannot show a reduction. Treat small differences as exploratory.

## Collection correction before grading

Prompt validation halted the first collection before any scoring. Removing an unused import while the harness was running shifted the source line numbers used by Python's source inspection. Seventeen printer prompts contained only the planner's first body line. Preserve all 40 initial printer responses separately and exclude that entire block, regardless of output. Freeze the planner text at module load and prepare all prompts before launching sessions. Repeat the complete printer block with the same random order and the same conditions. Keep all 40 unaffected Safeword responses. Report both costs.
