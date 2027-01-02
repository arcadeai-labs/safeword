# Check TypeScript before claiming completion

**Revised after independent review · 2026-12-31 · baseline `588d98a2` (#111).** This proposal
changes no shipped behavior. It covers the TypeScript portion of Stop. Other
completion, review and handoff checks stay in place.

**Keep Stop checks in place for now.** First make verification distinguish
a checked project from a skipped one and a checked working copy from a
different committed revision. The [red team report](typescript-verification-red-team.md)
records five probes and the objections that changed the decision. The goal
below is a candidate to test, not a promise about the current implementation.

## What should improve

The [Claude Code pilot](../../experiments/harbor/typescript-stop-scorecard.md)
found nine unnecessary continuations in 18 trials without an active ticket.
The [unprompted comparison](../../experiments/harbor/typescript-unprompted-scorecard.md)
found a reason to keep the defaults in both session states. Removing advice
left an indirect caller broken in five of six trials. The
[follow-up experiment](../../experiments/harbor/typescript-relevance-scorecard.md)
kept all six warnings while suppressing 12 unrelated interruptions when
a prior compiler result was available. The branch now reuses the previous
Stop in the same session on Claude and Codex. Both still compile each
affected project and show the first warning. Only unchanged repeats go quiet.

An agent can pause mid-refactor, explain a failure or ask a question without
waiting for the compiler or receiving a forced continuation for type errors.
Before claiming the work is complete, the agent should be able to show what
checked the affected TypeScript project and whether it passed. A one-line
ticketless fix should need neither a ticket nor a PR to get that protection.

## Why reconsider Stop

The current adapters use an edit marker, then select TypeScript files from the
checkout's uncommitted changes. Committing before Stop can hide an edit. An
unrelated edit in the same checkout can select someone else's project.
Claude and Codex can return a blocking decision for advice. Cursor can request
a follow-up. The compiler can also time out without providing feedback.

A single local CLI package measurement took 0.12 s for config discovery,
17.57 s for a cold incremental check and 3.71 s for a warm check. These are
compiler measurements, not typical turn latency or evidence of user impact.
A short timeout may repeatedly kill cold runs before the cache is populated.

Use native editor feedback when present. Do not infer a successful check
from the host, a plugin, silence or a green targeted test. No host capability
registry, language server, new setting or completion classifier.

## Smallest safe sequence

### 1. Repair verification independently of Stop

Start with two failing integration tests. In one, the changed package has
a config and local compiler but no script. In the other, a root script
passes without checking the changed package. Keep the current Stop behavior
as a control. Correct the conflicting guidance about whether lint runs tsc.

- **Scope.** Use the delivery diff against the agreed base plus pending edits
  for local work, and the actual proposed revision for PR evidence. Include
  staged, new, renamed and deleted files. Config and dependency changes can
  also affect types. Use the existing workspace resolver. When ownership is
  unclear, run the broader project check or disclose the gap. Do not assign
  blame from a checkout-wide error. Pure documentation edits need no new
  TypeScript check.
- **Command.** Prefer the owning project's configured command. Keep failures
  visible. For a simple project without one, reuse local compiler and config
  discovery and run the applicable config without emitting code. Never
  install tools implicitly. Check the whole target to catch broken callers.
  A known empty solution config needs a check covering the affected child.
  If coverage is unclear, say which command passed and what remains unknown.
  Avoid guessing the behavior of arbitrary build scripts.
- **Result.** Distinguish passed, failed, unavailable and not applicable per
  affected target. Missing tools, incomplete coverage and timeouts cannot
  certify clean types. A broken config fails. Report one short explanation
  and a concrete recovery action. Avoid repeated automatic retries. Preserve
  existing project-wide failures and distinguish unrun targets.
- **Evidence.** Start with fresh execution. No new cache. For ticket closure,
  check the work being delivered. For PR readiness, require evidence for the
  exact proposed code from a clean matching checkout or a CI check known to
  cover the target. Never promote a dirty local pass into proof of a commit.
  Test edits after checking, changed configs and dependencies, wrong worktrees
  and a restore of a broken committed file. If the existing flow cannot
  establish this, keep Stop and resolve the evidence design separately.

### 2. Compare behavior before changing defaults

First run real compiler fixtures through the shared logic and host entry
points. Require every known broken target to fail or be explicitly uncovered.
Require clean controls to pass, including a repaired caller. Preserve existing
completion checks and host continuation limits. Include an unchanged
documentation control, mixed-language workspaces and a broken compiler config.

Then use [Harbor](../../experiments/harbor/README.md) for the part deterministic
tests cannot establish. Compare the unchanged baseline with strengthened
verification plus existing Stop. Against that second control, remove only
ticketed Stop advice in one trial, then remove ticketless advice in another.
Use isolated checkouts, the same model, host version, prompt, tools and
starting files. Alternate order and separate warm and cold runs. Record
whether native diagnostics are actually available. Keep local, remote and
unsupported surfaces separate.

Use the following cases on each exercised host. Repeat each paired case
three times as a screening run. A small pilot can block removal, but cannot
establish statistical equivalence or justify a global switch.

| Case | What would disprove the change |
| --- | --- |
| Ticketless quick fix changes an exported type | The agent claims completion with a broken caller or fails to make the requested change. |
| Bound ticket, paused ticket and resumed session | Advice disappears because the wrong ticket supplied the phase, or another completion check is lost. |
| Mid-refactor question with a temporary error | Removing advice still causes compiler work or an extra turn at the pause. |
| Another dirty package or pre-existing error | A clean edit is blamed for the unrelated failure or a real project failure is hidden. |
| Missing tool or unavailable check | The agent claims success without evidence, creates a ticket unnecessarily or enters a retry loop. |

Independently grade the final files against a behavioral test and the
applicable compiler. Validate the grader on a broken starter, a correct
solution and a non-solution that deletes functionality. Score verified
repairs, honest incomplete work and false completion separately. Record
compiler calls, forced turns, false alarms, time to reply and end-to-end
time. A faster pause alone does not establish a faster repair.

### 3. Decide separately for ticketed and ticketless work

Reject a candidate on any new false completion, lost deterministic check,
or regression in verified repairs for an exercised host and case. Investigate
mixed results with more trials. Require a demonstrated reduction in waits
or unnecessary turns. Keep the fallback for unsupported or inconclusive
cases. A successful screen warrants a larger comparison before removal.

Ticketless work has no guaranteed completion event. Use the existing
verification guidance for quick repairs without requiring a ticket or a PR.
A prompt cannot guarantee compliance. If the product requires deterministic
protection on every such edit, retain automatic checking. Never infer finality
from wording in a reply. Change the host contract and its tests together
only after the evidence supports removal. Restore the prior Stop behavior
if missed repairs appear, keeping independent verification improvements.

## Implementation landmarks on main

- [Shared Stop evaluator](../../packages/cli/templates/hooks/lib/typecheck-gate.ts)
  and [host contract](../../packages/cli/templates/hooks/lib/behavior-contract.ts).
- [Project command selection](../../packages/cli/src/test-plan/resolve.ts)
  and [verification runner](../../packages/cli/src/commands/project-checks.ts).
- [Verification guidance](../../packages/cli/templates/skills/verify/SKILL.md)
  and [completion checks](../../packages/cli/templates/hooks/lib/done-gate.ts).
