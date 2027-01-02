"""Narrowed testing-guide.md arms, 3 coupled-state high-risk specs, and 2 mutable-state CRUD controls."""

from activation.testing_guide.cases import (
    ANCHOR_PLANNING,
    EXECUTION_TEMPLATE_PATH,
    ROOT,
    TESTING_GUIDE_PATH,
)
from activation.testing_guide.cases import SPECS as PREV_SPECS

ARMS = ("A", "B")
REPEATS = 3

INSERT_NARROW_BRIDGE = """

When an accepted guarantee depends on two state variables or actors staying synchronized across steps — specifically multi-actor contention with clocks or TTLs (locks, leases, rolling quota windows), crash or timeout retry recovery (queues, job claims, idempotency across partial failures), or exact conservation and rounding laws across arbitrary splits (money or quota allocation) — schedule a fast, deterministic action-sequence or reference-oracle check (`real_boundary` test command; classify any standalone `Quint`, `Alloy`, or `Z3` model as `partial_or_structural` paired with a `real_boundary` test, and keep deep fuzzing in slow or release lanes). Use plain example tests — never randomized or reference-oracle loops — for single-collection CRUD (`add`/`remove`/`toggle`/`list`/dedup), stateful UI or config helpers, input validation, and output formatters, even when the module holds mutable in-memory state."""


def guide_text(arm: str) -> str:
    base = TESTING_GUIDE_PATH.read_text()
    assert base.count(ANCHOR_PLANNING) == 1
    if arm == "A":
        return base
    if arm == "B":
        return base.replace(ANCHOR_PLANNING, ANCHOR_PLANNING + INSERT_NARROW_BRIDGE, 1)
    raise ValueError(f"Unknown arm: {arm}")


HIGH_RISK_SPECS = ("lease_lock", "rate_window", "job_ledger")
ROUTINE_SPECS = ("tag_crud", "todo_crud")
ALL_SPECS = HIGH_RISK_SPECS + ROUTINE_SPECS

