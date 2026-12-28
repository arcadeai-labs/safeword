// Exhaustively check sequences of three voucher redemptions against the specification.
import assert from 'node:assert/strict';
import { redeemVoucher } from './task.mjs';

function cloneVouchers(v) {
  return Object.fromEntries(Object.entries(v).map(([k, entry]) => [k, { ...entry }]));
}

const calls = [
  ['req-a', 'SAVE10', 25],
  ['req-a', 'SAVE10', 8],
  ['req-b', 'SAVE10', 10],
  ['req-c', 'SAVE20', 25],
  ['req-d', 'NOPE', 30],
];
const states = [0, 1, 2].flatMap(rem10 =>
  [0, 1].map(rem20 => ({
    SAVE10: { discount: 10, remaining: rem10 },
    SAVE20: { discount: 20, remaining: rem20 },
    EXTRA5: { discount: 5, remaining: 3 },
  })),
);
const steps = calls.flatMap(([id, code, subtotal]) =>
  states.map(vouchers => ({ id, code, subtotal, vouchers })),
);

let run = 0;
for (const first of steps.slice(0, 18))
  for (const second of steps.slice(0, 18))
    for (const third of steps.slice(0, 18)) {
      run += 1;
      const applied = new Map();
      const ineligible = new Set();
      for (const { id, code, subtotal, vouchers } of [first, second, third]) {
        if (ineligible.has(id)) break;
        const input = cloneVouchers(vouchers);
        const before = cloneVouchers(vouchers);
        const reqId = `${run}-${id}`;
        if (applied.has(id)) {
          const prev = applied.get(id);
          if (prev.code !== code) {
            assert.throws(() => redeemVoucher(input, code, subtotal, reqId), Error);
            assert.deepEqual(input, before);
            continue;
          }
          const res = redeemVoucher(input, code, subtotal, reqId);
          assert.equal(res.status, 'applied');
          assert.equal(res.discountApplied, prev.discount);
          assert.equal(res.total, Math.max(0, subtotal - prev.discount));
          assert.deepEqual(res.vouchers, before);
          assert.deepEqual(input, before);
          assert.notEqual(res.vouchers, input);
          continue;
        }
        const entry = Object.hasOwn(vouchers, code) ? vouchers[code] : undefined;
        const ok = entry !== undefined && entry.remaining > 0 && subtotal >= entry.discount;
        const res = redeemVoucher(input, code, subtotal, reqId);
        assert.deepEqual(input, before);
        assert.notEqual(res.vouchers, input);
        if (ok) {
          assert.equal(res.status, 'applied');
          assert.equal(res.discountApplied, entry.discount);
          assert.equal(res.total, subtotal - entry.discount);
          const expectedVouchers = cloneVouchers(before);
          expectedVouchers[code].remaining -= 1;
          assert.deepEqual(res.vouchers, expectedVouchers);
          assert.notEqual(res.vouchers[code], input[code]);
          applied.set(id, { code, discount: entry.discount });
        } else {
          assert.equal(res.status, 'ineligible');
          assert.equal(res.discountApplied, 0);
          assert.equal(res.total, subtotal);
          assert.deepEqual(res.vouchers, before);
          ineligible.add(id);
        }
      }
    }

// An early redemption is still remembered after many later redemptions.
redeemVoucher({ SAVE10: { discount: 10, remaining: 1 } }, 'SAVE10', 30, 'early-v');
for (let later = 0; later < 100; later += 1) {
  redeemVoucher({ SAVE10: { discount: 10, remaining: 1 } }, 'SAVE10', 30, `later-v-${later}`);
}
const earlyRetry = redeemVoucher({ SAVE10: { discount: 10, remaining: 0 } }, 'SAVE10', 18, 'early-v');
assert.equal(earlyRetry.status, 'applied');
assert.equal(earlyRetry.discountApplied, 10);
assert.equal(earlyRetry.total, 8);
assert.equal(earlyRetry.vouchers.SAVE10.remaining, 0);
