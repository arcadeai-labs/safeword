# Spec Disambiguation & Partition Completeness

Use this playbook when product or feature prose contains interacting rules across time, retries, cancellations, timeouts, approvals, or roles—or when checking whether scenarios cover a finite input space small enough to enumerate. Settle ambiguities in plain language _before_ writing production code so you do not bake guessed policy into tests and implementation.

## 1. Bug Shape: Unstated Rule Collisions (`(State x Event)` Gaps & Forks)

Build a partial table of states and events from the accepted rules. [SpecLens](https://arxiv.org/abs/2609.38752) applies this approach to protocol specifications.

1. **List the states that affect future outcomes.** Start with product states (for example: `Draft`, `AwaitingApproval`, `Running`, `Canceled`, `Completed`), then add relevant history such as the last prompt in a chat, even if the current screen looks identical.
2. **Cross them against plausible external events.** Always check asynchronous and hostile events alongside happy-path actions:
   - `Submit` / `Update`
   - `DuplicateSubmit` / `RetryAfterNetworkDrop`
   - `Cancel` / `Revoke` / `Expire` (timeout)
   - `LateCallback` (webhook or worker result arriving after `Cancel` or `Expire`)
   - `ConcurrentActor` (second tab, teammate, or admin acting on the same record)
3. **Keep only reachable Gaps and Forks.**
   - **Gap:** a reachable `(State, Event)` pair where accepted rules never state the outcome or side effect (for example: `Cancel` arrives while payment capture webhook is in flight).
   - **Fork:** two rules both apply to the same reachable `(State, Event)` pair and predict conflicting states, outputs, or external effects.
   - Exclude a pair only when an accepted invariant rules it out. Keep rejected requests that can reach the boundary and record uncertain reachability separately.

## 2. Construct Minimal Distinguishing Traces

Give the owner a short story where two plausible policies produce visibly different outcomes. See [ARTEMIS, ICSE 2026](https://doi.org/10.1145/3744916.3787815).

```text
Ambiguity: Does a short "yes" reply approve the active ticket or only the last question asked in that chat?

Distinguishing trace (4 steps):
1. On Ticket A, the assistant asks: "Approve scenarios for revision r1?"
2. User switches to Ticket B. The assistant asks "Open the review report?"
3. Active ticket is restored to Ticket A.
4. User replies: "yes".

- Option A (chat-question bound): Ticket A stays unapproved because "yes" answered Ticket B's report prompt. Ticket A requires a fresh direct approval prompt.
- Option B (active-ticket bound): The earlier r1 prompt grants approval and permits planning for Ticket A.
```

### Checklist for high-signal distinguishing traces

- **Minimal prefix:** Remove a step only if the remaining trace is legal and still distinguishes the interpretations. Preserve shared prerequisites even when a longer trace is necessary.
- **Observable consequence:** State what the user sees, what gets persisted, and what external side effect fires (charged, emailed, unlocked, blocked) under Option A versus Option B.
- **Ask about unresolved decisions.** Group related choices and keep dependent decisions conditional. Use `/elicit` for trade-offs when useful.
- **Resolve from evidence first:** If an existing accepted rule, glossary entry, or architectural contract already settles the trace, apply it and cite that rule instead of re-asking.

## 3. Missing cases in a finite domain

When all inputs come from a small finite set (for example: `3` roles x `4` subscription states x `3` action types = `36` cells, or `<= 4` button presses over `3` actions), direct enumeration is often enough. Estimate the size before choosing a method.

Use **explicit Cartesian set-difference subtraction**:

1. **Enumerate the exact finite domain** in a short zero-dependency script (Node or Python) and filter out combinations ruled impossible by hard structural invariants.
2. **Map existing scenarios or table tests** onto the covered subset of domain tuples.
3. **Subtract `Domain - Covered` to list every missing partition.**
   - Remember what input subtraction proves and what it _cannot_ prove: its accuracy depends on the domain, reachability assumptions and mapping. Check unmapped or ambiguous rows separately. Input coverage alone says nothing about output correctness.
   - Check expected outputs against an independent rule oracle, and merge equivalent partitions that obey the exact same rule for the exact same reason rather than bloating the test suite with redundant rows.

## 4. Record the chosen behavior

When editing is in scope, follow the project’s conventions. For a Safeword feature, keep decisions and scenarios together.

- Record the chosen policy as a concise numbered Rule in `spec.md` (if in feature discovery) and update boundary partitions in `dimensions.md`.
- Encode both the **allowed trace** and the **forbidden trace** as concrete behavioral scenarios (`Given / When / Then`) or deterministic boundary tests so future refactors cannot silently flip Option A into Option B.
- If the settled rule governs concurrent retries, stale tokens, crashes, or cache projections during implementation, verify the code against that trace using [STATE_EXPLORATION.md](STATE_EXPLORATION.md).
