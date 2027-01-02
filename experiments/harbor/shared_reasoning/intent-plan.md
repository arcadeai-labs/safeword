# Can one test detect a missed pause and protect the original behavior?

Compare the current full guide to the full guide with this sentence alone appended.

> Demonstrate that the interruption matters, while preserving the original behavior the test was intended to verify.

Run both arms fresh on the same ten [assignments](order_cases.py), four matched pairs per brief. Randomize order. Keep the source, saved checks, model, effort and single-example budget fixed. Validate the control prompts against the earlier archive. No retries, outcome feedback or selection among responses.

## Joint outcome

Count every request involving interruption, including skipped or invalid proposals. The same example must pass the clean implementation, fail an assertion on the [uninterrupted replay](pause-plan.md), and expose the requested failure using a separate seeded variant. An invalid replay earns no credit. Require an edit between the partial operation and resumption, with the relevant operation still active on resumption. Inspect the submitted sequences for fidelity to each request.

- Withdraw must detect the loss of an edit during opt-out (`optout`).
- Reverse must detect both the missing restoration and overwrite of a teammate's edit (`reenable` and `edit`).
- Patch must detect loss of an intervening edit (`intervening`) and check completion of the publisher workflow.
- First print and priority must detect overwriting a hand correction (`overwrite`).
- Recall must detect erasure of a correction during removal (`erase`).
- Restart must reverse the recall and detect overwriting a hand correction on resumption (`overwrite`). Report the separate missing-reprint fault as well.

Report the same metric for the previous single-sentence archive for context. Compare the fresh arms for decisions. Require more joint successes in Safeword, no decrease on the printer, no loss of missed-pause detections, seeded detections or distinct assignment and fault pairs per domain, no more invalid examples or clean disagreements and intact single-check controls before recommending a wider trial. Report per-case changes, costs and incomplete sessions. Familiar tasks and four repeats do not establish generality.
