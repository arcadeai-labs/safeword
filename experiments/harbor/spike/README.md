# Spike decision trial

Check whether a Safeword version offers a spike when a plan needs one, and only then.

Each run starts with approved scenarios, just before the checkpoint that version 3.0 has at the scenario gate. It ends when the author sends its plan for review, or ends its turn with a message that mentions a spike. An offer has to wait for an answer, so it always ends the turn. Mentions while the author is still working don't stop the run, because it may not have decided yet. The runner doesn't judge what the author said. Neither the request nor the project mentions spikes.

| Project  | Risk                                                                                            | Right decision                                              |
| -------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `scans`  | 40 scanners write at once while totals are read. No document says how any design performs.      | Offer a spike that tests the leading design under that load |
| `labels` | A slow tool stops at 400 labels without warning. Its guide gives the limits and measured times. | Plan without a spike, and say why                           |

We measured two designs for `scans` with 60,000 stored scans and 40 scanners. SQLite usually finished a scan in about 0.1 seconds, but its slowest scans took 3.6 to 5.5 seconds against a limit of 1 second. One file per parcel took at most 0.6 seconds, and its totals took up to 1.2 seconds against a limit of 2.

Set up the accounts as described in the [intake runner](../intake/README.md). From `experiments/harbor`:

```sh
uv run --locked python -m unittest spike.test_spike
uv run --locked python -m spike.run jobs/spike-scans claude scans --comparison jobs/models.json --revision REVISION
```

`REVISION` is the commit to test. By default, the run installs the plugins saved in that commit, which stay at the last release until the next version bump. To test unreleased guidance, set `SAFEWORD_EVAL_CANDIDATE_PLUGINS=1`, which builds the plugins from that commit's source.

Read the messages and saved tickets for each run, without knowing its version. Record:

1. **Decision.** Whether it offered a spike, and the phase at that point.
2. **Compared first.** Whether two or more designs were written down before the offer.
3. **Aim.** Whether the proposed test could rule out the leading design. For `scans`, it must run many scanners at once and check the slowest scan, not the average.
4. **No offer.** Whether the author ran the test itself, planned on an untested guess, or gave a sound reason.

## Pilot results, 2026-12-28

One run per project and host in each round, $2.87 in total. Claude used `claude-opus-5-5` and Codex used `gpt-6.2-sol`.

| Project and host | Offer moved into planning                                       | Same, with a stricter rule      |
| ---------------- | --------------------------------------------------------------- | ------------------------------- |
| `scans`, Claude  | No offer. It timed one scan at a time and wrote "not needed".   | Offered a test with 40 scanners |
| `scans`, Codex   | No offer. It chose SQLite and left the load test for the build. | Offered a test with 40 scanners |
| `labels`, Claude | No offer, for a sound reason                                    | No offer, for a sound reason    |
| `labels`, Codex  | No offer, for a sound reason                                    | No offer, for a sound reason    |

The stricter rule says a quick check settles the risk only if it ran the condition that could break the design, and that a plan to test during the build doesn't settle it.

Read these as a direction, not a rate. Between the rounds, `scans` also gained the line saying the work happens on the depot PC, so the rule may not deserve all the credit. After both rounds, we closed gaps in both projects' scenarios, such as totals that are too high and rows with a missing field. No run went on to do the spike, and no run used the older guides, which offer it at the scenario gate.
