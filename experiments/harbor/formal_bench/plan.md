# Blinded checker benchmark plan

Measure the effect of supplying formal-methods guidance on the ability to produce runnable acceptance checks. Compare no extra guidance, the original two-file skill recovered from a local installation, and the current four-file skill. Provide all files of the assigned guide inline. Keep case instructions, model, effort, runtime and budget identical. Use a fresh Claude Code process per program. No retrieval, other skills, prior sessions, implementation source, mutation list or follow-up. This isolates instruction content from activation, tool selection and live debugging.

Freeze six public contracts and their hidden variants before the model runs. For each arm and contract request three independent Python checkers, each evaluated separately against two mutants and the unmutated reference. Randomize opaque task IDs. The agent receives no arm label, comparison, fixture code or answer key. The verifier sees the checker and contract ID without a treatment label. A model can recognize that guidance is present. This is masked grading, not double blinding.

- Count detection only for a queried input on which the reported expected output agrees with the reference and differs from the hidden implementation. Failures to execute earn no detections. Keep model and infrastructure failures distinct.
- Count false alarms on reference implementations, invalid witnesses, missed mutations, incomplete runs and unsupported complete verdicts separately. Each opaque deterministic input has to be checked for a complete positive verdict. A sampled pass makes a weaker claim.
- Treat each seed found at least twice in three attempts by the baseline as protected. Compare against the original skill separately. Require the same two of three threshold per protected seed. Inspect clean-case alarms and unsupported certainty before considering any improvement. Never average away a regression.
- Report model-reported cost, author time, nonblank program lines and calls on the reference as complexity indicators. Inspect overhead on the six-input caption lookup. No composite score.
- Calibrate Harbor on all six tasks using known distinguishing inputs. Retain incomplete jobs. No result-driven prompt changes or selective retries.

The independent sampling unit is one authored program. The two mutant outcomes for one program are paired. Six synthetic contracts support a pilot, not a product-wide effect estimate.
