# Explore histories and compare outcomes

## Define the model and its limits

Derive the reference transitions from the accepted rule. For a black-box check, use the public actions and authorized observations. When source inspection is in scope, look for additional events the environment can deliver. Keep actor, revision, time, prior decisions and durable versus transient state whenever they affect later behavior. Define initial states, legal actions, possible outcomes and unchanged fields.

- **Small deterministic system.** Explore breadth first, checking initial conditions and every transition. Retain predecessors or replayable histories. With complete action generation, equal step costs and sound pruning, the first failure is shortest in modeled steps from the chosen starts. Report expanded states and tested prefixes separately.
- **Safe merging.** Combine prefixes only when they have equivalent possible futures for the property. A key may need the model state, full implementation snapshot, environment, clock, pending work and property monitor. Preserve the greatest remaining search budget. For opaque implementations, keep **every distinct history** up to the bound. Identical outputs, model states and path lengths can hide different internal flags. If that is too costly, sample and report incomplete coverage.
- **Larger domains.** Use existing stateful property tests such as [fast-check](https://fast-check.dev/docs/guides/model-based-testing/) or Hypothesis. In fast-check, pair `fc.commands` with the matching model runner. Record version, seed, path and command `replayPath`. Preserve legal prerequisites while shrinking. A shrunk failure may have a shorter alternative. When fast-check is unavailable in JavaScript or TypeScript, use a 32-bit `Math.imul` generator such as `mulberry32` — never float multiplication (`seed * 1103515245` exceeds `Number.MAX_SAFE_INTEGER` on step two and freezes low-bit moduli) — and assert that every modeled action branch ran at least once. [Fest, NSDI 2026](https://www.usenix.org/conference/nsdi26/presentation/li) illustrates feedback-guided sampling.
- **Nondeterminism.** Track every reference state consistent with the entire observed prefix. Reject a trace when none remains. Control clocks, choices and schedules for repeatable replay. A single execution per input sequence covers only the choices observed. See [runtime protocol refinement checking, NSDI 2025](https://www.usenix.org/conference/nsdi25/presentation/ding).

## Choose events and observations from the contract

- **Stale or repeated delivery.** Keep previously issued tokens available after cancellation, reuse or a revision change. Include invalid requests the public interface can receive. Check rejection and absence of unintended effects.
- **Crashes and upgrades.** Split non-atomic steps at observable interruption points. Include failure after an effect but before its acknowledgement. Reopen and observe durable data. Try competing resumes of the same checkpoint. Check supported version directions, repeated migration and partial writes against the compatibility policy.
- **Rollback.** Inject failures both during forward calls and compensation. Check promised restoration, compensating records or eventual reconciliation. Account for external effects that cannot be undone.
- **Caches and optimistic views.** Compare with recomputed truth at the promised boundary. Check immediate consistency only where required. For eventual consistency, model lag, ordering, failed updates and delivery assumptions. Check convergence after writes stop and outstanding updates drain. An observed recovery is one example. A universal progress claim needs a separate argument.
- **Graphs.** Try reparenting, deletion, restoration and identifier reuse on small trees and DAGs. Include long chains, multiple parents and shapes just beyond implementation limits. [Small scopes](https://alloytools.org/tutorials/online/maintext-FS-1.html) are a search heuristic. Generalizing to larger graphs requires a justified cutoff or proof.

## Separate possible recovery from guaranteed progress

Use virtual time for lease boundaries and model whether time must advance. A path to completion from each state establishes an **option** to finish. A pending worker with both `wait → pending` and `finish → done` can still wait forever. Check terminal cleanup against the actual contract.

For eventual completion, specify which requests must finish and under what scheduling or delivery assumptions. In a complete finite graph retain all edges, including self-loops. Check for nonterminal deadlocks and reachable fair cycles that can leave an obligation pending forever. Use a temporal model checker or a progress argument for richer claims. A decreasing retry budget alone leaves possible stalls between retries. At a depth cutoff report unresolved progress. See [Lamport on termination and fairness](https://lamport.azurewebsites.net/tla/tutorial/session9.html).

## Worked example with and without a snapshot

The first valid cancellation or completion wins. A reset permits a fresh job. Old tokens cannot finish it. Both simulated workers are deterministic, with one initial state, atomic actions and no external effects. All state affecting future observations is in the snapshot when available. A flag remembering the first late completion is invisible through the public interface.

Save as `check.mjs` and run `node check.mjs`. The opaque adapter exposes only `apply`. Each prefix gets a fresh worker. Replace the simulation with an isolated real adapter before making implementation claims.

```js
const MAX_STEPS = 5;

function stepSpec(spec, action) {
  if (action.type === 'start') {
    if (spec.status !== 'idle') return spec;
    const nextId = spec.latestId + 1;
    return { status: 'pending', activeId: nextId, latestId: nextId };
  }
  if (action.type === 'reset') {
    return spec.status === 'canceled' || spec.status === 'complete'
      ? { ...spec, status: 'idle' }
      : spec;
  }
  if (spec.status !== 'pending' || action.token !== spec.activeId) return spec;
  return { ...spec, status: action.type === 'cancel' ? 'canceled' : 'complete' };
}

function candidateActions(spec) {
  const tokens = [];
  for (let id = 1; id <= spec.latestId; id += 1) tokens.push(id);
  return [
    { type: 'start' },
    { type: 'reset' },
    ...tokens.flatMap(token => [
      { type: 'cancel', token },
      { type: 'finish', token },
    ]),
  ];
}

function makeWorker(faultMode) {
  let status = 'idle';
  let activeId = 0;
  let ignoredLateFinish = false;
  return {
    apply(action) {
      if (action.type === 'start' && status === 'idle') {
        activeId += 1;
        status = 'pending';
        ignoredLateFinish = false;
      } else if (action.type === 'reset' && (status === 'canceled' || status === 'complete')) {
        status = 'idle';
      } else if (action.type === 'cancel' && status === 'pending' && action.token === activeId) {
        status = 'canceled';
      } else if (action.type === 'finish') {
        if (faultMode === 'second-duplicate' && status === 'canceled') {
          if (!ignoredLateFinish) ignoredLateFinish = true;
          else status = 'complete';
        } else if (
          faultMode === 'aba-stale-token' &&
          status === 'pending' &&
          action.token <= activeId
        ) {
          status = 'complete';
        } else if (status === 'pending' && action.token === activeId) {
          status = 'complete';
        }
      }
      return { status, activeId };
    },
    snapshot() {
      return `${status}:${activeId}:${ignoredLateFinish}`;
    },
  };
}

function checkWorker(createWorker, maxSteps = MAX_STEPS) {
  const initialSpec = { status: 'idle', activeId: 0, latestId: 0 };
  const queue = [{ spec: initialSpec, trace: [] }];
  const visited = new Set();
  const reachedStatuses = new Set(['idle']);
  let exploredTraces = 0;
  let staleDeliveries = 0;

  while (queue.length > 0) {
    const { spec, trace } = queue.shift();
    if (trace.length >= maxSteps) continue;

    for (const action of candidateActions(spec)) {
      const nextSpec = stepSpec(spec, action);
      const nextTrace = [...trace, action];
      exploredTraces += 1;
      if (spec.status === 'pending' && action.type === 'finish' && action.token < spec.activeId) {
        staleDeliveries += 1;
      }

      const worker = createWorker();
      let obs = { status: 'idle', activeId: 0 };
      for (const step of nextTrace) obs = worker.apply(step);

      reachedStatuses.add(nextSpec.status);
      if (obs.status !== nextSpec.status || obs.activeId !== nextSpec.activeId) {
        return {
          ok: false,
          exploredTraces,
          staleDeliveries,
          witness: {
            actions: nextTrace,
            expected: { status: nextSpec.status, activeId: nextSpec.activeId },
            actual: obs,
          },
        };
      }

      if (worker.snapshot) {
        const key = JSON.stringify([nextSpec, worker.snapshot()]);
        if (visited.has(key)) continue;
        visited.add(key);
      }
      queue.push({ spec: nextSpec, trace: nextTrace });
    }
  }

  for (const required of ['pending', 'canceled', 'complete']) {
    if (!reachedStatuses.has(required)) throw new Error(`Vacuous exploration: missed ${required}`);
  }
  return { ok: true, exploredTraces, staleDeliveries, witness: null };
}

function exercise(opaque) {
  function run(mode) {
    return checkWorker(() => {
      const worker = makeWorker(mode);
      return opaque ? { apply: worker.apply } : worker;
    });
  }
  const clean = run('none');
  const dupFault = run('second-duplicate');
  const abaFault = run('aba-stale-token');
  if (!clean.ok) throw new Error('False alarm on valid worker');
  if (dupFault.witness?.actions.length !== 4 || abaFault.witness?.actions.length !== 5) {
    throw new Error('Missed a seeded fault');
  }
  return { clean, dupFault, abaFault };
}

const shallow = checkWorker(() => ({ apply: makeWorker('aba-stale-token').apply }), 4);
console.log(JSON.stringify({ shallow, product: exercise(false), opaque: exercise(true) }));
```

At four steps the faulty worker passes with **zero stale deliveries**. It can start the replacement job but cannot deliver the old result yet. At five steps both search strategies find `start → cancel(1) → reset → start → finish(1)`. They also find the separate duplicate fault at four steps. Detecting one fault is weak evidence about a different trigger.

The opaque run on the correct worker checks all 462 nonempty prefixes through five steps. The snapshot run skips equivalent futures. Neither result covers longer histories or real concurrent schedules.

## Optional tools for an approval workflow

Use the project's installed versions and an isolated directory. These examples deliberately fail. A tool error is inconclusive. Check the actual counterexample.

### fast-check for generated inputs against code

After a scenario question, a user asks about a report. The assistant asks whether to open it. Answering “yes” must leave planning blocked. At each intervening event, context 0 or 1 reaches the ticket handler, while 2 (drafting) or 3 (another ticket) bypasses it. This faulty simulation keeps the old question when both events bypass the handler.

Save as `approval.mjs` beside fast-check 5.0.1 and run `node approval.mjs`. Replace the simulation with a fresh fixture per input for implementation checks. Observe both the recorded approval and permission to plan.

```mjs
import * as fc from 'fast-check';

const context = fc.integer({ min: 0, max: 3 });
const ticketAllows = (prompt, stop) => prompt >= 2 && stop >= 2;
const property = fc.property(context, context, (p, s) => !ticketAllows(p, s));
await fc.assert(property, { seed: 1, numRuns: 50 });
```

Expect `[2, 2]`. Add `path: '1:1:2', endOnFailure: true` to the options to replay this version. The same generator on both Safeword host adapters found a failure on case two and shrank it twice. Shrinking follows the generator's order. For just 16 combinations, enumerate them all for regression coverage.

### Quint for event order

Save as `consent.qnt`. Start after the approval question. The prompt and report may each be missed. Restoration cannot renew consent. Step four delivers the unrelated reply. The invariant forbids a pending approval at that point.

```quint
module consent {
  var phase: int
  var pending: bool
  action init = all { phase' = 0, pending' = true }
  action step = {
    nondet seen = Set(true, false).oneOf()
    all {
      phase' = (if (phase < 4) phase + 1 else phase),
      pending' = (if (phase < 2) pending and not(seen) else pending)
    }
  }
  val safe = phase != 4 or not(pending)
}
```

With Quint 0.35.0, Java 21 and Apalache 0.62.4, compare these checks. The verifier may download its backend on first use.

```sh
quint verify consent.qnt --backend=apalache --invariant=safe --max-steps=3
quint verify consent.qnt --backend=apalache --invariant=safe --max-steps=4
```

The first search ends at restoration. The second finds both events missed. Check the named invariant and trace, since a nonzero exit can also mean a setup failure. [Simulation](https://quint.sh/docs/simulator) samples schedules. In the larger approval trial one sample missed the failure, while additional samples exposed it. Include a direct reply as a separate success control in a real model.
