# Compare implementations and check constraints

## Choose the observations

Write down valid inputs and initial state, permitted nondeterminism, and everything callers can observe. Include exceptions, persisted changes, ordering, side effects and termination when promised. A difference is a candidate regression until checked against the contract. Two implementations can agree on the same bug.

- **Transforms and queries.** Derive laws from the contract. Useful candidates include lossless round trips, normalization idempotence, order independence and monotonicity. Define semantic equality first. A serializer may canonicalize, a migration may lose information and a ranked result may change membership. Cross-check against a simple independent implementation when feasible.
- **Isolation.** In controlled fixtures, vary one owner's private data or activity while holding another's inputs and public context fixed. Compare all promised observations, accounting for intentional sharing, quotas and nondeterminism. Check object ownership, rejection effects and the point at which authorization or revision changes must take effect.
- **Amounts and time.** Use exact reference arithmetic. Specify units, signed amounts, fee buckets, rounding and remainder allocation. Model machine width, signedness, overflow and division. For calendar behavior pin the time zone, month-end policy, leap days and ambiguous or skipped local times. Separate elapsed time from civil time.
- **Robustness.** Use project fuzzers and runtime diagnostics in isolated fixtures with resource limits. Save triggering inputs, seeds and schedules. They exercise specific runs. A clean run leaves other inputs and interleavings open.

## Refactor equivalence

For a small finite domain, enumerate **every valid input and relevant initial state**. Boundary values help find mistakes quickly. A representative covers a class only with a justification that the comparison outcome is constant throughout it. Include implicit discontinuities from arithmetic, casts, indexing and rounding.

### Executable example

Save as `rounding.mjs` and run `node rounding.mjs`. These pure functions operate on integers from zero through eight. The sample includes the explicit threshold and both adjacent values, plus the domain edges. The exhaustive run catches two differences below the threshold.

```js
const before = x => (x < 5 ? Math.floor(x / 4) : 1);
const after = x => (x < 5 ? Math.round(x / 4) : 1);
function compare(inputs) {
  return { checked: inputs.length, differences: inputs.filter(x => before(x) !== after(x)) };
}
const sample = compare([0, 1, 4, 5, 6, 7, 8]);
const exhaustive = compare(Array.from({ length: 9 }, (_, x) => x));
console.log(JSON.stringify({ sample, exhaustive }));
```

Expected differences are `[]` for the sample and `[2, 3]` for the full domain. For larger inputs, [fast-check](https://fast-check.dev/docs/reference/runners/) can generate and shrink examples. Record the tested version, generator, seed, replay path and run count. Report sampled agreement only.

## Constraint solving

Use [Z3](https://microsoft.github.io/z3guide/docs/logic/basiccommands/) for combinations hard to enumerate. Check that the domain is satisfiable first. Then ask for `valid(x) AND old(x) != new(x)`, or `valid(x) AND NOT invariant(result(x))`. Encode actual language semantics and observable effects. Unbounded mathematical integers can hide machine overflow.

- **SAT** gives a witness for the encoding. Replay it on the real code and confirm the expected difference.
- **UNSAT** excludes violations of the encoded claim under the given assumptions. Check correspondence and any unrolling limits before extending that conclusion.
- **Unknown, timeout or incomplete encoding** leaves the affected claim open.

Cross-check more than the first witness when feasible. In the Safeword trial, Z3 predicted four incorrect approvals in a 16-case matrix. We replayed every cell on two host adapters and checked both the decision count and the planning gate. All 32 observations matched that model of the faulty behavior. The independent direct-answer rule identified which outcomes were wrong.

With the Z3 CLI installed, save this as `rounding.smt2` and run `z3 rounding.smt2`. Here integer division after adding two represents rounding halves upward for this small nonnegative domain. Expect two `sat` responses, then a witness at 2 or 3. Replay it in the JavaScript example.

```smt2
(set-logic QF_LIA)
(declare-const x Int)
(assert (and (<= 0 x) (<= x 8)))
(check-sat)
(define-fun before () Int (ite (< x 5) (div x 4) 1))
(define-fun after () Int (ite (< x 5) (div (+ x 2) 4) 1))
(assert (distinct before after))
(check-sat)
(get-value (x before after))
```

## Audit a model or proof

Use the repository's existing verifier when possible. TLA+ with TLC, Quint and Alloy can explore protocol designs. Record the actual mode, properties, initial states, bounds and assumptions. [Quint simulation](https://quint.sh/docs/simulator) samples traces. Full exploration of a finite model and bounded search warrant different conclusions.

1. Check that the invocation evaluates the intended invariants and temporal properties. In a [single-requirement pilot](https://arxiv.org/abs/2612.04376), the generated configuration omitted invariants in 87 of 88 executable passes. Check a deliberately failing property in a disposable configuration.
2. For deductive proofs, inspect preconditions, postconditions, induction, termination, unchecked assumptions and remaining obligations. Distinguish verified helper reuse from [circular checks](https://arxiv.org/abs/2611.07073) that merely return a reference predicate when independent behavior is required.
3. Justify delivery and scheduling assumptions separately. Test a useful execution and consider fair cycles that avoid the goal. Document abstractions and excluded behaviors.
4. For code, map model actions and observations onto the real interface and replay using [STATE_EXPLORATION.md](STATE_EXPLORATION.md). A model result alone leaves implementation correspondence open.

## Alloy for identity and ownership

Use [Alloy](https://alloytools.org/tutorials/online/maintext-FS-1.html) when the question is which objects can be related. In one chat, an approval question is followed by a report question. A faulty rule treats the reply as approval when the report concerned a different ticket. One ticket makes that distinction impossible.

Save as `consent.als`. The `run` commands ask whether the critical combination can exist. The `check` commands ask whether the rule can fail.

```alloy
sig Ticket {}
abstract sig Question { ticket: one Ticket }
one sig Approval, Report extends Question {}
pred switched { Approval.ticket != Report.ticket }
pred ticketAllows { no q: Report | q.ticket = Approval.ticket }
assert ReportCannotApprove { not ticketAllows }
oneTrigger: run switched for exactly 1 Ticket
oneCheck: check ReportCannotApprove for exactly 1 Ticket
twoTrigger: run switched for exactly 2 Ticket
twoCheck: check ReportCannotApprove for exactly 2 Ticket
```

Run `java -jar alloy.jar exec -c '*' -t text -o instances consent.als` with Alloy 6.2.0 and a fresh output directory. Both one-ticket commands return UNSAT. The trigger is impossible, so the passing check says nothing about switching. With two tickets, both return SAT. Inspect the generated instances to confirm the trigger and the counterexample. Exact counts are separate scopes. A larger exact scope can exclude smaller cases.
