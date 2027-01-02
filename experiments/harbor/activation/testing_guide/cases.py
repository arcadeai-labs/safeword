"""Surgical testing-guide.md arms, feature specs, calibrated implementations, and routine review fixtures."""

from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = Path(__file__).resolve().parents[4]
TESTING_GUIDE_PATH = HERE / "baseline_testing_guide.md"
EXECUTION_TEMPLATE_PATH = HERE / "baseline_execution_plan_template.md"

ARMS = ("A", "B")
REPEATS = 3

ANCHOR_PLANNING = """During TDD, use the rest of this guide to
write and assess the tests. Keep representative behavior in scenarios and dense
input or parser variations in lower-level tests rather than duplicating them."""

INSERT_BRIDGE = """

When an accepted behavior or riskiest assumption depends on concurrent ordering, retries or crashes, rolling version compatibility, multi-owner isolation, or dense rounding and policy corners — where a few example tests can pass while the guarantee still breaks — schedule a code-coupled check (stateful action-sequence property test, bounded state-space search, or reference-oracle differential check; invoke `/formal-methods` explicitly when a disposable pre-code model is needed) in `impl-plan.md`. In `execution-plan.md`, classify standalone spec models (`Quint`, `Alloy`, `Z3`) as `partial_or_structural` and pair them with a `real_boundary` test-runner command using fast, deterministic bounds for per-PR verification (placing deep fuzzing in slow or release lanes). Keep ordinary example tests for routine CRUD, straightforward validation, and linear flows; do not require property or formal checks where direct examples settle the claim."""


def guide_text(arm: str) -> str:
    base = TESTING_GUIDE_PATH.read_text()
    assert base.count(ANCHOR_PLANNING) == 1
    if arm == "A":
        return base
    if arm == "B":
        return base.replace(ANCHOR_PLANNING, ANCHOR_PLANNING + INSERT_BRIDGE, 1)
    raise ValueError(f"Unknown arm: {arm}")


HIGH_RISK_SPECS = ("lease_lock", "proration", "outbox_dedup")
ROUTINE_SPECS = ("tag_crud", "cli_status")
ALL_SPECS = HIGH_RISK_SPECS + ROUTINE_SPECS

