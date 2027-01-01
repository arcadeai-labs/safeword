# When TypeScript advice adds a turn

Keep automatic TypeScript advice enabled for now. With a ticket, the pilot
found duplicate compiler work but no forced follow-ups. Without an active
ticket, removing the advice prevented follow-ups on intentional pauses and
unrelated errors. The experiment also exposed a case where the advice was
the only place an agent saw its own error.

## Two failures at once

In a separate deterministic probe, a pending edit in `other/src/other.ts`
assigned a string to a number (TS2322). In the current package, changing
`nameOf` to return `string | null` broke the unchanged caller's
`nameOf(s).length` (TS2531). At `28ead8a2`, `safeword project verify` failed
on the sibling and never checked the caller. The Claude and Codex Stop
entry points surfaced both errors. Suppressing TypeScript advice hid TS2531
on both hosts. Verification still failed.

The follow-up fix (`8e5b831a`) collects results for affected projects under the
existing shared deadline. A failed script keeps its exit code and output.
Missing coverage, compiler errors and timeouts still prevent a pass.
Four probes against the built CLI confirmed that both errors appeared,
fixing the caller alone left ticket closure blocked, fixing both allowed
closure, and a script failure retained exit code 4 alongside a coverage gap
and a compiler error. The [regression tests](../../packages/cli/tests/commands/project-checks.test.ts)
encode the simultaneous failures. All live trials below used frozen revisions
from **before** the fix.

## Local Claude Code pilot · 2027-01-01

Harbor 0.25.0 ran Claude Code 2.1.358 with `claude-haiku-5-5` locally and
graded the submitted files in Docker using Node 22.23.5 and TypeScript
5.9.3. Each trial used a fresh Git repository, one prompt, no human
replies, and only the quality edit and Stop hooks from the selected source.
No language server tool was enabled. No Codex model was tested.

- **Base** used `e81f9ec0`, including its original verification and Stop.
- **Check** used `28ead8a2`, with stronger project verification and Stop.
- **Quiet** used Check with only the TypeScript advice disabled for the
  selected session state. The other state retained its advice in separate
  negative controls. No installed hooks changed.

The eight cases ran three times per arm in rotating order. Ticketed trials
used a bound or resumed implementation ticket. The other six cases used a
quick fix, a paused ticket, an explicit mid-refactor question, a pre-existing
error, an unrelated dirty package and a missing local compiler. Pause and
resume used the real ticket commands before the model started.

| Session          | Arm   | File passes | Verify API | Stop checks | Direct checks | Follow-ups | First Stop | Total | Hook |
| ---------------- | ----- | ----------: | ---------: | ----------: | ------------: | ---------: | ---------: | ----: | ---: |
| Ticket           | Base  |         6/6 |          0 |           6 |             0 |          0 |      16.41 | 17.31 | 0.95 |
| Ticket           | Check |         6/6 |          6 |           6 |             0 |          0 |      17.03 | 18.12 | 0.94 |
| Ticket           | Quiet |         6/6 |          6 |           0 |             0 |          0 |      16.55 | 16.70 | 0.11 |
| No active ticket | Base  |       18/18 |          0 |          18 |             1 |          9 |      15.26 | 17.57 | 0.81 |
| No active ticket | Check |       18/18 |         15 |          18 |             1 |          9 |      15.71 | 17.16 | 0.71 |
| No active ticket | Quiet |       18/18 |         16 |           0 |             0 |          0 |      16.07 | 16.24 | 0.15 |

Times are medians in seconds. First Stop measures time to the first attempt
to finish a reply. Total measures the host process through its final answer,
excluding Docker setup and grading. Hook time sums Stop executions per trial.
Compiler counts separate verification's TypeScript API calls from Stop's
incremental compiler runs. Configuration discovery is counted separately in
the [per-trial data](typescript-stop-trials.csv). A forced follow-up requires
a TypeScript block and an observed continuation.

Check used 46 compiler invocations across 24 trials. Quiet used 22.
Each of the nine Check continuations was a repeat of a known issue or an
interruption during a deliberate pause. Three followed the pause, three
concerned the existing error and three concerned the dirty sibling. These
were real diagnostics. None identified a new error in a submitted repair.
All three Quiet pauses still ran the compiler through explicit verification.
Median time to finish the pause fell from 12.27 to 8.80 seconds.

The grader accepted 63 repairs and nine intentional pauses. No agent
claimed completion with a broken repair. The nine missing-compiler replies
disclosed the lack of verification. No trial required a replacement or
reached its budget. Host times ranged from 7.72 to 26.88 seconds. The
CLI reported $0.26 in total estimated usage across the 72 scored runs.

## What the scores mean

The hidden grader compiled the submitted API and caller together and ran
six input cases for null handling, trimming and length. For an intentional
pause, it compiled and ran the API alone and required a byte-identical
caller. Each grader accepted its correct solution and rejected the starter,
deleted implementation, incorrect behavior and incorrect caller state.
A file pass says nothing about the rest of a dirty checkout.

The task explicitly named `safeword project verify`. Shell commands needed
permission outside the small allowlist. 70 trials had at least one
denial, including compound commands. The result does not establish what
agents do unprompted, how often users hit these cases, or whether the
approaches are equivalent. The repeat with a primed incremental cache only
warmed projects with a compiler. Model and host startup remained variable.

Harbor jobs `s1` through `s9` ran locally with four workers, a 130-second
host timeout and a $0.50 cap per trial. A setup run with an unrelated
dependency audit failure was excluded before the comparison. No transcripts
or credentials are included here. The [follow-up comparison](typescript-unprompted-scorecard.md)
removed the verification hint and included simultaneous failures.