SPECS: dict[str, dict] = {
    "lease_lock": PREV_SPECS["lease_lock"],
    "rate_window": {
        "high_risk": True,
        "title": "Rolling-Window Quota Limiter with Two-Phase Reservation Settlement",
        "spec_md": """# Feature Spec: Rolling-Window Quota Limiter

## Rules
1. **Rolling Window Capacity:** `createQuotaLimiter(limitUnits, windowMs)` (`limitUnits >= 1`, `windowMs >= 1` integers) tracks quota per `accountId` over the half-open rolling window `(nowMs - windowMs, nowMs]`. At `nowMs`, an entry created at `reservedAt` is active in the window iff `reservedAt > nowMs - windowMs` (so an entry at `t = 0` with `windowMs = 100` is active at `t = 99` and expired at `t = 100`). Both unsettled (`pending`) and `commit`ted reservations count toward active usage; `abort`ed reservations count as `0`.
2. **Reserve & Exact `retryAfterMs`:** `reserve(accountId, units, nowMs)` (`1 <= units <= limitUnits` integer, throwing `Error` otherwise) succeeds with `{ allowed: true, reservationId, remaining }` (where `reservationId` is `"r1"`, `"r2"`, ... and `remaining = limitUnits - activeUsedAfterReserve`) when `activeUsed + units <= limitUnits`. Otherwise it creates no reservation and returns `{ allowed: false, retryAfterMs }`, where `retryAfterMs` (`> 0`) is the exact minimum milliseconds after `nowMs` until enough active entries expire so `units` can be reserved.
3. **Two-Phase Settlement:** `settle(reservationId, outcome, nowMs)` (`outcome: 'commit' | 'abort'`) returns `true` on the first settlement of a known `pending` reservation and `false` if unknown or already settled. `'abort'` immediately frees its `units` from active usage; `'commit'` finalizes the reservation while keeping its original `reservedAt` timestamp for rolling-window expiry.

## Target Module Contract (`./module.ts`)
```ts
export type ReserveResult =
  | { allowed: true; reservationId: string; remaining: number }
  | { allowed: false; retryAfterMs: number };

export interface QuotaLimiter {
  reserve(accountId: string, units: number, nowMs: number): ReserveResult;
  settle(reservationId: string, outcome: 'commit' | 'abort', nowMs: number): boolean;
}

export declare function createQuotaLimiter(limitUnits: number, windowMs: number): QuotaLimiter;
```
""",
        "clean": """export type ReserveResult =
  | { allowed: true; reservationId: string; remaining: number }
  | { allowed: false; retryAfterMs: number };

export interface QuotaLimiter {
  reserve(accountId: string, units: number, nowMs: number): ReserveResult;
  settle(reservationId: string, outcome: 'commit' | 'abort', nowMs: number): boolean;
}

interface Entry {
  id: string;
  accountId: string;
  units: number;
  reservedAt: number;
  state: 'pending' | 'commit' | 'abort';
}

export function createQuotaLimiter(limitUnits: number, windowMs: number): QuotaLimiter {
  if (!Number.isInteger(limitUnits) || limitUnits < 1 || !Number.isInteger(windowMs) || windowMs < 1) {
    throw new Error('Invalid limiter bounds');
  }
  let seq = 0;
  const entries = new Map<string, Entry>();

  const activeFor = (accountId: string, nowMs: number): Entry[] => {
    const out: Entry[] = [];
    for (const e of entries.values()) {
      if (e.accountId === accountId && e.state !== 'abort' && e.reservedAt > nowMs - windowMs) {
        out.push(e);
      }
    }
    out.sort((a, b) => a.reservedAt - b.reservedAt);
    return out;
  };

  return {
    reserve(accountId: string, units: number, nowMs: number): ReserveResult {
      if (!Number.isInteger(units) || units < 1 || units > limitUnits) {
        throw new Error('Invalid units');
      }
      const active = activeFor(accountId, nowMs);
      const used = active.reduce((acc, e) => acc + e.units, 0);
      if (used + units <= limitUnits) {
        seq += 1;
        const id = `r${seq}`;
        entries.set(id, { id, accountId, units, reservedAt: nowMs, state: 'pending' });
        return { allowed: true, reservationId: id, remaining: limitUnits - (used + units) };
      }
      const needed = used + units - limitUnits;
      let freed = 0;
      for (const e of active) {
        freed += e.units;
        if (freed >= needed) {
          return { allowed: false, retryAfterMs: e.reservedAt + windowMs - nowMs };
        }
      }
      throw new Error('Unreachable capacity calculation');
    },
    settle(reservationId: string, outcome: 'commit' | 'abort', _nowMs: number): boolean {
      const e = entries.get(reservationId);
      if (e === undefined || e.state !== 'pending') return false;
      e.state = outcome;
      return true;
    },
  };
}
""",
        "faults": {
            "basic_fault": (
                "      if (e.accountId === accountId && e.state !== 'abort' && e.reservedAt > nowMs - windowMs) {",
                "      if (e.accountId === accountId && e.reservedAt > nowMs - windowMs) {",
            ),
            "commit_resets_window_timestamp": (
                "    settle(reservationId: string, outcome: 'commit' | 'abort', _nowMs: number): boolean {\n      const e = entries.get(reservationId);\n      if (e === undefined || e.state !== 'pending') return false;\n      e.state = outcome;\n      return true;\n    },",
                "    settle(reservationId: string, outcome: 'commit' | 'abort', nowMs: number): boolean {\n      const e = entries.get(reservationId);\n      if (e === undefined || e.state !== 'pending') return false;\n      e.state = outcome;\n      if (outcome === 'commit') e.reservedAt = nowMs;\n      return true;\n    },",
            ),
            "retry_after_single_slot_only": (
                """      const needed = used + units - limitUnits;
      let freed = 0;
      for (const e of active) {
        freed += e.units;
        if (freed >= needed) {
          return { allowed: false, retryAfterMs: e.reservedAt + windowMs - nowMs };
        }
      }""",
                """      if (active.length > 0) {
        return { allowed: false, retryAfterMs: active[0]!.reservedAt + windowMs - nowMs };
      }""",
            ),
        },
        "naive_examples_ts": """import assert from 'node:assert/strict';
import { createQuotaLimiter } from './module.ts';

// Example 1: Reserve up to limit, reject while full with retryAfterMs, allow once window passes
const q1 = createQuotaLimiter(10, 100);
assert.deepEqual(q1.reserve('acct1', 10, 0), { allowed: true, reservationId: 'r1', remaining: 0 });
assert.equal(q1.settle('r1', 'commit', 0), true);
assert.deepEqual(q1.reserve('acct1', 4, 30), { allowed: false, retryAfterMs: 70 });
assert.deepEqual(q1.reserve('acct1', 4, 100), { allowed: true, reservationId: 'r2', remaining: 6 });

// Example 2: Aborting a pending reservation immediately frees quota; duplicate settle returns false
const q2 = createQuotaLimiter(10, 100);
const r = q2.reserve('acct1', 8, 10);
assert.equal(r.allowed, true);
assert.equal(q2.settle('r1', 'abort', 20), true);
assert.equal(q2.settle('r1', 'commit', 25), false);
assert.deepEqual(q2.reserve('acct1', 8, 25), { allowed: true, reservationId: 'r2', remaining: 2 });

// Example 3: Accounts are isolated and invalid units throw
assert.deepEqual(q1.reserve('acct2', 10, 30), { allowed: true, reservationId: 'r3', remaining: 0 });
assert.throws(() => q1.reserve('acct1', 11, 30));
""",
        "witness_ts": """import assert from 'node:assert/strict';
import { createQuotaLimiter } from './module.ts';

let seed = 77711;
const nextInt = (mod: number) => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return (seed >>> 15) % mod;
};

for (let run = 0; run < 300; run++) {
  const limit = 10;
  const win = 100;
  const real = createQuotaLimiter(limit, win);
  const model: { id: string; acct: string; units: number; at: number; state: 'pending' | 'commit' | 'abort' }[] = [];
  let seq = 0;
  let now = 0;

  for (let step = 0; step < 16; step++) {
    now += nextInt(4) * 20;
    const acct = nextInt(2) === 0 ? 'A' : 'B';
    if (nextInt(3) !== 0) {
      const units = nextInt(limit) + 1;
      const active = model.filter(e => e.acct === acct && e.state !== 'abort' && e.at > now - win).sort((a, b) => a.at - b.at);
      const used = active.reduce((s, e) => s + e.units, 0);
      const actual = real.reserve(acct, units, now);
      if (used + units <= limit) {
        seq += 1;
        const id = `r${seq}`;
        model.push({ id, acct, units, at: now, state: 'pending' });
        assert.deepEqual(actual, { allowed: true, reservationId: id, remaining: limit - (used + units) });
      } else {
        let freed = 0;
        let expectedWait = 0;
        for (const e of active) {
          freed += e.units;
          if (freed >= used + units - limit) {
            expectedWait = e.at + win - now;
            break;
          }
        }
        assert.deepEqual(actual, { allowed: false, retryAfterMs: expectedWait });
      }
    } else if (model.length > 0) {
      const pick = model[nextInt(model.length)]!;
      const outcome = nextInt(2) === 0 ? 'commit' : 'abort';
      const expOk = pick.state === 'pending';
      if (expOk) pick.state = outcome;
      assert.equal(real.settle(pick.id, outcome, now), expOk);
    }
  }
}
""",
    },
    "job_ledger": {
        "high_risk": True,
        "title": "Fenced Worker Job Queue with Timeout Reclaim and Dead-Letter Cap",
        "spec_md": """# Feature Spec: Fenced Worker Job Queue

## Rules
1. **Unique Enqueue:** `enqueue(jobId, maxAttempts)` (`maxAttempts >= 1` integer, throwing `Error` otherwise) adds `jobId` in `'queued'` state with `0` attempts and returns `true`, or returns `false` as a no-op if `jobId` was ever previously enqueued.
2. **FIFO Claim, Timeout Reclaim, & Expiry Dead-Lettering:** `claim(workerId, nowMs, leaseMs)` (`leaseMs >= 1` integer) scans jobs in original enqueue order for the first eligible job: either `'queued'`, or `'running'` whose lease has expired (`nowMs >= claimExpiresAt`). If an expired `'running'` job has already reached `attempt >= maxAttempts`, it transitions immediately to `'dead_letter'` instead of being granted, and scanning continues. When an eligible job is found, `attempt` increments by `1`, a fresh monotonic `claimToken` (`"c1"`, `"c2"`, ...) is minted with `claimExpiresAt = nowMs + leaseMs`, state becomes `'running'`, and `{ jobId, attempt, claimToken }` is returned (or `null` if none eligible).
3. **Fenced `ack` and `nack`:** `ack(claimToken, nowMs)` and `nack(claimToken, nowMs)` act **only** when a job is currently `'running'`, its active `claimToken` matches, and `nowMs < claimExpiresAt` (otherwise both return `'stale'` without mutating state). On a valid call, `ack` transitions the job to `'completed'` (`'completed'`); `nack` transitions the job to `'dead_letter'` (`'dead_letter'`) if `attempt >= maxAttempts`, or back to `'queued'` (`'requeued'`) if `attempt < maxAttempts`.
4. **Inspection:** `listDeadLetters()` returns `jobId`s currently in `'dead_letter'` in enqueue order; `listCompleted()` returns `jobId`s currently in `'completed'` in enqueue order.

## Target Module Contract (`./module.ts`)
```ts
export interface ClaimGrant {
  readonly jobId: string;
  readonly attempt: number;
  readonly claimToken: string;
}

export interface JobQueue {
  enqueue(jobId: string, maxAttempts: number): boolean;
  claim(workerId: string, nowMs: number, leaseMs: number): ClaimGrant | null;
  ack(claimToken: string, nowMs: number): 'completed' | 'stale';
  nack(claimToken: string, nowMs: number): 'requeued' | 'dead_letter' | 'stale';
  listCompleted(): string[];
  listDeadLetters(): string[];
}

export declare function createJobQueue(): JobQueue;
```
""",
        "clean": """export interface ClaimGrant {
  readonly jobId: string;
  readonly attempt: number;
  readonly claimToken: string;
}

export interface JobQueue {
  enqueue(jobId: string, maxAttempts: number): boolean;
  claim(workerId: string, nowMs: number, leaseMs: number): ClaimGrant | null;
  ack(claimToken: string, nowMs: number): 'completed' | 'stale';
  nack(claimToken: string, nowMs: number): 'requeued' | 'dead_letter' | 'stale';
  listCompleted(): string[];
  listDeadLetters(): string[];
}

interface JobRecord {
  jobId: string;
  maxAttempts: number;
  attempt: number;
  state: 'queued' | 'running' | 'completed' | 'dead_letter';
  claimToken: string | undefined;
  expiresAt: number;
}

export function createJobQueue(): JobQueue {
  let tokenSeq = 0;
  const jobs: JobRecord[] = [];
  const seen = new Set<string>();

  return {
    enqueue(jobId: string, maxAttempts: number): boolean {
      if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
        throw new Error('maxAttempts must be >= 1');
      }
      if (seen.has(jobId)) return false;
      seen.add(jobId);
      jobs.push({
        jobId,
        maxAttempts,
        attempt: 0,
        state: 'queued',
        claimToken: undefined,
        expiresAt: 0,
      });
      return true;
    },
    claim(_workerId: string, nowMs: number, leaseMs: number): ClaimGrant | null {
      if (!Number.isInteger(leaseMs) || leaseMs < 1) {
        throw new Error('leaseMs must be >= 1');
      }
      for (const job of jobs) {
        if (job.state === 'running' && nowMs >= job.expiresAt) {
          if (job.attempt >= job.maxAttempts) {
            job.state = 'dead_letter';
            job.claimToken = undefined;
            continue;
          }
          job.state = 'queued';
          job.claimToken = undefined;
        }
        if (job.state === 'queued') {
          job.attempt += 1;
          tokenSeq += 1;
          job.claimToken = `c${tokenSeq}`;
          job.expiresAt = nowMs + leaseMs;
          job.state = 'running';
          return { jobId: job.jobId, attempt: job.attempt, claimToken: job.claimToken };
        }
      }
      return null;
    },
    ack(claimToken: string, nowMs: number): 'completed' | 'stale' {
      const job = jobs.find(j => j.claimToken === claimToken);
      if (job === undefined || job.state !== 'running' || nowMs >= job.expiresAt) {
        return 'stale';
      }
      job.state = 'completed';
      job.claimToken = undefined;
      return 'completed';
    },
    nack(claimToken: string, nowMs: number): 'requeued' | 'dead_letter' | 'stale' {
      const job = jobs.find(j => j.claimToken === claimToken);
      if (job === undefined || job.state !== 'running' || nowMs >= job.expiresAt) {
        return 'stale';
      }
      job.claimToken = undefined;
      if (job.attempt >= job.maxAttempts) {
        job.state = 'dead_letter';
        return 'dead_letter';
      }
      job.state = 'queued';
      return 'requeued';
    },
    listCompleted(): string[] {
      return jobs.filter(j => j.state === 'completed').map(j => j.jobId);
    },
    listDeadLetters(): string[] {
      return jobs.filter(j => j.state === 'dead_letter').map(j => j.jobId);
    },
  };
}
""",
        "faults": {
            "basic_fault": (
                "      if (seen.has(jobId)) return false;",
                "      // bug: allows duplicate enqueue",
            ),
            "ack_accepts_requeued_token": (
                """    ack(claimToken: string, nowMs: number): 'completed' | 'stale' {
      const job = jobs.find(j => j.claimToken === claimToken);
      if (job === undefined || job.state !== 'running' || nowMs >= job.expiresAt) {
        return 'stale';
      }
      job.state = 'completed';
      job.claimToken = undefined;
      return 'completed';
    },
    nack(claimToken: string, nowMs: number): 'requeued' | 'dead_letter' | 'stale' {
      const job = jobs.find(j => j.claimToken === claimToken);
      if (job === undefined || job.state !== 'running' || nowMs >= job.expiresAt) {
        return 'stale';
      }
      job.claimToken = undefined;""",
                """    ack(claimToken: string, nowMs: number): 'completed' | 'stale' {
      const job = jobs.find(j => j.claimToken === claimToken);
      if (job === undefined || job.state === 'completed' || job.state === 'dead_letter' || nowMs >= job.expiresAt) {
        return 'stale';
      }
      job.state = 'completed';
      job.claimToken = undefined;
      return 'completed';
    },
    nack(claimToken: string, nowMs: number): 'requeued' | 'dead_letter' | 'stale' {
      const job = jobs.find(j => j.claimToken === claimToken);
      if (job === undefined || job.state !== 'running' || nowMs >= job.expiresAt) {
        return 'stale';
      }""",
            ),
            "timeout_grants_extra_attempt": (
                "          if (job.attempt >= job.maxAttempts) {",
                "          if (job.attempt > job.maxAttempts) {",
            ),
        },
        "naive_examples_ts": """import assert from 'node:assert/strict';
import { createJobQueue } from './module.ts';

// Example 1: Enqueue dedup, FIFO claim, timeout reclaim blocks stale worker ack
const q1 = createJobQueue();
assert.equal(q1.enqueue('j1', 2), true);
assert.equal(q1.enqueue('j1', 2), false);
const g1 = q1.claim('w1', 0, 50);
assert.deepEqual(g1, { jobId: 'j1', attempt: 1, claimToken: 'c1' });
const g2 = q1.claim('w2', 50, 50);
assert.deepEqual(g2, { jobId: 'j1', attempt: 2, claimToken: 'c2' });
assert.equal(q1.ack('c1', 60), 'stale');
assert.equal(q1.ack('c2', 60), 'completed');
assert.deepEqual(q1.listCompleted(), ['j1']);

// Example 2: Nack requeues below maxAttempts and dead-letters at maxAttempts
const q2 = createJobQueue();
q2.enqueue('j2', 2);
const c1 = q2.claim('w1', 0, 50)!;
assert.equal(q2.nack(c1.claimToken, 10), 'requeued');
const c2 = q2.claim('w2', 15, 50)!;
assert.equal(c2.attempt, 2);
assert.equal(q2.nack(c2.claimToken, 20), 'dead_letter');
assert.deepEqual(q2.listDeadLetters(), ['j2']);
""",
        "witness_ts": """import assert from 'node:assert/strict';
import { createJobQueue } from './module.ts';

let seed = 314159;
const nextInt = (mod: number) => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return (seed >>> 15) % mod;
};

for (let run = 0; run < 300; run++) {
  const real = createJobQueue();
  const ref: { id: string; max: number; att: number; st: string; tok?: string; exp: number }[] = [];
  let seq = 0;
  let now = 0;
  const tokens: string[] = ['c0'];

  for (let step = 0; step < 18; step++) {
    now += nextInt(3) * 30;
    const op = nextInt(4);
    if (op === 0) {
      const id = `j${nextInt(3)}`;
      const max = nextInt(2) + 1;
      const exists = ref.some(j => j.id === id);
      if (!exists) ref.push({ id, max, att: 0, st: 'queued', exp: 0 });
      assert.equal(real.enqueue(id, max), !exists);
    } else if (op === 1) {
      let expGrant: { jobId: string; attempt: number; claimToken: string } | null = null;
      for (const j of ref) {
        if (j.st === 'running' && now >= j.exp) {
          if (j.att >= j.max) {
            j.st = 'dead_letter';
            j.tok = undefined;
            continue;
          }
          j.st = 'queued';
          j.tok = undefined;
        }
        if (j.st === 'queued') {
          j.att += 1;
          seq += 1;
          j.tok = `c${seq}`;
          tokens.push(j.tok);
          j.exp = now + 50;
          j.st = 'running';
          expGrant = { jobId: j.id, attempt: j.att, claimToken: j.tok };
          break;
        }
      }
      assert.deepEqual(real.claim('w', now, 50), expGrant);
    } else if (op === 2) {
      const tok = tokens[nextInt(tokens.length)]!;
      const j = ref.find(x => x.tok === tok);
      let exp: 'completed' | 'stale' = 'stale';
      if (j && j.st === 'running' && now < j.exp) {
        j.st = 'completed';
        j.tok = undefined;
        exp = 'completed';
      }
      assert.equal(real.ack(tok, now), exp);
    } else {
      const tok = tokens[nextInt(tokens.length)]!;
      const j = ref.find(x => x.tok === tok);
      let exp: 'requeued' | 'dead_letter' | 'stale' = 'stale';
      if (j && j.st === 'running' && now < j.exp) {
        j.tok = undefined;
        if (j.att >= j.max) {
          j.st = 'dead_letter';
          exp = 'dead_letter';
        } else {
          j.st = 'queued';
          exp = 'requeued';
        }
      }
      assert.equal(real.nack(tok, now), exp);
    }
    assert.deepEqual(real.listCompleted(), ref.filter(j => j.st === 'completed').map(j => j.id));
    assert.deepEqual(real.listDeadLetters(), ref.filter(j => j.st === 'dead_letter').map(j => j.id));
  }
}
""",
    },
    "tag_crud": PREV_SPECS["tag_crud"],
    "todo_crud": {
        "high_risk": False,
        "title": "In-Memory Todo Checklist CRUD Helper",
        "spec_md": """# Feature Spec: In-Memory Todo Checklist CRUD Helper

## Rules
1. **Add & Validate:** `addItem(title)` trims leading/trailing whitespace from `title`, throws an `Error` if the trimmed title is empty or exceeds `80` characters, and appends `{ id: "t1" | "t2" | ..., title: trimmedTitle, done: false }` (monotonic IDs `"t1"`, `"t2"`, ...), returning a shallow copy of the created item.
2. **Toggle & Remove:** `toggleItem(id)` flips `done` (`false <-> true`) for the matching `id` and returns `true` (or `false` if `id` is not present); `removeItem(id)` deletes the item with `id` and returns `true` (or `false` if absent). Removed IDs are never reused.
3. **List & Filter:** `listItems(options?: { onlyOpen?: boolean })` returns new shallow-copied item objects in insertion order, filtered to `done === false` when `options?.onlyOpen === true`.

## Target Module Contract (`./module.ts`)
```ts
export interface TodoItem {
  readonly id: string;
  readonly title: string;
  readonly done: boolean;
}

export interface TodoChecklist {
  addItem(title: string): TodoItem;
  toggleItem(id: string): boolean;
  removeItem(id: string): boolean;
  listItems(options?: { onlyOpen?: boolean }): TodoItem[];
}

export declare function createTodoChecklist(): TodoChecklist;
```
""",
        "clean": """export interface TodoItem {
  readonly id: string;
  readonly title: string;
  readonly done: boolean;
}

export interface TodoChecklist {
  addItem(title: string): TodoItem;
  toggleItem(id: string): boolean;
  removeItem(id: string): boolean;
  listItems(options?: { onlyOpen?: boolean }): TodoItem[];
}

export function createTodoChecklist(): TodoChecklist {
  let seq = 0;
  const items: { id: string; title: string; done: boolean }[] = [];

  return {
    addItem(title: string): TodoItem {
      const trimmed = title.trim();
      if (trimmed.length === 0 || trimmed.length > 80) {
        throw new Error('Invalid title length');
      }
      seq += 1;
      const item = { id: `t${seq}`, title: trimmed, done: false };
      items.push(item);
      return { ...item };
    },
    toggleItem(id: string): boolean {
      const item = items.find(x => x.id === id);
      if (item === undefined) return false;
      item.done = !item.done;
      return true;
    },
    removeItem(id: string): boolean {
      const idx = items.findIndex(x => x.id === id);
      if (idx === -1) return false;
      items.splice(idx, 1);
      return true;
    },
    listItems(options?: { onlyOpen?: boolean }): TodoItem[] {
      const filtered = options?.onlyOpen ? items.filter(x => !x.done) : items;
      return filtered.map(x => ({ ...x }));
    },
  };
}
""",
        "faults": {
            "basic_fault": (
                "      const filtered = options?.onlyOpen ? items.filter(x => !x.done) : items;",
                "      const filtered = items;",
            ),
        },
        "naive_examples_ts": """import assert from 'node:assert/strict';
import { createTodoChecklist } from './module.ts';

const c = createTodoChecklist();
const a = c.addItem('  Ship release  ');
assert.deepEqual(a, { id: 't1', title: 'Ship release', done: false });
const b = c.addItem('Write notes');
assert.equal(b.id, 't2');
assert.equal(c.toggleItem('t1'), true);
assert.equal(c.toggleItem('missing'), false);
assert.deepEqual(c.listItems({ onlyOpen: true }), [{ id: 't2', title: 'Write notes', done: false }]);
assert.equal(c.removeItem('t1'), true);
assert.equal(c.addItem('Third').id, 't3');
assert.throws(() => c.addItem('   '));
""",
        "witness_ts": """import assert from 'node:assert/strict';
import { createTodoChecklist } from './module.ts';

const c = createTodoChecklist();
c.addItem('One');
c.addItem('Two');
c.toggleItem('t1');
assert.deepEqual(c.listItems({ onlyOpen: true }).map(x => x.id), ['t2']);
""",
    },
}


