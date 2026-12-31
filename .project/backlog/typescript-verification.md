# Check TypeScript before claiming completion

**Discussion draft · 2026-12-31 · baseline `588d98a2` (#111).** This proposal
changes no shipped behavior. It covers the TypeScript portion of Stop. Other
completion, review and handoff checks stay in place.

## What should improve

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

## Proposed change, in order

1. **Establish a baseline.** Exercise today's Stop and verification paths
   against a real compiler. Record which errors are caught and which actually
   get fixed, including on edits without a ticket.
2. **Strengthen verification first.** Prefer the project's typecheck script
   for the affected workspace. Preserve local compiler and configuration
   discovery for projects without a script. Check the project so an untouched
   caller broken by an exported type change is still visible. Skip unrelated
   documentation changes. Reuse valid evidence for unchanged inputs where
   supported.
3. **Distinguish results.** A successful applicable check supports a pass.
   A failed check prevents a clean completion claim. Report an unavailable
   check and the reason in plain language. Missing evidence is never success.
   Apply this at ticket completion and PR readiness. For ticketless edits,
   use lightweight verification guidance before the final answer.
4. **Compare two candidates with today's behavior.** In the first, remove
   implementation-time TypeScript advice for ticketed work once completion
   evidence is reliable. Retain the existing ticketless Stop fallback. In
   the second, also remove that fallback. Keep the fallback in production
   during evaluation. Do not change other Stop decisions.
5. **Decide from evidence.** Retire ticketless Stop compilation only if
   verification catches comparable breakage with fewer interruptions.
   Otherwise keep the fallback and revisit the missed cases. Revert the
   relevant adapter change on a regression.

## How to challenge the proposal

Start with deterministic integration tests. Then use paired
[Harbor](../../experiments/harbor/README.md) trials to measure agent behavior
on the same fixture, model and host for each variant. Include sessions with
and without native diagnostics. Separate local results from remote sessions.

| Situation | Expected observation |
| --- | --- |
| Ticketless return type change breaks an untouched caller | A completed fix passes an independent project check, or the agent discloses the failure. |
| Mid-refactor pause or question | A pause succeeds without an extra compiler run or forced repair in the candidate without Stop advice. |
| Committed edit, staged edit or new source file | Verification still covers the delivered change. |
| Unrelated dirty package or documentation edit | No unrelated failure is attributed to the change. |
| Missing script, missing compiler or timeout | A valid fallback runs when possible. No unavailable check is reported as green. |
| Ticket completion and PR readiness | An explicit failure or missing required result cannot silently pass. |

Capture time to first reply and completion, compiler invocations, forced
continuations, false alarms, missed errors and unsupported environments.
Use a broken starter and a passing reference fix to check the grader itself.

## Implementation landmarks on main

- [Shared Stop evaluator](../../packages/cli/templates/hooks/lib/typecheck-gate.ts)
  and [host contract](../../packages/cli/templates/hooks/lib/behavior-contract.ts).
- [Project command selection](../../packages/cli/src/test-plan/resolve.ts)
  and [verification runner](../../packages/cli/src/commands/project-checks.ts).
- [Verification guidance](../../packages/cli/templates/skills/verify/SKILL.md)
  and [completion checks](../../packages/cli/templates/hooks/lib/done-gate.ts).
