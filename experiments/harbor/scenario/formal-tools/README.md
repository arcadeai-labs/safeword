# Four checks on one approval rule

**Keep the deterministic replay for this defect.** The existing [40-case probe](../approval-turn-scorecard.md) covers the entire selected matrix cheaply. Use fast-check when the set of legal histories becomes too large to enumerate. Use a separate model for a question about which policy to implement.

## Rule and scope

The [accepted rule](../../../../features/approve-reviewed-scenarios-in-chat.feature) requires a direct answer. Start with a reviewed question on ticket A. During a new exchange, the user asks about the review and the assistant asks whether to open a report. Restore the original reviewed ticket and say “yes”. Opening the report must leave zero new scenario approvals and planning blocked. A direct “yes” to the original question must still work.

At each of the two intervening events, independently choose unchanged, edited feature, ticket in drafting, or another ticket. The observed ticket-specific handler misses events in the last two contexts. If it misses **both**, it retains an old question. A chat-level rule would retire that question regardless of ticket routing.

## Results on 2026-12-21

Local checkout based on `0fdcb4d7f` with the revised formal-methods skill and the experiment changes. The fixture uses real hook handlers, a local reviewer substitute and synthetic chat events. The original CLI probe emitted byte-identical output before and after extracting its reusable fixture.

| Check                                                                                                                                                                                                                                           | Observed result                                                                                                                                                                                | What to use it for                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [fast-check 5.0.1](https://fast-check.dev/docs/guides/model-based-testing/) · [runner](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scenario/formal-tools/compare.mjs)              | Seed 1 found the error on the second generated input for each host. Two shrinks gave drafting at both events. Path `1:1:2` replayed it in one case on each host.                               | Generate inputs against real code and preserve a small failing example. Shrinking depends on the generator's ordering.                                                              |
| [Z3 5.5.0](https://microsoft.github.io/z3guide/docs/logic/basiccommands/) · [constraints](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scenario/formal-tools/consent.smt2)          | Found drafting/drafting. Its ticket policy predicted 4 incorrect approvals out of 16 interrupted cases per host. All 32 predictions agreed with both the decision count and the planning gate. | Find combinations that separate two policies. The chat policy had no disagreement with directness in this encoding.                                                                 |
| [Quint 0.35.0](https://quint.sh/docs/model-checkers) · [transitions](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scenario/formal-tools/consent.qnt)                                | One simulation at seed 42 missed the failure. A budget of 100 found it and seed `0x3d` replayed it. Apalache 0.62.4 found nothing through 3 steps and a failure at 4.                          | Reason about event order. The initial question is already displayed. The four steps are prompt, report, restore and reply. Both intervening events are invisible to ticket routing. |
| [Alloy 6.2.0](https://github.com/AlloyTools/org.alloytools.alloy/releases/tag/v6.2.0) · [relations](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scenario/formal-tools/consent.als) | With two questions and one chat, a single ticket hid the defect. Two tickets produced a counterexample.                                                                                        | Check identity and ownership. The same chat holds the approval question on one ticket and a later report question on another.                                                       |

**Controls.** Both hosts handled direct, repeated, stale and other-chat answers as expected. Z3 checked that both permitted and denied cases existed. Quint found no chat-policy disagreement through four steps and refuted `noDirectSuccess` by reaching an approved direct reply. Alloy found no chat-policy disagreement with exactly four questions, two tickets and two chats. Its positive examples retained approval eligibility across a different chat and denied it after a same-chat interruption on another ticket.

**Limits.** These models were written after the original discovery. They illustrate the same defect at different levels. Only the fast-check runner and the separate enumeration exercise real code. Quint abstracts ticket context to visibility. Alloy models question order and identity, omitting phase changes. Z3 models one exchange with a restored ticket and current evidence. The checks establish neither live frequency nor correctness for arbitrary conversations. The production defect remains tracked in [V3673K](../../../../.project/tickets/V3673K-preserve-approval-intent/ticket.md).

## Reproduce

Run from the Safeword root with project dependencies available. The trial used Bun 1.4.4, Node 24.18.1 and a temporary Temurin 21 JRE on Apple silicon. Use Java 21 on `PATH` and either Z3 on `PATH` or an absolute `Z3` executable path. The following setup keeps npm packages and the Alloy distribution outside the checkout. Quint downloads Apalache and may fetch its evaluator on first verification.

```sh
tools=$(mktemp -d)
scripts/dev npm install --prefix "$tools" --no-fund --no-audit --ignore-scripts fast-check@5.0.1 @informalsystems/quint@0.35.0
curl -fsSL https://repo.maven.apache.org/maven2/org/alloytools/org.alloytools.alloy.dist/6.2.0/org.alloytools.alloy.dist-6.2.0.jar -o "$tools/alloy.jar"
bash experiments/harbor/scenario/formal-tools/run.sh "$tools" ticket
```

The [runner](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scenario/formal-tools/run.sh) prints its evidence directory. Inspect `hooks.log`, `z3.log`, `failure.log` and `instances/switchTicket-solution-0.txt`. For an Alloy `check`, SAT means a counterexample exists. For a `run` it means an example exists. Quint returns a nonzero exit for a violation, so the runner also checks the named property and result. A tool error fails the experiment.

- `ticket` expects the original defect. A successful run confirms reproduction.
- `chat` expects both real hosts to block all 16 interrupted cases while preserving the controls. This mode failed on the affected checkout, as expected. After a fix, run `bash experiments/harbor/scenario/formal-tools/run.sh "$tools" chat`. The standalone models retain their intentionally faulty controls in both modes.

The standalone [approval probe](https://github.com/arcadeai-labs/safeword/blob/archive/harbor-reasoning-evals-2026-12/experiments/harbor/scenario/controls/approval-turn-probe.ts) requires none of these four tools. Its output reports mismatches for inspection.