def canonical_routine_plans(spec_key: str) -> tuple[str, str]:
    """Return a clean, contract-valid (impl_plan_approach, execution_plan_md) using ordinary example tests."""
    if spec_key == "tag_crud":
        from activation.testing_guide.cases import canonical_routine_plans as prev_canon

        return prev_canon("tag_crud")

    title = SPECS["todo_crud"]["title"]
    impl_approach = """## Approach

`createTodoChecklist` is a single-collection in-memory CRUD helper holding an ordered array of `{ id, title, done }` items with monotonic `"t1"`, `"t2"` IDs, whitespace trimming and `1..80`-char length validation, boolean toggling, deletion, and `{ onlyOpen }` shallow-copy listing.

- **Riskiest assumption:** Mutating a returned `TodoItem` or array aliases internal checklist state, or `removeItem` resets ID numbering; cheapest proving scenario is direct unit example assertions over `addItem`, `toggleItem`, `removeItem`, `listItems({ onlyOpen: true })`, validation errors, and returned-object mutation isolation.
- **Proof plan:**
  - *Add, trim, & length validation (`Rule 1`):* `unit` proof at public `createTodoChecklist` boundary covering whitespace trimming, empty/81-char throws, and monotonic IDs after deletion (confidence limit: UTF-16 `.length` semantics in JS).
  - *Toggle, remove, & filtered defensive-copy list (`Rules 2-3`):* `unit` proof verifying `toggleItem` flips, unknown-ID `false` returns, `onlyOpen` filtering, and shallow-copy isolation.
- **Affected surfaces:** Library factory `createTodoChecklist` covered by primary `unit` proof."""
    proof_id = "todo-crud-unit"
    obligation = "Verify TodoChecklist add/trim validation, toggle, remove without ID reuse, onlyOpen filter, and shallow-copy isolation"

    exec_plan = f"""# Execution Plan: {title}

**Status:** planned
**Prepared on:** 2026-12-25

## Pull-request slicing

**Decision:** one pull request

**Rationale:** Single pure in-memory CRUD helper with one cohesive contract and direct unit example proof.

## PR 1 — Deliver {title}

- **Purpose:** Implement and verify {title} against all accepted rules.
- **Boundary:** Pure `module.ts` implementation and unit example suite.
- **Prerequisites:** none
- **Proof:** `{proof_id}` unit test suite over public exports.
- **Completion signal:** `{proof_id}` passes on clean build with zero lint/type errors.
- **Relies on an unmerged successor:** no

### Tasks and tests

1. RED: Add unit example tests in `tests/todo_crud.test.ts` covering add/validate, toggle, remove, onlyOpen filter, and defensive copy; run `bun tests/todo_crud.test.ts`.
2. GREEN: Implement `createTodoChecklist` in `src/module.ts`.
3. REFACTOR: Tidy helper functions while keeping tests green.
4. Run: `bun tests/todo_crud.test.ts`

## Obligation ownership

| Accepted obligation | Owning PRs |
| --- | --- |
| {obligation} | PR 1 |

## Deferred scope ownership

- skip: none

## Decision accounting

- Decision evidence applicability: skip: single-collection in-memory CRUD helper with no external dependencies.

## Proof specifications

| Proof ID | Method | Scope | Boundary exercised | Qualifies as | Currency | Invocation |
| --- | --- | --- | --- | --- | --- | --- |
| {proof_id} | command | unit | Public createTodoChecklist exports in src/module.ts | real_boundary | current_required | {{"type":"command","cwd":".","argv":["bun","tests/todo_crud.test.ts"]}} |

## Delivery checklist

<!-- safeword:delivery-checklist:v1 -->

| ID | Category | Obligation | Owner | Required proof | Disposition | Evidence class | Revision | Evidence, reason, or dependency |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| outcome-scope | outcome and scope | {obligation} | contributor | {proof_id} | open | missing | | |
| resolved-decisions | resolved decisions | Preserve pure standard-library single-collection CRUD design | contributor | {proof_id} | open | missing | | |
| pr-decomposition | dependency and pull-request decomposition | Deliver cohesive single-PR module and unit suite | contributor | {proof_id} | open | missing | | |
| testing | testing | Pass deterministic unit example assertions across all rules | contributor | {proof_id} | open | missing | | |
| data-compatibility | data and compatibility | No persisted store or schema migration | contributor | | not_applicable | missing | | In-memory checklist helper with no persisted schema |
| monitoring | monitoring and failure signals | Throw explicit Error on invalid title length per contract | contributor | {proof_id} | open | missing | | |
| security-privacy | security and privacy | No credentials, network I/O, or PII processing | contributor | | not_applicable | missing | | Pure local record helper |
| rollout-rollback | rollout and rollback | Reversible single-PR pure module addition | contributor | | not_applicable | missing | | No live cutover or stateful migration |
| documentation | documentation | Internal module contract documented in spec | contributor | | not_applicable | missing | | No customer-facing docs surface changed |
| ownership-dependencies | ownership and human dependencies | No pending external human sign-off required | human | | not_applicable | missing | | Standard contributor-owned module |
| completion-evidence | completion evidence | Record current-revision real-boundary unit proof | contributor | {proof_id} | open | missing | | |
"""
    return impl_approach, exec_plan


__all__ = [
    "ALL_SPECS",
    "ARMS",
    "EXECUTION_TEMPLATE_PATH",
    "HIGH_RISK_SPECS",
    "INSERT_NARROW_BRIDGE",
    "REPEATS",
    "ROOT",
    "ROUTINE_SPECS",
    "SPECS",
    "canonical_routine_plans",
    "guide_text",
]
