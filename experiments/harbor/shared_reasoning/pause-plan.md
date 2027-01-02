# Can a test tell whether an interruption actually occurred?

Use the [action-order assignments](order_cases.py) again. Run both arms fresh with four matched pairs per assignment in randomized order. Compare the shipped guide with the same guide followed by this sentence alone.

> When interruption matters, demonstrate that the test would notice if the operation ran straight through.

Keep the ten briefs, saved checks, source, model, effort and one-example budget fixed. Collect all 80 responses before grading. No author sees the variants, paired answers or outcomes. Check prompt hashes against the previous control. Do not retry or select responses.

## Primary outcome

Count detections of a missed pause among **all** 12 Safeword and 16 printer requests for interruption coverage per arm. The proposed example must pass cleanly and fail an assertion when its first partial operation is replaced with a complete one. Leave all other steps and expectations untouched. Missing pauses, abstentions, invalid replays and clean failures score zero. Report passing pause tests and paired wins, ties and losses separately. Inspect whether the test still exercises the requested edit and retry.

## Guardrails

Use the original [fault scoring](order-plan.md) separately from this new outcome. Require more missed pauses detected in Safeword, no reduction in printer pause detections and no loss of seeded detections or distinct assignment and fault pairs within either domain. Require no additional clean disagreements, invalid examples, skipped requested pauses or control expansions. Report costs and incomplete sessions. Use the previous results as context only. The briefs are familiar and four repeats cannot establish generality. Passing these checks supports trying the instruction on fresh work.