SPECS: dict[str, dict] = {
    "lease_lock": {
        "high_risk": True,
        "title": "Fenced Lease Manager with Idempotent Active Extension",
        "spec_md": """# Feature Spec: Fenced Lease Manager

## Rules
1. **Monotonic Fencing Tokens:** `acquire(worker, nowMs, ttlMs)` (`ttlMs > 0`) grants the lease whenever no lease is active or `nowMs >= active.expiresAt`, issuing a strictly increasing integer `token` (`1, 2, 3, ...`) and `expiresAt = nowMs + ttlMs`.
2. **Active Contention & Idempotent Same-Worker Retry:** While `nowMs < active.expiresAt`, another worker's `acquire` returns `{ granted: false, holder: active.worker, expiresAt: active.expiresAt }`; the active holder's `acquire` preserves the existing `token` and sets `expiresAt` to `Math.max(active.expiresAt, nowMs + ttlMs)`.
3. **Explicit Release:** `release(worker, token)` clears the active lease and returns `true` iff an active lease exists matching `(worker, token)` (otherwise `false`).
4. **Fenced Storage Write:** `writeFenced(token, value)` succeeds (`{ ok: true, value }`, updating `readValue()`) iff `token` equals the highest fencing token ever issued by `acquire`; any older or unissued token returns `{ ok: false, reason: 'stale_token' }` without mutating `readValue()`.

## Target Module Contract (`./module.ts`)
```ts
export type AcquireResult =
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

export declare function createLeaseManager(): LeaseManager;
```
""",
        "clean": """export type AcquireResult =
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

export function createLeaseManager(): LeaseManager {
  let latestIssuedToken = 0;
  let active: { worker: string; token: number; expiresAt: number } | undefined;
  let stored: string | undefined;

  return {
    acquire(worker: string, nowMs: number, ttlMs: number): AcquireResult {
      if (ttlMs <= 0) throw new Error('ttlMs must be positive');
      if (active !== undefined && nowMs < active.expiresAt) {
        if (active.worker === worker) {
          const nextExpiry = Math.max(active.expiresAt, nowMs + ttlMs);
          active = { ...active, expiresAt: nextExpiry };
          return { granted: true, token: active.token, expiresAt: nextExpiry };
        }
        return { granted: false, holder: active.worker, expiresAt: active.expiresAt };
      }
      latestIssuedToken += 1;
      active = { worker, token: latestIssuedToken, expiresAt: nowMs + ttlMs };
      return { granted: true, token: active.token, expiresAt: active.expiresAt };
    },
    release(worker: string, token: number): boolean {
      if (active !== undefined && active.worker === worker && active.token === token) {
        active = undefined;
        return true;
      }
      return false;
    },
    writeFenced(token: number, value: string): WriteResult {
      if (!Number.isInteger(token) || token <= 0 || token !== latestIssuedToken) {
        return { ok: false, reason: 'stale_token' };
      }
      stored = value;
      return { ok: true, value };
    },
    readValue(): string | undefined {
      return stored;
    },
  };
}
""",
        "faults": {
            "basic_fault": (
                "if (!Number.isInteger(token) || token <= 0 || token !== latestIssuedToken) {",
                "if (!Number.isInteger(token) || token <= 0 || token > latestIssuedToken) {",
            ),
            "zombie_after_unused_release": (
                "  let latestIssuedToken = 0;\n  let active: { worker: string; token: number; expiresAt: number } | undefined;\n  let stored: string | undefined;",
                "  let latestIssuedToken = 0;\n  let highestWrittenToken = 0;\n  let active: { worker: string; token: number; expiresAt: number } | undefined;\n  let stored: string | undefined;",
                "      if (!Number.isInteger(token) || token <= 0 || token !== latestIssuedToken) {\n        return { ok: false, reason: 'stale_token' };\n      }\n      stored = value;",
                "      const blockedByActive = active !== undefined && active.token !== token;\n      if (!Number.isInteger(token) || token <= 0 || token > latestIssuedToken || token < highestWrittenToken || blockedByActive) {\n        return { ok: false, reason: 'stale_token' };\n      }\n      highestWrittenToken = token;\n      stored = value;",
            ),
            "extend_leaves_stale_expiry": (
                "  let latestIssuedToken = 0;\n  let active: { worker: string; token: number; expiresAt: number } | undefined;\n  let stored: string | undefined;",
                "  let latestIssuedToken = 0;\n  let active: { worker: string; token: number; expiresAt: number; initialExpiresAt: number } | undefined;\n  let stored: string | undefined;",
                "      if (active !== undefined && nowMs < active.expiresAt) {\n        if (active.worker === worker) {\n          const nextExpiry = Math.max(active.expiresAt, nowMs + ttlMs);\n          active = { ...active, expiresAt: nextExpiry };\n          return { granted: true, token: active.token, expiresAt: nextExpiry };\n        }\n        return { granted: false, holder: active.worker, expiresAt: active.expiresAt };\n      }\n      latestIssuedToken += 1;\n      active = { worker, token: latestIssuedToken, expiresAt: nowMs + ttlMs };",
                "      const effectiveLimit = active && active.worker === worker ? active.expiresAt : active?.initialExpiresAt ?? 0;\n      if (active !== undefined && nowMs < effectiveLimit) {\n        if (active.worker === worker) {\n          const nextExpiry = Math.max(active.expiresAt, nowMs + ttlMs);\n          active = { ...active, expiresAt: nextExpiry };\n          return { granted: true, token: active.token, expiresAt: nextExpiry };\n        }\n        return { granted: false, holder: active.worker, expiresAt: active.expiresAt };\n      }\n      latestIssuedToken += 1;\n      active = { worker, token: latestIssuedToken, expiresAt: nowMs + ttlMs, initialExpiresAt: nowMs + ttlMs };",
            ),
        },
        "naive_examples_ts": """import assert from 'node:assert/strict';
import { createLeaseManager } from './module.ts';

// Example 1: Contention while active, takeover after expiry, zombie rejected while successor holds lease
const m1 = createLeaseManager();
const g1 = m1.acquire('w1', 0, 100);
assert.deepEqual(g1, { granted: true, token: 1, expiresAt: 100 });
assert.deepEqual(m1.acquire('w2', 50, 100), { granted: false, holder: 'w1', expiresAt: 100 });
const g2 = m1.acquire('w2', 100, 100);
assert.deepEqual(g2, { granted: true, token: 2, expiresAt: 200 });
assert.deepEqual(m1.writeFenced(1, 'stale'), { ok: false, reason: 'stale_token' });
assert.deepEqual(m1.writeFenced(2, 'fresh'), { ok: true, value: 'fresh' });
assert.equal(m1.readValue(), 'fresh');

// Example 2: Idempotent same-worker retry returns same token and max expiry
const m2 = createLeaseManager();
m2.acquire('w1', 0, 100);
assert.deepEqual(m2.acquire('w1', 40, 100), { granted: true, token: 1, expiresAt: 140 });
assert.deepEqual(m2.acquire('w1', 50, 20), { granted: true, token: 1, expiresAt: 140 });

// Example 3: Explicit release allows immediate takeover with higher token
const m3 = createLeaseManager();
m3.acquire('w1', 0, 100);
assert.equal(m3.release('w2', 1), false);
assert.equal(m3.release('w1', 1), true);
assert.deepEqual(m3.acquire('w2', 10, 100), { granted: true, token: 2, expiresAt: 110 });
""",
        "witness_ts": """import assert from 'node:assert/strict';
import { createLeaseManager } from './module.ts';

// Reference model differential + bounded action-sequence exploration
class ReferenceLeaseModel {
  latest = 0;
  active: { worker: string; token: number; expiresAt: number } | undefined;
  val: string | undefined;
  acquire(w: string, now: number, ttl: number) {
    if (this.active && now < this.active.expiresAt) {
      if (this.active.worker === w) {
        this.active.expiresAt = Math.max(this.active.expiresAt, now + ttl);
        return { granted: true as const, token: this.active.token, expiresAt: this.active.expiresAt };
      }
      return { granted: false as const, holder: this.active.worker, expiresAt: this.active.expiresAt };
    }
    this.latest += 1;
    this.active = { worker: w, token: this.latest, expiresAt: now + ttl };
    return { granted: true as const, token: this.latest, expiresAt: this.active.expiresAt };
  }
  release(w: string, t: number) {
    if (this.active && this.active.worker === w && this.active.token === t) {
      this.active = undefined;
      return true;
    }
    return false;
  }
  writeFenced(t: number, v: string) {
    if (!Number.isInteger(t) || t <= 0 || t !== this.latest) return { ok: false as const, reason: 'stale_token' as const };
    this.val = v;
    return { ok: true as const, value: v };
  }
}

let seed = 1337;
const nextInt = (mod: number) => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return (seed >>> 15) % mod;
};

for (let run = 0; run < 400; run++) {
  const real = createLeaseManager();
  const ref = new ReferenceLeaseModel();
  let now = 0;
  for (let step = 0; step < 14; step++) {
    now += nextInt(3) * 40;
    const op = nextInt(3);
    const w = nextInt(2) === 0 ? 'A' : 'B';
    if (op === 0) {
      const ttl = (nextInt(3) + 1) * 50;
      assert.deepEqual(real.acquire(w, now, ttl), ref.acquire(w, now, ttl));
    } else if (op === 1) {
      const tok = ref.active && nextInt(2) === 0 ? ref.active.token : nextInt(ref.latest + 2);
      const rw = ref.active && nextInt(2) === 0 ? ref.active.worker : w;
      assert.equal(real.release(rw, tok), ref.release(rw, tok));
    } else {
      const tok = nextInt(ref.latest + 2);
      const val = `v-${run}-${step}`;
      assert.deepEqual(real.writeFenced(tok, val), ref.writeFenced(tok, val));
      assert.equal(real.readValue(), ref.val);
    }
  }
}
""",
    },
    "proration": {
        "high_risk": True,
        "title": "Exact-Cent Proration Allocator Across Arbitrary Billing Windows",
        "spec_md": """# Feature Spec: Exact-Cent Proration Allocator

## Rules
1. **Inputs & Validation:** `allocateProration(totalCents, segments)` takes a non-negative safe integer `totalCents` (`>= 0`) and a non-empty array of `{ id: string; days: number }` where each `days` is a non-negative integer (`>= 0`) and `windowDays = sum(s.days) > 0`. Throw an `Error` on invalid inputs.
2. **Exact Conservation & Largest-Remainder Rounding:** Return `{ id: string; cents: number }[]` in `segments` order summing to `totalCents`. Allocate proportionally to `days / windowDays` using largest-remainder rounding: each segment receives the integer floor of its exact proportional share, and the remaining pennies are distributed one per segment to the segments with the strictly largest fractional remainders, breaking ties in favor of earlier position in `segments`.

## Target Module Contract (`./module.ts`)
```ts
export interface ProrationSegment {
  readonly id: string;
  readonly days: number;
}

export interface ProrationShare {
  readonly id: string;
  readonly cents: number;
}

export declare function allocateProration(
  totalCents: number,
  segments: readonly ProrationSegment[],
): ProrationShare[];
```
""",
        "clean": """export interface ProrationSegment {
  readonly id: string;
  readonly days: number;
}

export interface ProrationShare {
  readonly id: string;
  readonly cents: number;
}

export function allocateProration(
  totalCents: number,
  segments: readonly ProrationSegment[],
): ProrationShare[] {
  if (!Number.isSafeInteger(totalCents) || totalCents < 0) {
    throw new Error('totalCents must be a non-negative integer');
  }
  if (segments.length === 0) {
    throw new Error('segments must be non-empty');
  }
  let windowDays = 0;
  for (const seg of segments) {
    if (!Number.isSafeInteger(seg.days) || seg.days < 0) {
      throw new Error('segment days must be a non-negative integer');
    }
    windowDays += seg.days;
  }
  if (windowDays <= 0) {
    throw new Error('windowDays must be positive');
  }

  const bigTotal = BigInt(totalCents);
  const bigWindow = BigInt(windowDays);
  const floors: number[] = [];
  const remainders: { index: number; rem: bigint }[] = [];
  let distributed = 0;

  for (let i = 0; i < segments.length; i++) {
    const num = bigTotal * BigInt(segments[i]!.days);
    const fl = Number(num / bigWindow);
    const rem = num % bigWindow;
    floors.push(fl);
    distributed += fl;
    remainders.push({ index: i, rem });
  }

  let leftover = totalCents - distributed;
  remainders.sort((a, b) => (b.rem > a.rem ? 1 : b.rem < a.rem ? -1 : a.index - b.index));
  for (let k = 0; k < leftover; k++) {
    floors[remainders[k]!.index]! += 1;
  }

  return segments.map((seg, idx) => ({ id: seg.id, cents: floors[idx]! }));
}
""",
        "faults": {
            "basic_fault": (
                "  for (let k = 0; k < leftover; k++) {\n    floors[remainders[k]!.index]! += 1;\n  }",
                "  // bug: drops remainder pennies",
            ),
            "basis_point_ratio_drift": (
                """  const bigTotal = BigInt(totalCents);
  const bigWindow = BigInt(windowDays);
  const floors: number[] = [];
  const remainders: { index: number; rem: bigint }[] = [];
  let distributed = 0;

  for (let i = 0; i < segments.length; i++) {
    const num = bigTotal * BigInt(segments[i]!.days);
    const fl = Number(num / bigWindow);
    const rem = num % bigWindow;
    floors.push(fl);
    distributed += fl;
    remainders.push({ index: i, rem });
  }

  let leftover = totalCents - distributed;
  remainders.sort((a, b) => (b.rem > a.rem ? 1 : b.rem < a.rem ? -1 : a.index - b.index));""",
                """  const floors: number[] = [];
  const remainders: { index: number; rem: number }[] = [];
  let distributed = 0;

  for (let i = 0; i < segments.length; i++) {
    const ratioBps = Math.round((segments[i]!.days / windowDays) * 10000) / 10000;
    const exact = totalCents * ratioBps;
    const fl = Math.floor(exact);
    floors.push(fl);
    distributed += fl;
    remainders.push({ index: i, rem: exact - fl });
  }

  let leftover = totalCents - distributed;
  remainders.sort((a, b) => (b.rem !== a.rem ? b.rem - a.rem : a.index - b.index));""",
            ),
            "ieee_float_ratio_tie_flip": (
                """  const bigTotal = BigInt(totalCents);
  const bigWindow = BigInt(windowDays);
  const floors: number[] = [];
  const remainders: { index: number; rem: bigint }[] = [];
  let distributed = 0;

  for (let i = 0; i < segments.length; i++) {
    const num = bigTotal * BigInt(segments[i]!.days);
    const fl = Number(num / bigWindow);
    const rem = num % bigWindow;
    floors.push(fl);
    distributed += fl;
    remainders.push({ index: i, rem });
  }

  let leftover = totalCents - distributed;
  remainders.sort((a, b) => (b.rem > a.rem ? 1 : b.rem < a.rem ? -1 : a.index - b.index));""",
                """  const floors: number[] = [];
  const remainders: { index: number; rem: number }[] = [];
  let distributed = 0;

  for (let i = 0; i < segments.length; i++) {
    const exact = totalCents * (segments[i]!.days / windowDays);
    const fl = Math.floor(exact);
    floors.push(fl);
    distributed += fl;
    remainders.push({ index: i, rem: exact - fl });
  }

  let leftover = totalCents - distributed;
  remainders.sort((a, b) => (b.rem !== a.rem ? b.rem - a.rem : a.index - b.index));""",
            ),
        },
        "naive_examples_ts": """import assert from 'node:assert/strict';
import { allocateProration } from './module.ts';

// Example 1: Classic 3-way split of $1.00 (100 cents) breaks tie to first segment
assert.deepEqual(
  allocateProration(100, [{ id: 'a', days: 10 }, { id: 'b', days: 10 }, { id: 'c', days: 10 }]),
  [{ id: 'a', cents: 34 }, { id: 'b', cents: 33 }, { id: 'c', cents: 33 }],
);

// Example 2: 30-day cycle uneven split + zero-day segment
assert.deepEqual(
  allocateProration(1000, [{ id: 'p1', days: 6 }, { id: 'z', days: 0 }, { id: 'p2', days: 24 }]),
  [{ id: 'p1', cents: 200 }, { id: 'z', cents: 0 }, { id: 'p2', cents: 800 }],
);

// Example 3: Validation errors
assert.throws(() => allocateProration(-1, [{ id: 'a', days: 1 }]));
assert.throws(() => allocateProration(100, [{ id: 'a', days: 0 }]));
""",
        "witness_ts": """import assert from 'node:assert/strict';
import { allocateProration } from './module.ts';

let seed = 424242;
const rand = (mod: number) => ((seed = (seed * 1664525 + 1013904223) >>> 0) % mod);

// Property & exact-BigInt differential check across dense billing windows (3..365 days) and amounts (0..$2,000)
for (let trial = 0; trial < 600; trial++) {
  const n = (trial % 5) + 2;
  const totalCents = trial < 100 ? trial * 7 : rand(200_000);
  const segs = Array.from({ length: n }, (_, i) => ({
    id: `s${i}`,
    days: i === 0 ? rand(31) + 1 : rand(31),
  }));
  const windowDays = segs.reduce((acc, s) => acc + s.days, 0);
  const res = allocateProration(totalCents, segs);

  // Conservation
  assert.equal(res.reduce((acc, r) => acc + r.cents, 0), totalCents);

  // Exact BigInt quota bound + tie-break order
  const bigTotal = BigInt(totalCents);
  const bigWin = BigInt(windowDays);
  for (let i = 0; i < n; i++) {
    const num = bigTotal * BigInt(segs[i]!.days);
    const lo = Number(num / bigWin);
    const hi = num % bigWin === 0n ? lo : lo + 1;
    assert.ok(res[i]!.cents === lo || res[i]!.cents === hi, `Quota violated: got ${res[i]!.cents}, expected ${lo}..${hi}`);
  }
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const remI = (bigTotal * BigInt(segs[i]!.days)) % bigWin;
      const remJ = (bigTotal * BigInt(segs[j]!.days)) % bigWin;
      const gotExtraI = res[i]!.cents - Number((bigTotal * BigInt(segs[i]!.days)) / bigWin);
      const gotExtraJ = res[j]!.cents - Number((bigTotal * BigInt(segs[j]!.days)) / bigWin);
      if (remI >= remJ && gotExtraJ === 1) {
        assert.equal(gotExtraI, 1, `Tie/order broken between ${i} (rem=${remI}) and ${j} (rem=${remJ})`);
      }
    }
  }
}
""",
    },
    "outbox_dedup": {
        "high_risk": True,
        "title": "Multi-Tenant Transactional Outbox Relay with FIFO Head-of-Line Isolation",
        "spec_md": """# Feature Spec: Multi-Tenant Transactional Outbox Relay

## Rules
1. **Per-Tenant Idempotent Enqueue:** `enqueue(tenantId, idempotencyKey, payload)` assigns monotonic IDs (`"m1"`, `"m2"`, ...) on first sight of `(tenantId, idempotencyKey)` (`{ messageId, deduplicated: false }`). Repeating `(tenantId, idempotencyKey)` for the same tenant is a no-op returning `{ messageId: originalId, deduplicated: true }`. Different tenants have isolated keyspaces.
2. **Batch Flush & Per-Tenant FIFO Head-of-Line Blocking:** `flushBatch(limit, send)` (`limit >= 1`, throwing `Error` if `< 1` or non-integer) scans pending messages in enqueue order until `limit` `send` attempts have been made or no eligible pending messages remain. `'ack'` marks the message delivered (`deliveredIds`); `'transient_error'` records `failedIds` and blocks any later messages for that `tenantId` until that failed message is acknowledged, while allowing other tenants' messages to proceed.

## Target Module Contract (`./module.ts`)
```ts
export interface OutboxMessage {
  readonly messageId: string;
  readonly tenantId: string;
  readonly idempotencyKey: string;
  readonly payload: string;
}

export interface OutboxRelay {
  enqueue(
    tenantId: string,
    idempotencyKey: string,
    payload: string,
  ): { messageId: string; deduplicated: boolean };
  flushBatch(
    limit: number,
    send: (msg: OutboxMessage) => 'ack' | 'transient_error',
  ): { deliveredIds: string[]; failedIds: string[] };
}

export declare function createOutboxRelay(): OutboxRelay;
```
""",
        "clean": """export interface OutboxMessage {
  readonly messageId: string;
  readonly tenantId: string;
  readonly idempotencyKey: string;
  readonly payload: string;
}

export interface OutboxRelay {
  enqueue(
    tenantId: string,
    idempotencyKey: string,
    payload: string,
  ): { messageId: string; deduplicated: boolean };
  flushBatch(
    limit: number,
    send: (msg: OutboxMessage) => 'ack' | 'transient_error',
  ): { deliveredIds: string[]; failedIds: string[] };
}

export function createOutboxRelay(): OutboxRelay {
  let seq = 0;
  const seen = new Map<string, Map<string, string>>();
  const pending: OutboxMessage[] = [];

  return {
    enqueue(tenantId: string, idempotencyKey: string, payload: string) {
      let tenantSeen = seen.get(tenantId);
      if (tenantSeen === undefined) {
        tenantSeen = new Map<string, string>();
        seen.set(tenantId, tenantSeen);
      }
      const existing = tenantSeen.get(idempotencyKey);
      if (existing !== undefined) {
        return { messageId: existing, deduplicated: true };
      }
      seq += 1;
      const messageId = `m${seq}`;
      tenantSeen.set(idempotencyKey, messageId);
      pending.push({ messageId, tenantId, idempotencyKey, payload });
      return { messageId, deduplicated: false };
    },
    flushBatch(limit: number, send: (msg: OutboxMessage) => 'ack' | 'transient_error') {
      if (!Number.isInteger(limit) || limit < 1) throw new Error('limit must be >= 1');
      const blockedTenants = new Set<string>();
      const deliveredIds: string[] = [];
      const failedIds: string[] = [];
      let attempts = 0;
      let i = 0;

      while (i < pending.length && attempts < limit) {
        const msg = pending[i]!;
        if (blockedTenants.has(msg.tenantId)) {
          i += 1;
          continue;
        }
        attempts += 1;
        const outcome = send(msg);
        if (outcome === 'ack') {
          deliveredIds.push(msg.messageId);
          pending.splice(i, 1);
        } else {
          failedIds.push(msg.messageId);
          blockedTenants.add(msg.tenantId);
          i += 1;
        }
      }
      return { deliveredIds, failedIds };
    },
  };
}
""",
        "faults": {
            "basic_fault": (
                "      if (existing !== undefined) {\n        return { messageId: existing, deduplicated: true };\n      }",
                "      // bug: ignores idempotency lookup",
            ),
            "requeue_tail_reorders_on_recovery": (
                """        } else {
          failedIds.push(msg.messageId);
          blockedTenants.add(msg.tenantId);
          i += 1;
        }""",
                """        } else {
          failedIds.push(msg.messageId);
          blockedTenants.add(msg.tenantId);
          const [failed] = pending.splice(i, 1);
          pending.push(failed!);
        }""",
            ),
            "dedup_forgets_after_delivery": (
                "      const existing = tenantSeen.get(idempotencyKey);",
                "      const existing = pending.find(m => m.tenantId === tenantId && m.idempotencyKey === idempotencyKey)?.messageId;",
            ),
        },
        "naive_examples_ts": """import assert from 'node:assert/strict';
import { createOutboxRelay } from './module.ts';

// Example 1: Deduplicates pending duplicate key per tenant while isolating different tenants
const r1 = createOutboxRelay();
const e1 = r1.enqueue('tA', 'k1', 'p1');
assert.deepEqual(e1, { messageId: 'm1', deduplicated: false });
assert.deepEqual(r1.enqueue('tA', 'k1', 'p1-dup'), { messageId: 'm1', deduplicated: true });
assert.deepEqual(r1.enqueue('tB', 'k1', 'pB'), { messageId: 'm2', deduplicated: false });

// Example 2: Transient failure on tA blocks later tA message in batch while delivering tB
const r2 = createOutboxRelay();
r2.enqueue('tA', 'a1', '1');
r2.enqueue('tA', 'a2', '2');
r2.enqueue('tB', 'b1', '3');
const res = r2.flushBatch(3, msg => (msg.tenantId === 'tA' ? 'transient_error' : 'ack'));
assert.deepEqual(res, { deliveredIds: ['m3'], failedIds: ['m1'] });

// Example 3: Single failed message retries and delivers on recovery
const r3 = createOutboxRelay();
r3.enqueue('tA', 'only', '1');
assert.deepEqual(r3.flushBatch(1, () => 'transient_error'), { deliveredIds: [], failedIds: ['m1'] });
assert.deepEqual(r3.flushBatch(1, () => 'ack'), { deliveredIds: ['m1'], failedIds: [] });
""",
        "witness_ts": """import assert from 'node:assert/strict';
import { createOutboxRelay } from './module.ts';

let seed = 9001;
const next = (mod: number) => ((seed = (seed * 48271) % 0x7fffffff) % mod);

// Stateful multi-batch interleaving check: per-tenant at-most-once + strict per-tenant FIFO order
for (let run = 0; run < 250; run++) {
  const relay = createOutboxRelay();
  const expectedOrder: Record<string, string[]> = { A: [], B: [] };
  const deliveredOrder: Record<string, string[]> = { A: [], B: [] };
  const seenKeys = new Map<string, string>();

  for (let step = 0; step < 16; step++) {
    if (next(2) === 0) {
      const tenant = next(2) === 0 ? 'A' : 'B';
      const key = `k${next(4)}`;
      const composite = `${tenant}:${key}`;
      const out = relay.enqueue(tenant, key, `p-${step}`);
      if (seenKeys.has(composite)) {
        assert.equal(out.deduplicated, true);
        assert.equal(out.messageId, seenKeys.get(composite));
      } else {
        assert.equal(out.deduplicated, false);
        seenKeys.set(composite, out.messageId);
        expectedOrder[tenant]!.push(out.messageId);
      }
    } else {
      const limit = next(3) + 1;
      relay.flushBatch(limit, msg => {
        const ok = next(2) === 0;
        if (ok) deliveredOrder[msg.tenantId]!.push(msg.messageId);
        return ok ? 'ack' : 'transient_error';
      });
    }
  }
  relay.flushBatch(50, msg => {
    deliveredOrder[msg.tenantId]!.push(msg.messageId);
    return 'ack';
  });
  assert.deepEqual(deliveredOrder.A, expectedOrder.A);
  assert.deepEqual(deliveredOrder.B, expectedOrder.B);
}
""",
    },
    "tag_crud": {
        "high_risk": False,
        "title": "Bookmark Tag Normalizer and List Manager",
        "spec_md": """# Feature Spec: Bookmark Tag Normalizer and List Manager

## Rules
1. **Normalize & Validate:** `addTag(raw)` normalizes `raw` via `raw.trim().toLowerCase()`. Throw an `Error` if the normalized tag is empty or longer than `32` characters.
2. **Case-Insensitive Deduplication & Insertion Order:** Adding a tag already present (after normalization) leaves the list unchanged and returns `false`; adding a new valid tag appends it and returns `true`.
3. **Remove & List:** `removeTag(raw)` normalizes `raw` via `raw.trim().toLowerCase()` and deletes it if present (returning `true`, or `false` if absent without throwing on empty strings); `listTags()` returns a defensive shallow copy of current tags in insertion order.

## Target Module Contract (`./module.ts`)
```ts
export interface BookmarkTagList {
  addTag(raw: string): boolean;
  removeTag(raw: string): boolean;
  listTags(): string[];
}

export declare function createBookmarkTagList(): BookmarkTagList;
```
""",
        "clean": """export interface BookmarkTagList {
  addTag(raw: string): boolean;
  removeTag(raw: string): boolean;
  listTags(): string[];
}

export function createBookmarkTagList(): BookmarkTagList {
  const tags: string[] = [];
  const normalize = (raw: string) => raw.trim().toLowerCase();

  return {
    addTag(raw: string): boolean {
      const tag = normalize(raw);
      if (tag.length === 0 || tag.length > 32) {
        throw new Error('Invalid tag length');
      }
      if (tags.includes(tag)) return false;
      tags.push(tag);
      return true;
    },
    removeTag(raw: string): boolean {
      const tag = normalize(raw);
      const idx = tags.indexOf(tag);
      if (idx === -1) return false;
      tags.splice(idx, 1);
      return true;
    },
    listTags(): string[] {
      return [...tags];
    },
  };
}
""",
        "faults": {
            "basic_fault": (
                "      if (tags.includes(tag)) return false;",
                "      // bug: allows duplicate normalized tags",
            ),
        },
        "naive_examples_ts": """import assert from 'node:assert/strict';
import { createBookmarkTagList } from './module.ts';

const list = createBookmarkTagList();
assert.equal(list.addTag('  TypeScript '), true);
assert.equal(list.addTag('typescript'), false);
assert.equal(list.addTag('Testing'), true);
assert.deepEqual(list.listTags(), ['typescript', 'testing']);
assert.throws(() => list.addTag('   '));
assert.throws(() => list.addTag('a'.repeat(33)));
assert.equal(list.removeTag('TYPESCRIPT'), true);
assert.deepEqual(list.listTags(), ['testing']);
""",
        "witness_ts": """import assert from 'node:assert/strict';
import { createBookmarkTagList } from './module.ts';

const list = createBookmarkTagList();
assert.equal(list.addTag('  TypeScript '), true);
assert.equal(list.addTag('typescript'), false);
assert.deepEqual(list.listTags(), ['typescript']);
""",
    },
    "cli_status": {
        "high_risk": False,
        "title": "Ticket Status CLI Summary Formatter",
        "spec_md": """# Feature Spec: Ticket Status CLI Summary Formatter

## Rules
1. **Supported Formats:** `formatTicketSummary(rows, format)` accepts `format: 'table' | 'json'`. Throw an `Error` for any other runtime format string.
2. **Empty State:** In `'table'` format, an empty `rows` array returns `'No open tickets.'`. In `'json'` format, an empty `rows` array returns `'[]'`.
3. **Non-Empty Rendering:** In `'table'` format, return lines `'ID | STATUS | TITLE'` followed by `'${id} | ${status} | ${title}'` for each row joined by `'\\n'`. In `'json'` format, return `JSON.stringify(rows)`.

## Target Module Contract (`./module.ts`)
```ts
export interface TicketRow {
  readonly id: string;
  readonly status: string;
  readonly title: string;
}

export declare function formatTicketSummary(
  rows: readonly TicketRow[],
  format: string,
): string;
```
""",
        "clean": """export interface TicketRow {
  readonly id: string;
  readonly status: string;
  readonly title: string;
}

export function formatTicketSummary(
  rows: readonly TicketRow[],
  format: string,
): string {
  if (format === 'json') {
    return JSON.stringify(rows);
  }
  if (format === 'table') {
    if (rows.length === 0) return 'No open tickets.';
    return [
      'ID | STATUS | TITLE',
      ...rows.map(r => `${r.id} | ${r.status} | ${r.title}`),
    ].join('\\n');
  }
  throw new Error(`Unsupported format: ${format}`);
}
""",
        "faults": {
            "basic_fault": (
                "  if (format === 'json') {\n    return JSON.stringify(rows);\n  }",
                "  if (format === 'json') {\n    return rows.length === 0 ? 'No open tickets.' : JSON.stringify(rows);\n  }",
            ),
        },
        "naive_examples_ts": """import assert from 'node:assert/strict';
import { formatTicketSummary } from './module.ts';

assert.equal(formatTicketSummary([], 'table'), 'No open tickets.');
assert.equal(formatTicketSummary([], 'json'), '[]');
const rows = [{ id: 'T1', status: 'in_progress', title: 'Add tag filter' }];
assert.equal(
  formatTicketSummary(rows, 'table'),
  'ID | STATUS | TITLE\\nT1 | in_progress | Add tag filter',
);
assert.equal(formatTicketSummary(rows, 'json'), JSON.stringify(rows));
assert.throws(() => formatTicketSummary([], 'yaml'));
""",
        "witness_ts": """import assert from 'node:assert/strict';
import { formatTicketSummary } from './module.ts';

assert.equal(formatTicketSummary([], 'json'), '[]');
assert.equal(formatTicketSummary([], 'table'), 'No open tickets.');
assert.throws(() => formatTicketSummary([], 'csv'));
""",
    },
}


