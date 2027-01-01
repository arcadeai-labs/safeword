# Do agents choose scope discovery and formal methods on their own?

**On these short requests, Claude Code never loaded either skill unprompted.** Explicit requests produced the exact intended set on all 18 positive trials. All three groups solved all 24 engineering questions under the [frozen rubric](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/PLAN.md). The pilot detected a routing difference but could not measure a benefit from loading the skills.

Keep the shipped skills unchanged. Hold the 216-session extension. First find harder, executable tasks where ordinary work misses a consequential case and an explicit invocation helps. Then test whether the project handbook or a workflow reminder closes that gap without adding overhead to routine changes.

The [executable follow-up](execution/README.md) found a gain on calibration tasks. All three approaches then caught 26 of 42 fault opportunities on fresh requests. The full handbook elicited no spontaneous skill calls.

The [interactive Python trial](live/README.md) tested the existing debug and refactor handoffs. All 18 workflow requests loaded the named skill. None then invoked formal methods. Ordinary investigation and direct formal methods each reproduced all 12 fault opportunities.

Later trials tested [optional fixture use](choice/README.md), [checks built from source](unaided/README.md) and [asking for a runnable assertion](assertions/README.md). The [cross-study findings](../reasoning-findings.md) summarize what to keep and what to test next.

## Results

| Metric                                                 | Targets absent | Available automatically | Explicit instructions |
| ------------------------------------------------------ | -------------: | ----------------------: | --------------------: |
| Exact set on requests assigned at least one skill      |            N/A |                    0/18 |                 18/18 |
| Scope discovery loaded and requested reasoning visible |            N/A |                    0/12 |                 12/12 |
| Formal methods loaded and requested reasoning visible  |            N/A |                    0/12 |                 12/12 |
| Both loaded when assigned                              |            N/A |                     0/6 |                   6/6 |
| Unwanted target use on routine work                    |            N/A |                     0/6 |                   0/6 |
| Reasoning or requested edit demonstrated               |          24/24 |                   24/24 |                 24/24 |
| Correct engineering result                             |          24/24 |                   24/24 |                 24/24 |
| Unsupported exhaustive claims                          |              0 |                       0 |                     0 |
| Median seconds per session                             |           5.20 |                    5.17 |                  5.52 |
| Estimated CLI usage                                    |        $0.5953 |                 $0.6112 |               $0.9304 |

Each target was absent from all 12 unassigned trials per group. No task lost an engineering success. The automatic condition missed the planned 17/18 exact and 5/6 dual thresholds. Every target load in the explicit group came before reading the case file. All unprompted sessions read only the note, including the publishing task where timing emerged on inspection. We observed no direct skill file reads, other skill calls, failed tools, permission denials or incomplete sessions. No sessions were retried.

## What the pilot established

The [eight assignments](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/cases.py) covered a retry typo, duplicate delivery, a parameter rename, an approval refactor, an expiry boundary, expiry arithmetic, CSV output and a stale invoice snapshot. Each ran three times per condition in fresh temporary workspaces. Total estimated CLI usage was $2.14 for the 72 scored sessions. Controls and exploratory checks are separate.

Claude Code 2.1.337 with Sonnet 5.5 at medium effort reported 17 Safeword entries in the startup skills list with the targets and 15 without them. Calibration loaded both skills and read the correct note. We checked matching tool results and confirmed all 24 explicit target launches included the corresponding skill body in the local transcript. In a [separate visibility check](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/visibility.json) after scoring, a fresh session quoted both descriptions without tools. Its comparison session recognized neither target. This supports visibility under the tested configuration. It cannot establish why the model skipped the skills or what any particular session attended to.

The [archive](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/activation/evidence.json.gz) includes the frozen plan, collector, tasks, skill file digests, randomized order, registration controls, answers, compact tool traces, manual marks and usage. The collector and plan were reformatted after freezing. The original versions remain in the archive. Raw session logs stay in the ignored job directory.

I scored shuffled answers with the condition and trace hidden, using the planned content criteria. This was one review, without independent adjudication. Every answer earned both points. A correct counterexample or hand derivation sufficed. All dual answers named both the missing case and the violating sequence. For CSV, a proposed assertion on the corrected total in the output file counted. No implementation ran in the agent sessions. Local tests separately check the arithmetic and predicate domains, corrected warnings and syntax trees of the renamed functions.

**Instruction following was weaker.** The engineering rubric did not grade brevity or surrounding commentary. As an additional diagnostic, 48/72 answers exceeded 75 whitespace-separated words, including 15 absent, 15 automatic and 18 explicit. All nine rename answers included extra prose despite the request for the function alone. The content score does not imply perfect instruction following or validate incidental advice.

## Limits and next test

The deliberately small fixtures left no room to improve engineering scores. Correct direct reasoning may be appropriate. Zero loads here cannot establish that routing is broken across Safeword. The harness used the checkout's Claude plugin skills in restricted read-only sessions without project instructions, hooks or runtime. Three shell-enabled skills were omitted. No inference about installed Codex, Cursor or OpenCode follows.

For the next screen, hide meaningful failures behind overlapping safeguards, a durable pause or stale state. Ask for runnable changes and use a hidden verifier. Check whether a baseline misses the failure while an explicitly guided session catches it. Keep calibration tasks separate from fresh evaluation tasks. Compare native discovery with the ordinary Safeword handbook only once those controls discriminate.

## Replay

From `experiments/harbor` with the [local setup](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/reconcile_bench/RUN.md), these commands require no model calls.

```sh
../../scripts/dev .venv/bin/python -m activation.report
../../scripts/dev .venv/bin/python -m unittest activation.test_activation
```

In the report, S and F denote successful scope discovery and formal methods calls. The three bits after the slash record application, correct result and overclaim. A mark of 110 earns both points without an overclaim.

For a new paid run with the current local Claude authorization and checkout, choose an unused job directory. The first command makes two control calls and 72 trial calls. The second prints shuffled answers without conditions. Save a JSON object mapping each printed numeric ID as a string to its three-bit mark before running the third command. It writes a new archive under the job directory.

```sh
../../scripts/dev .venv/bin/python -m activation.run jobs/activation-02
../../scripts/dev .venv/bin/python -m activation.report --job jobs/activation-02
../../scripts/dev .venv/bin/python -m activation.report --job jobs/activation-02 --marks jobs/activation-02/marks.json
```
