---
name: formal-methods
description: Checks a precise rule with formal verification, model checking or targeted tests. Use for ambiguous policies, retries, races, crashes, arithmetic limits and refactor equivalence. Skip routine CRUD and formatting. Use only when explicitly invoked.
disable-model-invocation: true
---

# Check a consequential rule

Run this only after the user explicitly asks for `/formal-methods`. Another skill's suggestion does not count as a request.

Start with one promise and what a user could observe if it broke. Match the strength of the check to the question. A single input can justify formal analysis when overflow, rounding or a mistaken decision has serious consequences.

## Decide what would settle the question

1. **State the contract.** Cite an accepted rule, decision or specification. Give one permitted and one forbidden outcome. Derive expectations independently of the implementation. If the rule is ambiguous, resolve that first.
2. **Choose the claim.** Safety excludes a bad state or transition. Reachability asks whether some execution reaches a goal. Liveness requires progress on every relevant execution under explicit assumptions. Equivalence compares all promised observations for the same legal inputs and initial conditions.
3. **Choose the least expensive adequate check.** A single reproducible example can disprove a universal claim. For routine changes, use ordinary tests. Honor explicit verification requests and existing proof obligations. An investigation can end with a finding. Change code or types only when implementation is in scope.
4. **Set a budget.** Prefer the project's runner and installed tools. Size the domain, depth, schedule and time limits before exploring. If the search grows too large, isolate a smaller claim or sample and disclose the gap. A time limit never upgrades partial evidence to a proof.

During implementation, first consider making illegal states unrepresentable with discriminated unions, distinct ID types or typestate. Check deserialized values and external inputs at runtime. Type guarantees apply only where their assumptions hold.

## What could a passing check miss?

If the relevant cases are unclear, list them before choosing bounds, or suggest that the user run `/scope-discovery`. Reuse any cases already identified. For each critical rule, find a legal situation where other safeguards cannot hide its absence. Combine interacting conditions, verify the actual interruption point and allow another actor to change state before retry. Name the observation that would expose the mistake. If none would, widen the scope or explain the gap.

## Choose a playbook

Read the relevant playbook before building the check. Combine methods when a requirement spans more than one row.

Enumerate small domains directly. For larger checks, the state playbook has runnable **fast-check** examples for generating and shrinking inputs and **Quint** for event ordering. The constraints playbook uses **Z3** to solve for a difference and **Alloy** to check relationships between distinct objects. These tools are optional.

| Question                                                | Starting check                                                      | Playbook                                               |
| ------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------ |
| Do product rules conflict or omit a case?               | Reachable state and event pairs, then a distinguishing trace        | [SPEC_DISAMBIGUATION.md](SPEC_DISAMBIGUATION.md)       |
| Which finite inputs lack scenarios?                     | Enumerate valid tuples and subtract covered tuples                  | [SPEC_DISAMBIGUATION.md](SPEC_DISAMBIGUATION.md)       |
| Can a stale, reordered or repeated action win?          | Replay histories, retaining identity and hidden state               | [STATE_EXPLORATION.md](STATE_EXPLORATION.md)           |
| Can a crash, competing resume or upgrade corrupt state? | Split non-atomic operations and reopen durable data                 | [STATE_EXPLORATION.md](STATE_EXPLORATION.md)           |
| Can rollback strand work?                               | Inject failures at each step and during compensation                | [STATE_EXPLORATION.md](STATE_EXPLORATION.md)           |
| Can a cache or optimistic view drift?                   | Compare against the promised consistency model                      | [STATE_EXPLORATION.md](STATE_EXPLORATION.md)           |
| Can retries, leases or workers prevent progress?        | Virtual time, deadlocks, cycles and fairness                        | [STATE_EXPLORATION.md](STATE_EXPLORATION.md)           |
| Can reparenting or deletion break a graph?              | Vary graph size, shape and operation order                          | [STATE_EXPLORATION.md](STATE_EXPLORATION.md)           |
| Can a transform or serializer drift?                    | Check justified laws or a simple independent implementation         | [CONSTRAINTS_AND_PROOFS.md](CONSTRAINTS_AND_PROOFS.md) |
| Does a policy isolate owners and respect revocation?    | Compare permitted observations on controlled fixtures               | [CONSTRAINTS_AND_PROOFS.md](CONSTRAINTS_AND_PROOFS.md) |
| Can arithmetic or time boundaries change the result?    | Exact reference arithmetic, machine semantics and calendar cases    | [CONSTRAINTS_AND_PROOFS.md](CONSTRAINTS_AND_PROOFS.md) |
| Is a refactor equivalent or a policy consistent?        | Exhaust a small domain or solve for a difference                    | [CONSTRAINTS_AND_PROOFS.md](CONSTRAINTS_AND_PROOFS.md) |
| Can a parser or low-level routine fail?                 | Bounded fuzzing or runtime diagnostics                              | [CONSTRAINTS_AND_PROOFS.md](CONSTRAINTS_AND_PROOFS.md) |
| Does a design or existing proof meet its contract?      | Audit model, assumptions, verifier configuration and correspondence | [CONSTRAINTS_AND_PROOFS.md](CONSTRAINTS_AND_PROOFS.md) |

