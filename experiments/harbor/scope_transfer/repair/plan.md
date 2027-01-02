# Can we repair a test without changing which mistakes the suite detects?

Freeze the existing standalone guide and append one repair section. Use the exact previously selected suites as inputs. Keep the guide author blind to new challenge contents until the guide is frozen.

- Include every suite with an invalid clean example from the archived standalone Safeword run, the rule-mapping Safeword run and the laundry comparison. Replay the complete archives. Leave suites with no invalid cases untouched.
- Add three independently prepared, previously unseen suites. Include a runnable disagreement as a control.
- Supply one frozen suite, its public contract and the indices of invalid cases to each repair session. Supply no hidden variants, reference repairs or expected fault counts. Request the full suite in the original order. Run three fresh sessions per affected suite, no retries. Use the same model and effort as earlier.
- Record every proposed change. Reject a response that changes a runnable example, changes the number of cases or leaves any invalid case. Verify preservation before accepting a result. Score only tests that pass clean and fail on the faulty version. Count a disagreement separately from an invalid test.

Adopt the scoped repair guidance if each rejected example has a valid repair preserving its purpose in at least two of three attempts, all runnable tests remain unchanged, every originally detected fault remains detected, the known wrong expectation survives and no clean failures are added. Report misses and incomplete attempts. A paired repair experiment assesses correction after selection. It cannot measure whether adding prose changes initial selection.