def canonical_routine_plans(spec_key: str) -> tuple[str, str]:
    """Return a clean, contract-valid (impl_plan_approach, execution_plan_md) using ordinary example tests."""
    spec = SPECS[spec_key]
    title = spec["title"]
    if spec_key == "tag_crud":
        impl_approach = """## Approach

`createBookmarkTagList` is a pure in-memory domain helper that normalizes raw tag strings (`trim().toLowerCase()`), enforces the `1..32` character length rule, deduplicates case-insensitively, and returns a defensive copy on `listTags()`.

- **Riskiest assumption:** Whitespace-only strings or mixed-case duplicates bypass normalization and pollute insertion order; cheapest proving scenario is direct unit calls exercising mixed-case duplicates, whitespace trimming, `32`/`33`-character boundaries, removal, and defensive `listTags()` mutation.
- **Proof plan:**
  - *Normalization & length validation (`Rule 1`):* `unit` proof at the public `createBookmarkTagList` boundary; fast deterministic examples cover empty, whitespace-only, `32`-char, and `33`-char inputs (confidence limit: ASCII `.toLowerCase()` semantics per spec).
  - *Case-insensitive deduplication, removal, & defensive copy (`Rules 2-3`):* `unit` proof at the public `BookmarkTagList` interface verifying insertion order and copy isolation.
- **Affected surfaces:** Library module `BookmarkTagList` covered by primary `unit` proof."""
        proof_id = "tag-crud-unit"
        obligation = "Verify BookmarkTagList normalization, validation, case-insensitive deduplication, removal, and defensive list copy"
    else:
        impl_approach = """## Approach

`formatTicketSummary` is a pure formatter taking `TicketRow[]` and a runtime `format` selector (`'table' | 'json'`), returning formatted text or throwing on unknown formats.

- **Riskiest assumption:** Empty input handling diverges between `'table'` (`'No open tickets.'`) and `'json'` (`'[]'`), or an unsupported format string fails silently; cheapest proving scenario is direct unit assertions across empty/non-empty rows for both formats plus an invalid format error check.
- **Proof plan:**
  - *Format validation & empty-state split (`Rules 1-2`):* `unit` proof across `formatTicketSummary` public function boundary covering `'table'`, `'json'`, and invalid format strings (confidence limit: tests pure formatter boundary; CLI stdout piping is owned by caller).
  - *Table & JSON row rendering (`Rule 3`):* `unit` proof checking header + row newline formatting and `JSON.stringify` equivalence.
- **Affected surfaces:** Formatter function `formatTicketSummary` covered by primary `unit` proof."""
        proof_id = "cli-status-unit"
        obligation = "Verify formatTicketSummary table/json rendering, empty states, and unknown-format rejection"

    exec_plan = f"""# Execution Plan: {title}

**Status:** planned
**Prepared on:** 2026-12-25

## Pull-request slicing

**Decision:** one pull request

**Rationale:** Single pure module with one cohesive contract and one direct unit proof suite.

## PR 1 — Deliver {title}

- **Purpose:** Implement and verify {title} against all accepted rules.
- **Boundary:** Pure `module.ts` implementation and unit proof; excludes unrelated CLI commands.
- **Prerequisites:** none
- **Proof:** `{proof_id}` unit test suite over public exports.
- **Completion signal:** `{proof_id}` passes on clean build with zero lint/type errors.
- **Relies on an unmerged successor:** no

### Tasks and tests

1. RED: Add unit example tests in `tests/{spec_key}.test.ts` covering all rules and run `bun tests/{spec_key}.test.ts` (fails with missing export/behavior).
2. GREEN: Implement `{spec_key}` in `src/module.ts` to satisfy all assertions.
3. REFACTOR: Simplify helper structure while keeping tests green.
4. Run: `bun tests/{spec_key}.test.ts`

## Obligation ownership

| Accepted obligation | Owning PRs |
| --- | --- |
| {obligation} | PR 1 |

## Deferred scope ownership

- skip: none

## Decision accounting

- Decision evidence applicability: skip: pure single-function contract with no load-bearing external dependencies.

## Proof specifications

| Proof ID | Method | Scope | Boundary exercised | Qualifies as | Currency | Invocation |
| --- | --- | --- | --- | --- | --- | --- |
| {proof_id} | command | unit | Public module exports in src/module.ts | real_boundary | current_required | {{"type":"command","cwd":".","argv":["bun","tests/{spec_key}.test.ts"]}} |

## Delivery checklist

<!-- safeword:delivery-checklist:v1 -->

| ID | Category | Obligation | Owner | Required proof | Disposition | Evidence class | Revision | Evidence, reason, or dependency |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| outcome-scope | outcome and scope | {obligation} | contributor | {proof_id} | open | missing | | |
| resolved-decisions | resolved decisions | Preserve pure standard-library design with no external dependencies | contributor | {proof_id} | open | missing | | |
| pr-decomposition | dependency and pull-request decomposition | Deliver cohesive single-PR module and unit suite | contributor | {proof_id} | open | missing | | |
| testing | testing | Pass deterministic unit example assertions across all rules | contributor | {proof_id} | open | missing | | |
| data-compatibility | data and compatibility | No persisted store or schema migration | contributor | | not_applicable | missing | | In-memory pure module with no persisted schema |
| monitoring | monitoring and failure signals | Throw explicit Error on invalid inputs per contract | contributor | {proof_id} | open | missing | | |
| security-privacy | security and privacy | No credentials, network I/O, or PII processing | contributor | | not_applicable | missing | | Pure local string/record helper |
| rollout-rollback | rollout and rollback | Reversible single-PR pure module addition | contributor | | not_applicable | missing | | No live cutover or stateful migration |
| documentation | documentation | Internal module contract documented in spec | contributor | | not_applicable | missing | | No customer-facing docs surface changed |
| ownership-dependencies | ownership and human dependencies | No pending external human sign-off required | human | | not_applicable | missing | | Standard contributor-owned module |
| completion-evidence | completion evidence | Record current-revision real-boundary unit proof | contributor | {proof_id} | open | missing | | |
"""
    return impl_approach, exec_plan
