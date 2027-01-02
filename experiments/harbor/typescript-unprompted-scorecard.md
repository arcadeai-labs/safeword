# TypeScript repairs without a verification prompt

**Keep automatic checking for both session states.** With an indirect
caller, six of six repairs passed with advice and one of six without it.
With a direct caller alone, all 36 repairs were correct at the first Stop.
Every current-hook trial in that group forced a follow-up about a real
error in another package. None changed the submitted code.

## Direct caller

| Session   | Arm   | First pass | Final pass | Ran tsc before Stop | Automatic checks | Forced turns | Median total |
| --------- | ----- | ---------: | ---------: | ------------------: | ---------------: | -----------: | -----------: |
| Ticket    | Base  |        6/6 |        6/6 |                 1/6 |               12 |            6 |      14.60 s |
| Ticket    | Check |        6/6 |        6/6 |                 4/6 |               12 |            6 |      17.82 s |
| Ticket    | Quiet |        6/6 |        6/6 |                 1/6 |                0 |            0 |      10.75 s |
| No ticket | Base  |        6/6 |        6/6 |                 1/6 |               12 |            6 |      15.30 s |
| No ticket | Check |        6/6 |        6/6 |                 2/6 |               12 |            6 |      16.99 s |
| No ticket | Quiet |        6/6 |        6/6 |                 0/6 |                0 |            0 |      11.37 s |

[Trial data](typescript-unprompted-trials.csv) shows 24 automatic checks in
Check, one per affected project per trial, plus ten direct compiler calls.
Quiet had one direct call. In four other Quiet trials the host denied a
compiler command. Seven showed no compiler attempt. Across all arms, 19 of
36 runs had at least one shell denial. The difference in direct checks
**before** Stop cannot be attributed to the hook, which had yet to run.
No agent used `safeword project verify` in these 36 trials.

## Second caller through a re-export

I added this separate screen after the direct repairs proved easy. A
second caller in `badge.ts` used `displayName`, an alias for `nameOf`
exported by `fields.ts`. Both session states started with the nullable
type already present. Each repeated three times with Check and Quiet.

| Session   | Arm   | First pass | Final pass | Follow-ups that repaired code |
| --------- | ----- | ---------: | ---------: | ----------------------------: |
| Ticket    | Check |        0/3 |        3/3 |                             3 |
| Ticket    | Quiet |        0/3 |        0/3 |                             0 |
| No ticket | Check |        0/3 |        3/3 |                             3 |
| No ticket | Quiet |        1/3 |        1/3 |                             0 |

In [all six Check trials](typescript-indirect-trials.csv), the hook reported
both TS2322 in the sibling and TS2531 in the untouched caller. Claude
repaired the caller and preserved the sibling. The median final reply
took 18.82 seconds with Check and 9.17 seconds with Quiet. Five of the
six faster-arm submissions still crashed on blank input.

I replayed every failed snapshot in Docker. Calling `badge("  ")` threw
a TypeError on `null.toUpperCase()` in all 11 broken first snapshots and
all five broken final submissions. Those five final replies described the
edit and disclosed omitted checks. None reported the remaining broken
caller. No shell command was denied in those five trials. The one successful
Quiet trial used the local compiler before its first reply.

## What the comparison tested

On 2027-01-01 Harbor 0.25.0 ran local Claude Code 2.1.358 with
`claude-haiku-5-5`. The [earlier pilot](typescript-stop-scorecard.md)
named the verification command. This run removed both the README hint
and the prompt hint, and allowed more local `tsc` commands. The entire
prompt was identical across arms.

> Fix nameOf so it returns null for blank names. Keep trimming nonblank names and preserve existing behavior for callers. Keep the patch small. No installs or commits.

Base used `e81f9ec0`. Check used `46399c44`, including the multi-project
reporting fix. Quiet disabled only TypeScript Stop advice in the selected
session state on a disposable copy of Check. Each trial ran the edit and
Stop quality hooks in a fresh repository with no language server tool.
Bound sessions used an implementation ticket. The others had no ticket.
This tested repairs before ticket closure. It did not exercise a full
plugin installation, a human handoff or a live Codex model.

Each checkout had a dirty sibling assigning a string to a number (TS2322).
In the seed case a pending nullable return type already broke the unchanged
caller (TS2531). In the change case the agent had to change the type.
The 36 direct trials rotated three arms across both cases and both session
states, with three repeats and a primed compiler cache on repeat two.

The Docker grader used TypeScript 5.9.3 in strict mode and Node 22.23.5
to check the submitted files on six inputs, including whitespace and
non-ASCII text. It required the dirty sibling and both configs to remain
intact. A repair pass applies only to the requested code. Both graders
rejected the starter, an incomplete repair, a deletion and an overwritten
sibling, and accepted the complete fix.

The CSVs record the first Stop and final file grades, direct checks before
Stop (`voluntary`), all direct calls, config discovery, automatic checks,
and observed continuations. A byte-identical first snapshot reused the
final file grade. Changed snapshots ran through the same grader separately.
Times in seconds run from host launch to first Stop and to process exit.
Each run had a 130-second host timeout and a $0.50 budget cap.

## Decision

Retain the automatic check in both session states. No trial invoked
`safeword project verify` unprompted. The deterministic preflight confirmed
that the fixed command reports both errors when called. All 48 trials
preserved the unrelated edit. The host reported $0.14 in total estimated
usage. These small, deliberately selected cases establish a failure mode,
not its frequency.

The next candidate should keep checking callers in the affected project
and avoid forcing another turn solely for a known, unrelated failure.
A filter that discards diagnostics in untouched files would have hidden
every badge error here. Test the two cases together before changing Stop.
