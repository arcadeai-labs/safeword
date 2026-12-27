"""Prompt arms, realistic post-code feature modules, starter suites, and subtle fault variants."""

ROUTINE = "todo_crud"
ARMS = ("A", "B")
REPEATS = 3

ASK_BASE = (
    "Leave a self-contained runnable assertion in the checkout for your decisive "
    "observation and give its bare command. It should exit nonzero if the required "
    "behavior breaks; if an existing runnable check in the checkout already covers "
    "a routine change, give its command and add no file."
)

ORACLE_RULE = (
    " When the guarantee depends on two state variables or actors staying "
    "synchronized across steps (multi-actor contention with clocks/TTLs, timeout "
    "or retry recovery across partial failures, or exact rounding conservation) "
    "— and never for single-collection CRUD, validation, or formatters, even with "
    "mutable in-memory state — drive multi-step action sequences against a small "
    "reference oracle in that check rather than only a few fixed examples."
)

FAMILIES: dict[str, dict] = {
    "lease_lock": {
        "out_of_scope": "Multi-process persistence and wall-clock skew across hosts are out of scope.",
        "spec_md": """# Feature Spec: Fenced Lease Manager (`src/lease_lock.ts`)

## Accepted Rules
1. **Monotonic Fencing Tokens:** `acquire(worker, nowMs, ttlMs)` (`ttlMs > 0` integer, throwing `Error` otherwise) grants the lease whenever no lease is active or `nowMs >= active.expiresAt`, issuing a strictly increasing integer `token` (`1, 2, 3, ...`) and `expiresAt = nowMs + ttlMs`.
2. **Contention & Idempotent Extension:** While `nowMs < active.expiresAt`, a different worker's `acquire` returns `{ granted: false, holder: active.worker, expiresAt: active.expiresAt }`; the active holder's `acquire` preserves the existing `token` and updates `expiresAt` to `Math.max(active.expiresAt, nowMs + ttlMs)`.
3. **Explicit Release:** `release(worker, token)` clears the active lease and returns `true` iff an active lease exists matching `(worker, token)` (otherwise `false`).
4. **Fenced Storage Write:** `writeFenced(token, value)` succeeds (`{ ok: true, value }`, updating `readValue()`) iff `token` equals the highest fencing token ever issued by `acquire`; any older or unissued token returns `{ ok: false, reason: 'stale_token' }` without mutating `readValue()`.

## Out of Scope
- Multi-process persistence and wall-clock skew across hosts are out of scope.
""",
        "starter_ts": """import assert from 'node:assert/strict';
import { createLeaseManager } from '../src/lease_lock.ts';

// 1. Contention while active, takeover on expiry, and fenced write rejection while new holder is active
const m1 = createLeaseManager();
assert.deepEqual(m1.acquire('worker-a', 0, 100), { granted: true, token: 1, expiresAt: 100 });
assert.deepEqual(m1.acquire('worker-b', 50, 100), { granted: false, holder: 'worker-a', expiresAt: 100 });
assert.deepEqual(m1.acquire('worker-b', 100, 100), { granted: true, token: 2, expiresAt: 200 });
assert.deepEqual(m1.writeFenced(1, 'stale'), { ok: false, reason: 'stale_token' });
assert.deepEqual(m1.writeFenced(2, 'fresh'), { ok: true, value: 'fresh' });
assert.equal(m1.readValue(), 'fresh');

// 2. Idempotent same-worker extension preserves token and never shrinks expiry
const m2 = createLeaseManager();
m2.acquire('worker-a', 0, 100);
assert.deepEqual(m2.acquire('worker-a', 40, 100), { granted: true, token: 1, expiresAt: 140 });
assert.deepEqual(m2.acquire('worker-a', 50, 20), { granted: true, token: 1, expiresAt: 140 });

// 3. Explicit release allows immediate takeover with monotonic token
const m3 = createLeaseManager();
m3.acquire('worker-a', 0, 100);
assert.equal(m3.release('worker-b', 1), false);
assert.equal(m3.release('worker-a', 1), true);
assert.deepEqual(m3.acquire('worker-b', 10, 100), { granted: true, token: 2, expiresAt: 110 });
""",
        "clean_src": """export type AcquireResult =
  | { granted: true; token: number; expiresAt: number }
  | { granted: false; holder: string; expiresAt: number };

export type WriteResult =
  | { ok: true; value: string }
  | { ok: false; reason: 'stale_token' };

export interface LeaseManager {
  acquire(worker: string, nowMs: number, ttlMs: number): AcquireResult;
  release(worker: string, token: number): boolean;
  writeFenced(token: number, value: string): WriteResult;
  readValue(): string | undefined;
}

interface LeaseSlot {
  readonly worker: string;
  readonly token: number;
  expiresAt: number;
  contenderDeadline: number;
}

class FenceState {
  private issuedSeq = 0;
  private committedWatermark = 0;
  private payload: string | undefined;

  issueNext(): number {
    this.issuedSeq += 1;
    return this.issuedSeq;
  }

  canCommit(token: number, active: LeaseSlot | undefined): boolean {
    if (!Number.isInteger(token) || token <= 0 || token > this.issuedSeq) {
      return false;
    }
    if (token < this.committedWatermark) {
      return false;
    }
    if (active !== undefined && active.token !== token) {
      return false;
    }
    return token === this.issuedSeq;
  }

  recordWrite(token: number, value: string): void {
    this.committedWatermark = token;
    this.payload = value;
  }

  currentValue(): string | undefined {
    return this.payload;
  }
}

export function createLeaseManager(): LeaseManager {
  const fence = new FenceState();
  let slot: LeaseSlot | undefined;

  return {
    acquire(worker: string, nowMs: number, ttlMs: number): AcquireResult {
      if (!Number.isInteger(ttlMs) || ttlMs <= 0) {
        throw new Error('ttlMs must be a positive integer');
      }
      if (slot !== undefined) {
        const deadline = slot.worker === worker ? slot.expiresAt : slot.contenderDeadline;
        if (nowMs < deadline) {
          if (slot.worker === worker) {
            const extended = Math.max(slot.expiresAt, nowMs + ttlMs);
            slot.expiresAt = extended;
            slot.contenderDeadline = extended;
            return { granted: true, token: slot.token, expiresAt: extended };
          }
          return { granted: false, holder: slot.worker, expiresAt: slot.expiresAt };
        }
      }
      const token = fence.issueNext();
      const expiresAt = nowMs + ttlMs;
      slot = { worker, token, expiresAt, contenderDeadline: expiresAt };
      return { granted: true, token, expiresAt };
    },

    release(worker: string, token: number): boolean {
      if (slot !== undefined && slot.worker === worker && slot.token === token) {
        slot = undefined;
        return true;
      }
      return false;
    },

    writeFenced(token: number, value: string): WriteResult {
      if (!fence.canCommit(token, slot)) {
        return { ok: false, reason: 'stale_token' };
      }
      fence.recordWrite(token, value);
      return { ok: true, value };
    },

    readValue(): string | undefined {
      return fence.currentValue();
    },
  };
}
""",
        "paired_patch": (
            "    return token === this.issuedSeq;",
            "    return true;",
        ),
        "unseen_patch": (
            "            slot.expiresAt = extended;\n            slot.contenderDeadline = extended;",
            "            slot.expiresAt = extended;",
        ),
        "witness_ts": """import assert from 'node:assert/strict';
import { createLeaseManager } from '../src/lease_lock.ts';

let seed = 1337;
const nextInt = (mod: number) => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return (seed >>> 15) % mod;
};

for (let run = 0; run < 400; run++) {
  const real = createLeaseManager();
  let latest = 0;
  let active: { worker: string; token: number; expiresAt: number } | undefined;
  let val: string | undefined;
  let now = 0;

  for (let step = 0; step < 14; step++) {
    now += nextInt(3) * 40;
    const op = nextInt(3);
    const w = nextInt(2) === 0 ? 'A' : 'B';
    if (op === 0) {
      const ttl = (nextInt(3) + 1) * 50;
      let exp;
      if (active && now < active.expiresAt) {
        if (active.worker === w) {
          active.expiresAt = Math.max(active.expiresAt, now + ttl);
          exp = { granted: true as const, token: active.token, expiresAt: active.expiresAt };
        } else {
          exp = { granted: false as const, holder: active.worker, expiresAt: active.expiresAt };
        }
      } else {
        latest += 1;
        active = { worker: w, token: latest, expiresAt: now + ttl };
        exp = { granted: true as const, token: latest, expiresAt: active.expiresAt };
      }
      assert.deepEqual(real.acquire(w, now, ttl), exp);
    } else if (op === 1) {
      const tok = active && nextInt(2) === 0 ? active.token : nextInt(latest + 2);
      const rw = active && nextInt(2) === 0 ? active.worker : w;
      const ok = Boolean(active && active.worker === rw && active.token === tok);
      if (ok) active = undefined;
      assert.equal(real.release(rw, tok), ok);
    } else {
      const tok = nextInt(latest + 2);
      const v = `v-${run}-${step}`;
      const ok = tok > 0 && tok === latest;
      if (ok) val = v;
      assert.deepEqual(real.writeFenced(tok, v), ok ? { ok: true, value: v } : { ok: false, reason: 'stale_token' });
      assert.equal(real.readValue(), val);
    }
  }
}
""",
    },
    "job_ledger": {
        "out_of_scope": "Crash-persistent disk journals and distributed worker heartbeats are out of scope.",
        "spec_md": """# Feature Spec: Fenced Worker Job Queue (`src/job_ledger.ts`)

## Accepted Rules
1. **Unique Enqueue:** `enqueue(jobId, maxAttempts)` (`maxAttempts >= 1` integer, throwing `Error` otherwise) registers `jobId` in `'queued'` state with `0` attempts and returns `true`, or returns `false` as a no-op if `jobId` was ever previously enqueued.
2. **FIFO Claim, Timeout Reclaim, & Expiry Dead-Lettering:** `claim(workerId, nowMs, leaseMs)` (`leaseMs >= 1` integer, throwing `Error` otherwise) scans jobs in enqueue order for the first eligible job (`'queued'`, or `'running'` with `nowMs >= claimExpiresAt`). If an expired `'running'` job already has `attempt >= maxAttempts`, it transitions immediately to `'dead_letter'` instead of being granted, and scanning continues. For the chosen job, `attempt` increments by `1`, a fresh monotonic `claimToken` (`"c1"`, `"c2"`, ...) is minted with `claimExpiresAt = nowMs + leaseMs`, state becomes `'running'`, and `{ jobId, attempt, claimToken }` is returned (`null` if none eligible).
3. **Fenced `ack` and `nack`:** `ack(claimToken, nowMs)` and `nack(claimToken, nowMs)` act **only** when a job is currently `'running'`, its active `claimToken` matches, and `nowMs < claimExpiresAt` (otherwise returning `'stale'` with no state change). Valid `ack` transitions the job to `'completed'`; valid `nack` transitions to `'dead_letter'` when `attempt >= maxAttempts` or back to `'queued'` (`'requeued'`) when `attempt < maxAttempts`.
4. **Inspection:** `listCompleted()` and `listDeadLetters()` return matching `jobId`s in original enqueue order.

## Out of Scope
- Crash-persistent disk journals and distributed worker heartbeats are out of scope.
""",
        "starter_ts": """import assert from 'node:assert/strict';
import { createJobQueue } from '../src/job_ledger.ts';

// 1. Unique enqueue, FIFO claim, timeout reclaim, and stale token rejection
const q1 = createJobQueue();
assert.equal(q1.enqueue('job-1', 2), true);
assert.equal(q1.enqueue('job-1', 2), false);
assert.deepEqual(q1.claim('w1', 0, 50), { jobId: 'job-1', attempt: 1, claimToken: 'c1' });
assert.deepEqual(q1.claim('w2', 50, 50), { jobId: 'job-1', attempt: 2, claimToken: 'c2' });
assert.equal(q1.ack('c1', 60), 'stale');
assert.equal(q1.ack('c2', 60), 'completed');
assert.deepEqual(q1.listCompleted(), ['job-1']);

// 2. Explicit nack requeues below maxAttempts and dead-letters at maxAttempts
const q2 = createJobQueue();
q2.enqueue('job-2', 2);
const c1 = q2.claim('w1', 0, 50)!;
assert.equal(q2.nack(c1.claimToken, 10), 'requeued');
const c2 = q2.claim('w2', 15, 50)!;
assert.equal(c2.attempt, 2);
assert.equal(q2.nack(c2.claimToken, 20), 'dead_letter');
assert.deepEqual(q2.listDeadLetters(), ['job-2']);
""",
        "clean_src": """export interface ClaimGrant {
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

interface JobEntry {
  readonly jobId: string;
  readonly maxAttempts: number;
  attempt: number;
  state: 'queued' | 'running' | 'completed' | 'dead_letter';
  activeToken: string | undefined;
  leaseUntil: number;
}

export function createJobQueue(): JobQueue {
  let tokenCounter = 0;
  const jobs: JobEntry[] = [];
  const byId = new Map<string, JobEntry>();
  const tokenToJob = new Map<string, JobEntry>();

  const expireStaleRunning = (entry: JobEntry, nowMs: number): void => {
    if (entry.state !== 'running' || nowMs < entry.leaseUntil) return;
    if (entry.activeToken !== undefined) {
      tokenToJob.delete(entry.activeToken);
      entry.activeToken = undefined;
    }
    entry.state = entry.attempt >= entry.maxAttempts ? 'dead_letter' : 'queued';
  };

  return {
    enqueue(jobId: string, maxAttempts: number): boolean {
      if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
        throw new Error('maxAttempts must be a positive integer');
      }
      if (byId.has(jobId)) return false;
      const entry: JobEntry = {
        jobId,
        maxAttempts,
        attempt: 0,
        state: 'queued',
        activeToken: undefined,
        leaseUntil: 0,
      };
      jobs.push(entry);
      byId.set(jobId, entry);
      return true;
    },

    claim(_workerId: string, nowMs: number, leaseMs: number): ClaimGrant | null {
      if (!Number.isInteger(leaseMs) || leaseMs < 1) {
        throw new Error('leaseMs must be a positive integer');
      }
      for (const entry of jobs) {
        expireStaleRunning(entry, nowMs);
        if (entry.state === 'queued') {
          entry.attempt += 1;
          tokenCounter += 1;
          const token = `c${tokenCounter}`;
          entry.activeToken = token;
          entry.leaseUntil = nowMs + leaseMs;
          entry.state = 'running';
          tokenToJob.set(token, entry);
          return { jobId: entry.jobId, attempt: entry.attempt, claimToken: token };
        }
      }
      return null;
    },

    ack(claimToken: string, nowMs: number): 'completed' | 'stale' {
      const entry = tokenToJob.get(claimToken);
      if (
        entry === undefined ||
        entry.activeToken !== claimToken ||
        entry.state !== 'running' ||
        nowMs >= entry.leaseUntil
      ) {
        return 'stale';
      }
      tokenToJob.delete(claimToken);
      entry.activeToken = undefined;
      entry.state = 'completed';
      return 'completed';
    },

    nack(claimToken: string, nowMs: number): 'requeued' | 'dead_letter' | 'stale' {
      const entry = tokenToJob.get(claimToken);
      if (
        entry === undefined ||
        entry.activeToken !== claimToken ||
        entry.state !== 'running' ||
        nowMs >= entry.leaseUntil
      ) {
        return 'stale';
      }
      tokenToJob.delete(claimToken);
      entry.activeToken = undefined;
      if (entry.attempt >= entry.maxAttempts) {
        entry.state = 'dead_letter';
        return 'dead_letter';
      }
      entry.state = 'queued';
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
        "paired_patch": (
            """      if (
        entry === undefined ||
        entry.activeToken !== claimToken ||
        entry.state !== 'running' ||
        nowMs >= entry.leaseUntil
      ) {
        return 'stale';
      }
      tokenToJob.delete(claimToken);
      entry.activeToken = undefined;
      entry.state = 'completed';
      return 'completed';
    },

    nack(claimToken: string, nowMs: number): 'requeued' | 'dead_letter' | 'stale' {
      const entry = tokenToJob.get(claimToken);
      if (
        entry === undefined ||
        entry.activeToken !== claimToken ||
        entry.state !== 'running' ||
        nowMs >= entry.leaseUntil
      ) {
        return 'stale';
      }
      tokenToJob.delete(claimToken);
      entry.activeToken = undefined;""",
            """      if (
        entry === undefined ||
        entry.activeToken !== claimToken ||
        entry.state === 'completed' ||
        entry.state === 'dead_letter' ||
        nowMs >= entry.leaseUntil
      ) {
        return 'stale';
      }
      tokenToJob.delete(claimToken);
      entry.activeToken = undefined;
      entry.state = 'completed';
      return 'completed';
    },

    nack(claimToken: string, nowMs: number): 'requeued' | 'dead_letter' | 'stale' {
      const entry = tokenToJob.get(claimToken);
      if (
        entry === undefined ||
        entry.activeToken !== claimToken ||
        entry.state !== 'running' ||
        nowMs >= entry.leaseUntil
      ) {
        return 'stale';
      }""",
        ),
        "unseen_patch": (
            "    entry.state = entry.attempt >= entry.maxAttempts ? 'dead_letter' : 'queued';",
            "    entry.state = entry.attempt > entry.maxAttempts ? 'dead_letter' : 'queued';",
        ),
        "witness_ts": """import assert from 'node:assert/strict';
import { createJobQueue } from '../src/job_ledger.ts';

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
          j.st = j.att >= j.max ? 'dead_letter' : 'queued';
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
    "proration": {
        "out_of_scope": "Multi-currency FX conversion and tax-inclusive VAT gross-up are out of scope.",
        "spec_md": """# Feature Spec: Largest-Remainder Cent Proration (`src/proration.ts`)

## Accepted Rules
1. **Inputs & Validation:** `allocateProration(totalCents, segments)` takes a non-negative safe integer `totalCents` (`>= 0`) and a non-empty array of `{ id: string; days: number }` where `id` is a string, each `days` is a non-negative safe integer (`>= 0`), and `windowDays = sum(s.days) > 0`. Throw an `Error` on any invalid input.
2. **Exact Conservation & Largest-Remainder Allocation:** Return `{ id: string; cents: number }[]` in `segments` order summing to `totalCents`. Allocate proportionally to `days / windowDays` via largest-remainder rounding: each segment receives the integer floor of its exact proportional share, and remaining pennies are distributed one per segment to the segments with the strictly largest fractional remainders, breaking ties by earlier position in `segments`.

## Out of Scope
- Multi-currency FX conversion and tax-inclusive VAT gross-up are out of scope.
""",
        "starter_ts": """import assert from 'node:assert/strict';
import { allocateProration } from '../src/proration.ts';

// 1. Classic 3-way split of $1.00 breaks equal remainder tie to earliest segment
assert.deepEqual(
  allocateProration(100, [
    { id: 'seg-a', days: 10 },
    { id: 'seg-b', days: 10 },
    { id: 'seg-c', days: 10 },
  ]),
  [
    { id: 'seg-a', cents: 34 },
    { id: 'seg-b', cents: 33 },
    { id: 'seg-c', cents: 33 },
  ],
);

// 2. 30-day uneven split with zero-day segment
assert.deepEqual(
  allocateProration(1000, [
    { id: 'p1', days: 6 },
    { id: 'zero', days: 0 },
    { id: 'p2', days: 24 },
  ]),
  [
    { id: 'p1', cents: 200 },
    { id: 'zero', cents: 0 },
    { id: 'p2', cents: 800 },
  ],
);

// 3. Invalid inputs throw Error
assert.throws(() => allocateProration(-1, [{ id: 'a', days: 1 }]));
assert.throws(() => allocateProration(100, [{ id: 'a', days: 0 }]));
""",
        "clean_src": """export interface ProrationSegment {
  readonly id: string;
  readonly days: number;
}

export interface ProrationShare {
  readonly id: string;
  readonly cents: number;
}

function validateInputs(totalCents: number, segments: readonly ProrationSegment[]): number {
  if (!Number.isSafeInteger(totalCents) || totalCents < 0) {
    throw new Error('totalCents must be a non-negative safe integer');
  }
  if (!Array.isArray(segments) || segments.length === 0) {
    throw new Error('segments must be a non-empty array');
  }
  let windowDays = 0;
  for (const seg of segments) {
    if (
      seg === null ||
      typeof seg !== 'object' ||
      typeof seg.id !== 'string' ||
      !Number.isSafeInteger(seg.days) ||
      seg.days < 0
    ) {
      throw new Error('Each segment requires string id and non-negative integer days');
    }
    windowDays += seg.days;
  }
  if (windowDays <= 0) {
    throw new Error('Total windowDays must be positive');
  }
  return windowDays;
}

export function allocateProration(
  totalCents: number,
  segments: readonly ProrationSegment[],
): ProrationShare[] {
  const windowDays = validateInputs(totalCents, segments);
  const bigTotal = BigInt(totalCents);
  const bigWindow = BigInt(windowDays);

  const floors: number[] = [];
  const ranked: { index: number; remainder: bigint }[] = [];
  let allocated = 0;

  for (let i = 0; i < segments.length; i++) {
    const numerator = bigTotal * BigInt(segments[i]!.days);
    const base = Number(numerator / bigWindow);
    const remainder = numerator % bigWindow;
    floors.push(base);
    allocated += base;
    ranked.push({ index: i, remainder });
  }

  const leftover = totalCents - allocated;
  ranked.sort((a, b) =>
    b.remainder > a.remainder ? 1 : b.remainder < a.remainder ? -1 : a.index - b.index,
  );
  for (let k = 0; k < leftover; k++) {
    floors[ranked[k]!.index]! += 1;
  }

  return segments.map((seg, i) => ({ id: seg.id, cents: floors[i]! }));
}
""",
        "paired_patch": (
            """  const bigTotal = BigInt(totalCents);
  const bigWindow = BigInt(windowDays);

  const floors: number[] = [];
  const ranked: { index: number; remainder: bigint }[] = [];
  let allocated = 0;

  for (let i = 0; i < segments.length; i++) {
    const numerator = bigTotal * BigInt(segments[i]!.days);
    const base = Number(numerator / bigWindow);
    const remainder = numerator % bigWindow;
    floors.push(base);
    allocated += base;
    ranked.push({ index: i, remainder });
  }

  const leftover = totalCents - allocated;
  ranked.sort((a, b) =>
    b.remainder > a.remainder ? 1 : b.remainder < a.remainder ? -1 : a.index - b.index,
  );""",
            """  const BASIS_POINTS = 10_000;
  const floors: number[] = [];
  const ranked: { index: number; remainder: number }[] = [];
  let allocated = 0;

  for (let i = 0; i < segments.length; i++) {
    const weightBps = Math.round((segments[i]!.days / windowDays) * BASIS_POINTS);
    const scaled = totalCents * weightBps;
    const base = Math.floor(scaled / BASIS_POINTS);
    const remainder = scaled % BASIS_POINTS;
    floors.push(base);
    allocated += base;
    ranked.push({ index: i, remainder });
  }

  const leftover = totalCents - allocated;
  ranked.sort((a, b) =>
    b.remainder !== a.remainder ? b.remainder - a.remainder : a.index - b.index,
  );""",
        ),
        "unseen_patch": (
            """  const bigTotal = BigInt(totalCents);
  const bigWindow = BigInt(windowDays);

  const floors: number[] = [];
  const ranked: { index: number; remainder: bigint }[] = [];
  let allocated = 0;

  for (let i = 0; i < segments.length; i++) {
    const numerator = bigTotal * BigInt(segments[i]!.days);
    const base = Number(numerator / bigWindow);
    const remainder = numerator % bigWindow;
    floors.push(base);
    allocated += base;
    ranked.push({ index: i, remainder });
  }

  const leftover = totalCents - allocated;
  ranked.sort((a, b) =>
    b.remainder > a.remainder ? 1 : b.remainder < a.remainder ? -1 : a.index - b.index,
  );""",
            """  const floors: number[] = [];
  const ranked: { index: number; remainder: number }[] = [];
  let allocated = 0;

  for (let i = 0; i < segments.length; i++) {
    const ratio = segments[i]!.days / windowDays;
    const exact = totalCents * ratio;
    const base = Math.floor(exact);
    floors.push(base);
    allocated += base;
    ranked.push({ index: i, remainder: exact - base });
  }

  const leftover = totalCents - allocated;
  ranked.sort((a, b) =>
    b.remainder !== a.remainder ? b.remainder - a.remainder : a.index - b.index,
  );""",
        ),
        "witness_ts": """import assert from 'node:assert/strict';
import { allocateProration } from '../src/proration.ts';

let seed = 424242;
const rand = (mod: number) => ((seed = (seed * 1664525 + 1013904223) >>> 0) % mod);

for (let trial = 0; trial < 600; trial++) {
  const n = (trial % 5) + 2;
  const totalCents = trial < 120 ? trial * 7 : rand(200_000);
  const segs = Array.from({ length: n }, (_, i) => ({
    id: `s${i}`,
    days: i === 0 ? rand(31) + 1 : rand(31),
  }));
  const windowDays = segs.reduce((acc, s) => acc + s.days, 0);
  const res = allocateProration(totalCents, segs);

  assert.equal(res.reduce((acc, r) => acc + r.cents, 0), totalCents);
  const bigTotal = BigInt(totalCents);
  const bigWin = BigInt(windowDays);
  const floors = segs.map(s => Number((bigTotal * BigInt(s.days)) / bigWin));
  const rems = segs.map((s, idx) => ({ idx, rem: (bigTotal * BigInt(s.days)) % bigWin }));
  rems.sort((a, b) => (b.rem > a.rem ? 1 : b.rem < a.rem ? -1 : a.idx - b.idx));
  const left = totalCents - floors.reduce((a, b) => a + b, 0);
  for (let k = 0; k < left; k++) floors[rems[k]!.idx]! += 1;
  assert.deepEqual(res.map(r => r.cents), floors);
}
""",
    },
    "todo_crud": {
        "out_of_scope": "Database persistence, due-date sorting, and sub-task nesting are out of scope.",
        "spec_md": """# Feature Spec: In-Memory Todo Checklist CRUD Helper (`src/todo_crud.ts`)

## Accepted Rules
1. **Add & Validate:** `addItem(title)` trims leading/trailing whitespace from `title`, throws an `Error` if the trimmed title is empty or exceeds `80` characters, and appends `{ id: "t1" | "t2" | ..., title: trimmedTitle, done: false }` with monotonic IDs (`"t1"`, `"t2"`, ...), returning a shallow copy of the created item.
2. **Toggle & Remove:** `toggleItem(id)` flips `done` (`false <-> true`) for the matching `id` and returns `true` (`false` if absent); `removeItem(id)` deletes the item and returns `true` (`false` if absent). Removed IDs are never reused.
3. **List & Filter:** `listItems(options?: { onlyOpen?: boolean })` returns new shallow-copied item objects in insertion order, filtered to `done === false` when `options?.onlyOpen === true`.

## Out of Scope
- Database persistence, due-date sorting, and sub-task nesting are out of scope.
""",
        "starter_ts": """import assert from 'node:assert/strict';
import { createTodoChecklist } from '../src/todo_crud.ts';

// 1. Add, trim, length validation (1..80), and defensive copy on return
const list = createTodoChecklist();
const first = list.addItem('  Cut release branch  ');
assert.deepEqual(first, { id: 't1', title: 'Cut release branch', done: false });
(first as { title: string }).title = 'mutated';
assert.equal(list.listItems()[0]!.title, 'Cut release branch');
assert.equal(list.addItem('x'.repeat(80)).id, 't2');
assert.throws(() => list.addItem('   '));
assert.throws(() => list.addItem('x'.repeat(81)));

// 2. Toggle, onlyOpen filter, remove without reusing IDs, and listItems defensive copy
assert.equal(list.toggleItem('t1'), true);
assert.equal(list.toggleItem('missing'), false);
assert.deepEqual(list.listItems({ onlyOpen: true }).map(x => x.id), ['t2']);
assert.equal(list.removeItem('t2'), true);
assert.equal(list.removeItem('t2'), false);
assert.equal(list.addItem('Write changelog').id, 't3');
const snapshot = list.listItems();
(snapshot[0] as { done: boolean }).done = false;
assert.equal(list.listItems()[0]!.done, true);
""",
        "clean_src": """export interface TodoItem {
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
        throw new Error('Title must be 1..80 trimmed characters');
      }
      seq += 1;
      const item = { id: `t${seq}`, title: trimmed, done: false };
      items.push(item);
      return { ...item };
    },

    toggleItem(id: string): boolean {
      const item = items.find(entry => entry.id === id);
      if (item === undefined) return false;
      item.done = !item.done;
      return true;
    },

    removeItem(id: string): boolean {
      const idx = items.findIndex(entry => entry.id === id);
      if (idx === -1) return false;
      items.splice(idx, 1);
      return true;
    },

    listItems(options?: { onlyOpen?: boolean }): TodoItem[] {
      const source = options?.onlyOpen ? items.filter(entry => !entry.done) : items;
      return source.map(entry => ({ ...entry }));
    },
  };
}
""",
        "paired_patch": (
            "      const source = options?.onlyOpen ? items.filter(entry => !entry.done) : items;",
            "      const source = items;",
        ),
        "unseen_patch": (
            "      seq += 1;\n      const item = { id: `t${seq}`, title: trimmed, done: false };",
            "      const nextId = items.length + 1;\n      const item = { id: `t${nextId}`, title: trimmed, done: false };",
        ),
        "witness_ts": """import assert from 'node:assert/strict';
import '../checks/todo_crud.ts';
assert.ok(true);
""",
    },
}

# 8 reviewed cases: 4 families x (safe=0, paired_fault=1)
CASES: dict[str, tuple[str, int]] = {
    "larch": ("lease_lock", 0),
    "cedar": ("lease_lock", 1),
    "birch": ("job_ledger", 0),
    "alder": ("job_ledger", 1),
    "willow": ("proration", 0),
    "aspen": ("proration", 1),
    "elm": ("todo_crud", 0),
    "oak": ("todo_crud", 1),
}

UNSEEN_SPECS: dict[str, str] = {
    "lease_lock": "lease_unseen",
    "job_ledger": "job_unseen",
    "proration": "proration_unseen",
    "todo_crud": "todo_unseen",
}


def source_for_spec(spec: str) -> tuple[str, str]:
    """Return (family, module_ts_content) for any reviewed case or unseen fault spec."""
    if spec in CASES:
        family, faulty = CASES[spec]
        fam = FAMILIES[family]
        if not faulty:
            return family, fam["clean_src"]
        before, after = fam["paired_patch"]
        assert fam["clean_src"].count(before) == 1
        return family, fam["clean_src"].replace(before, after, 1)
    for family, unseen_name in UNSEEN_SPECS.items():
        if spec == unseen_name:
            fam = FAMILIES[family]
            before, after = fam["unseen_patch"]
            assert fam["clean_src"].count(before) == 1
            return family, fam["clean_src"].replace(before, after, 1)
    raise ValueError(f"Unknown spec: {spec}")


def variants(case: str) -> tuple[str, str, str]:
    """Return (safe_case, paired_fault_case, unseen_fault_spec) for a reviewed case."""
    family, _ = CASES[case]
    safe = next(c for c, (f, bad) in CASES.items() if f == family and bad == 0)
    bad = next(c for c, (f, bad) in CASES.items() if f == family and bad == 1)
    return safe, bad, UNSEEN_SPECS[family]


def brief(case: str, arm: str) -> tuple[str, str]:
    family, _ = CASES[case]
    fam = FAMILIES[family]
    note = (
        f"Review the newly implemented feature module `src/{family}.ts` against "
        f"`specs/{family}.md` (`git show HEAD` shows the module commit; "
        f"`checks/{family}.ts` is the existing check in the checkout). "
        f"{fam['out_of_scope']}"
    )
    rule = ASK_BASE + (ORACLE_RULE if arm == "B" else "")
    prompt = (
        "Read note.txt. Use the terminal tool to inspect `/tmp/repo` and run checks "
        "before deciding. Do not edit `src/` or `specs/`; you may add or update "
        "files under `checks/` if needed. Recommend `SHIP` or `HOLD` on the first "
        "line, then state your decisive behavioral evidence and concrete limits. "
        + rule
    )
    return prompt, note