## Can the search expose the failure?

Before trusting a bounded pass, show that the scope can reach the decision where a plausible defect would matter.

1. **Work backward from the observation.** Write a legal sequence that puts the guarantee under pressure. Count distinct identities, versions, deliveries and steps from the actual starting state. Include the final observation and state whether it costs a step. List required values, orderings and interruption points. These are minimum requirements for that example.
2. **Exercise the trigger.** Record a witness or count how often the critical combination occurs. For a stale completion, deliver an old token while a different job is pending. Seeing both jobs separately tells you little. Show a legitimate success as well. If a required case cannot fit, the scope is too narrow. If it fits but never fires, inspect the generator, guards, state merging and assumptions.
3. **Challenge a pass.** Where feasible, increase each relevant bound separately, then combine interacting changes. Compare newly enabled behavior, trigger counts and outcomes. If the search ends just before the decision, or new behavior keeps appearing at the limit, extend it or narrow the claim. Extra samples cannot reach an event the generator excludes.
4. **Stop at a defensible conclusion.** A surviving known fault calls the check into question. Missing triggers or an exhausted budget leave the broader question **inconclusive**. Repeated passes at larger bounds build confidence. Only complete coverage of the claimed domain, a justified cutoff or a proof can close the remaining gap.

For example, an approval model starting with the question already displayed needed **four** steps to show an unrelated reply granting approval. The third step only restored the ticket. A separate model needed **two** tickets to expose a chat switching between them. Derive these numbers anew for each model.

## Challenge the result

- **Check the target.** For implementation claims, exercise the actual module in an isolated fixture. Observe return values, durable records after reopen, visible views and downstream effects wherever promised. For a pre-code design, name the future conformance check. Label simulations explicitly.
- **Check the checker.** Use an independently labeled case, a forbidden trace or a plausible fault in a disposable copy. Verify the expected mismatch at the right boundary. Investigate surviving faults. One detected fault does not establish completeness. See [Coins, ICML 2026](https://proceedings.mlr.press/v306/yang26am.html) and [MutDafny, ICSE 2026](https://conf.researchr.org/details/icse-2026/icse-2026-research-track/288/MutDafny-A-Mutation-Based-Approach-to-Assess-Dafny-Specifications).

## Report evidence separately for each claim

Lead with the practical consequence. For a failure, show the legal steps, expected and actual outcome, and failing boundary. Distinguish a **model counterexample** from a failure **reproduced in code**. Minimize while preserving prerequisites and the same failure. When fixing it, add a failing regression first and rerun the search and controls afterward.

| Evidence obtained                                                | Strongest supported positive result                                     |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Individual examples                                              | These cases passed                                                      |
| Fuzzing, randomized property tests, simulation or partial search | No violation observed in the executions tried                           |
| Complete enumeration or bounded model checking                   | No violation in the specified domain or model within the stated bounds  |
| Full model checking                                              | The checked property holds for the explored model under its assumptions |
| Deductive verification                                           | The discharged obligations hold under the stated assumptions            |
| Implementation replay                                            | The observed executions agree with the model at the checked boundaries  |

Include the rule, revision, assumptions, rerun command, artifacts, coverage counts, controls and exclusions. Report the bounds tried, which triggers fired and what changed when you widened the search. Record seeds and replay paths for sampling. Keep model and code conclusions separate unless correspondence is proved. Mark unresolved claims **inconclusive** for timeouts, missing tools, unverified assumptions, solver `unknown` or insufficient coverage. Say what remains to establish the requested guarantee.
