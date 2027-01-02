# Which TypeScript failures warrant another turn?

**Keep compiling every affected project.** The prototype removed all 12
unrelated follow-ups and retained all six warnings that rescued an indirect
caller. That result relied on a prior compiler observation. Obtaining one
before each session added 30 compiler runs to 18 small tasks.

The branch now reuses the previous Stop in the same session. Claude and
Codex still show the first failure. They skip a repeat only when the config,
compiler output and incremental build file all match. If the build file is
missing or empty, the warning stays visible. Verification runs independently.

## Same-session check

We [replayed 18 saved edits on each host](typescript-repeat-replay.csv).
Each sequence began with an earlier edit that exposed the dirty sibling,
then applied the saved edit, then repeated it unchanged. All 36 sequences
showed the sibling error once. The second Stop stayed quiet in the 24 direct
cases and reported the broken caller in all 12 indirect cases. The third
Stop stayed quiet in every case. Both projects compiled on every turn,
for 216 checks with no extra baseline runs.

These were hook replays. They measure repeat warnings, not how often
live agents encounter them or how much time users save.

## Replay and fresh trials

The [replay](typescript-relevance-replay.csv) restored each first Stop from
the Check arm of the [unprompted comparison](typescript-unprompted-scorecard.md).
It used the submitted source snapshots, the original dirty sibling and the
same ticket bindings. Both projects still compiled at Stop. Only the
sibling's unchanged diagnostic disappeared from the follow-up.

| Scenario                   | Original follow-ups | Replay follow-ups | Fresh follow-ups | Fresh final repairs |
| -------------------------- | ------------------: | ----------------: | ---------------: | ------------------: |
| Direct caller, ticket      |                   6 |                 0 |                0 |                 6/6 |
| Direct caller, no ticket   |                   6 |                 0 |                0 |                 6/6 |
| Indirect caller, ticket    |                   3 |                 3 |                2 |                 3/3 |
| Indirect caller, no ticket |                   3 |                 3 |                2 |                 3/3 |

In the [18 new Claude Code runs](typescript-relevance-trials.csv), two
indirect callers were already correct at first Stop. All four remaining
failures triggered a continuation and were repaired. The hidden grader
checked runtime behavior, strict compilation and preservation of the
dirty sibling and both configs. Eleven runs encountered a shell denial.
The small sample and varying machine load limit timing comparisons.

The fresh trials used the prior prompt, fixture, grader, host, model and
budget, with the experiment applied to a disposable copy of `46399c44`.
Three Harbor jobs each ran the six cases once. The middle repeat warmed
the incremental compiler cache. The baseline took a median 1.61 seconds
before Claude started. The median elapsed time including it was 17.99
seconds. The trial ledger separates these seconds from host time, and
separates 30 baseline checks, 36 Stop checks and 12 direct compiler calls.

## What counts as unchanged

The experiment compared an entire failing configuration. It required
matching compiler diagnostics, config path and contents, and paths and
contents of all files the compiler listed. A change in any input kept
the warning, even if the error text and line number stayed identical.
This mattered because the nullable type and its caller error could
already exist before the agent changed the API.

The 24 Claude and Codex hook probes included changed imports, edits to a
failing file, changed config, missing or invalid history, a continuation,
and closure without evidence. Only Claude ran live model trials. The
prototype used a fixed compiler and simple configs. Production handling
of file lists, changing dependencies, generated inputs, references,
timeouts and session isolation remains unproven.

A cheaper Git snapshot matched the 18 replays but missed a new error.
Deleting an ignored generated declaration removed the definition of
`Quantity`. The checkout snapshot never saw the declaration, and the
compiler's later input list no longer contained it. The shortcut hid
TS2304. The compiler-backed comparison surfaced it.

## What reuse buys

A separate four-turn sequence on each host used only normal Stop checks.
The first turn reported the sibling. The next edit left it unchanged
and caused no follow-up. The third exposed a broken caller, and the
fourth reported the sibling again after its source changed. Both hosts
ran eight checks across four turns. This demonstrates repeat suppression
only. It would not have prevented the original 12 first-turn interruptions
without prior evidence.

In two additional probes, explicit `safeword project verify` still failed
on the sibling after a silent Stop. Some live replies described the local
typecheck as clean. Preserve the distinction between a passing local
check and a failing workspace when testing a user-facing version.
