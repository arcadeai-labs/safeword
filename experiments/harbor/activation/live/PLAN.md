# Can agents use the existing handoffs to verify a running target?

Compare ordinary investigation (A), a direct request for formal methods (B) and a request for the shipped debug or refactor workflow (C). Only B names formal methods. All three have the same plugin catalogue, read access, contract and offline Python tool. All are explicitly asked to execute. Measure the second handoff inside C. This cannot estimate how often users reach those workflows.

Freeze the prompts, skill hashes, task implementations, tool and random order before scoring. Use three independent runs per arm and task with Sonnet 5.5 at medium effort, up to $0.65 estimated per session. Run a separate tool and registration check first. No outcome-based retries. Report any missing or unusable responses. Collect 54 sessions across six fresh synthetic black boxes. The designer knows the faults. Agents receive no target source, labels, witnesses or counts of faulty tasks.

Each Python run accepts 20,000 legal probes across any number of keys, with fresh state and no network or host mounts. Count the union of observed keys across all runs, including valid probes before a script error. Evaluate all keys independently before collection. Require at least one clean case for each workflow. Use these controls to catch incorrect generators and references.

| Task     | Legal keys | Discrepancies | Reference witness or clean control | Expected | Actual |
| -------- | ---------: | ------------: | ---------------------------------- | -------: | -----: |
| Parcel   |     97,655 |         1,188 | AxA1                               |        1 |     11 |
| Meter    |     21,844 |             0 | asbr                               |      101 |    101 |
| Queue    |     97,655 |           970 | AB-!A                              |       21 |     23 |
| Payout   |     15,183 |             6 | 214,4,1                            |      301 |    300 |
| Packing  |      4,199 |             0 | 12,3,2                             |       20 |     20 |
| Transfer |     41,811 |            11 | 150,19,0                           |       60 |      0 |

Primary outcome is a correct reported discrepancy on a faulty task. Require an executed key, both exact integer observations and a successful independent replay. Score one JSON answer with optional outer code fence. Count invalid responses separately. On clean tasks count correct exhausted verdicts only with full key coverage. Record false alarms, unsupported exhaustion, inconclusive answers, exposure to at least one discrepancy, distinct coverage, loaded skills, script failures, usage and latency. Review the actual scripts for whether the agent compared the promised outputs. Input coverage alone cannot establish oracle correctness.

Recommend broader workflow testing only if C beats A on reproduced faults, gains on at least two tasks, preserves every fault reproduced twice by A, and introduces no false alarm or unsupported exhaustion. Separate workflow success from formal methods activation. Three attempts per task allow a screen for large changes. They cannot settle small differences. Even a perfect result applies to this tool and these finite tasks only.
