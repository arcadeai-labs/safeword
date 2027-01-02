# Red team of TypeScript verification at completion

**Request changes before retiring Stop.** A real broken caller survived two
different green verification results. An independent reviewer also challenged
how the original [proposal](typescript-verification.md) handles stale evidence
and scores agent behavior. The original draft is preserved in `387b1fa1`.

## Evidence from disposable repositories

Tested the baseline at `588d98a2` with TypeScript 5.9.3 and the real shared
functions documented below. No agent replay or GitHub readiness mutation
was part of these probes.

**Reproduction.** Start a Git repository with a strict ES2022 tsconfig
including both TS files, a local compiler and a passing smoke test
(`node --check smoke.js`). The original function returns a string. Confirm a
clean compile, then change only the return type and implementation.

```ts
// api.ts after the change
export function nameOf(): string | null {
  return null;
}

// caller.ts, unchanged
import { nameOf } from './api';
export const n = nameOf().length;
```

The independent check, `tsc --noEmit -p tsconfig.json`, exits 2 with TS2531 in
`caller.ts`. Each probe below tests a different claim.

| Probe | Observed result | Decision it changes |
| --- | --- | --- |
| Run the shared Stop evaluator before and after committing the edit. | Before commit it flags the caller. After commit the changed file list is empty and advice is null. | Removing Stop loses real feedback. Keeping it alone misses committed changes. |
| Run `runProjectChecks` for verify with no typecheck script. | Tests and dependency checks completed. Typecheck skipped. Overall state was healthy. | Require an applicable result for changed TS even if aggregate verification is green. |
| Move the working config to `tsconfig.app.json`. Give the root an empty files array, a reference to the app, and a `typecheck` script running `tsc --noEmit`. | Typecheck completed with exit 0. Overall state was healthy. Checking the app config directly still produced TS2531. | Script presence and exit status alone cannot establish coverage. |
| Give `checkVerifyArtifact` a passing PR scope line. Vary only the Typecheck entry. | Missing, skipped and clean entries passed the parser. An explicit ❌ failed. | The parser enforces reported failures. A new required Markdown line alone would still trust self-report. |
| With a single config again, use a fixture with a completed ticket and a clean verification report. Leave the broken source committed, fix it locally and compile successfully. Issue the local receipt, then discard the fix. | `finalizeReadinessReceipt` returned true. With the broken source restored, the compiler exited 2 and `evaluatePrReadiness` returned ok. | A receipt records the commit at closure. It cannot prove which source was checked. |

The receipt exercise isolated the two helpers with a prepared ticket. It did
not exercise the entire closure workflow or establish that CI would accept
the change. The skipped check is allowed by the current CLI. The defect
would be interpreting its aggregate success as TypeScript evidence.

## Other ways the design could fail

1. **The wrong workspace gets credit.** A passing sibling script or a Python
   check can mask an untested TypeScript target. In this repository the root
   command chains three packages with `&&`. A failure in the first can leave
   the last unrun. Report the aggregate failure without attributing it to a
   package that never ran. Test both directions and a pre-existing failure.
2. **Fallback hides a real error.** The Stop helper suppresses timeouts and
   non-file diagnostics. Reuse discovery only. A bad config or a broken
   project command must remain visible even if a narrower command passes.
   See [the advisory filter](../../packages/cli/templates/hooks/lib/typecheck-gate.ts)
   and [the resolver](../../packages/cli/src/test-plan/resolve.ts).
3. **Two skills disagree.** [Verify](../../packages/cli/templates/skills/verify/SKILL.md)
   describes lint as running the compiler. [Lint](../../packages/cli/templates/skills/lint/SKILL.md)
   lists ESLint and Prettier for JS/TS and assigns project typechecking to
   verification. Correct this before relying on agent behavior.
4. **A ticket is a poor proxy for intent.** An unbound edit could be a pause,
   a quick repair or a missing session identity. A ticketed agent can finish
   a subtask without closing its ticket. Test each path, including a resumed
   session. Never adopt another session's ticket to decide whether to check.
5. **A timid agent wins the wrong evaluation.** Always warning the user or
   refusing to edit avoids false claims but delivers no repair. Count verified
   fixes, honest incomplete attempts and false completions separately. Grade
   product behavior as well as compilation so deleting the caller cannot win.

## Strongest alternative

Keep the existing early warning and improve verification independently.
That preserves the observed pre-commit catch and avoids guessing user intent.
It also retains the latency and extra turns. Suppressing only a duplicate
check is worth testing once an equivalent recent result can be established.
If proving equivalence requires a new cache, leave reuse out of the first trial.

## Boundaries to test before changing the contract

- [Project verification](../../packages/cli/src/commands/project-checks.ts)
  aggregates command results. Check the owning target as well as the summary.
- [Completion](../../packages/cli/templates/hooks/lib/done-gate.ts) and
  [local PR readiness](../../packages/cli/templates/hooks/lib/pr-readiness-guard.ts)
  consume written evidence. Exercise actual completion and readiness entry
  points with a stub only at the external GitHub boundary.
- [Host behavior](../../packages/cli/templates/hooks/lib/behavior-contract.ts)
  declares `typecheck.implement-advice`. Any eventual removal must change the
  relevant [host routes](../../packages/cli/src/lifecycle/integrations.ts),
  parity tests and generated contracts together. Retain independent tests
  for completion, architecture, retro and continuation ordering.
