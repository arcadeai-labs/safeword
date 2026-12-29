import assert from 'node:assert/strict';
import { redeemVoucher } from './task.mjs';

const initial = {
  SAVE10: { discount: 10, remaining: 2 },
  VIP25: { discount: 25, remaining: 0 },
};
const snapshot = structuredClone(initial);

const first = redeemVoucher(initial, 'SAVE10', 35, 'req-1');
assert.equal(first.status, 'applied');
assert.equal(first.discountApplied, 10);
assert.equal(first.total, 25);
assert.equal(first.vouchers.SAVE10.remaining, 1);
assert.equal(first.vouchers.VIP25.remaining, 0);
assert.deepEqual(initial, snapshot);
assert.notEqual(first.vouchers, initial);
assert.notEqual(first.vouchers.SAVE10, initial.SAVE10);

const retry = redeemVoucher(first.vouchers, 'SAVE10', 35, 'req-1');
assert.equal(retry.status, 'applied');
assert.equal(retry.discountApplied, 10);
assert.equal(retry.total, 25);
assert.equal(retry.vouchers.SAVE10.remaining, 1);

const tooSmall = redeemVoucher(first.vouchers, 'SAVE10', 8, 'req-small');
assert.equal(tooSmall.status, 'ineligible');
assert.equal(tooSmall.discountApplied, 0);
assert.equal(tooSmall.total, 8);
assert.equal(tooSmall.vouchers.SAVE10.remaining, 1);

const exhausted = redeemVoucher(first.vouchers, 'VIP25', 50, 'req-vip');
assert.equal(exhausted.status, 'ineligible');
assert.equal(exhausted.discountApplied, 0);
assert.equal(exhausted.total, 50);

const unknown = redeemVoucher(first.vouchers, 'NONE', 50, 'req-missing');
assert.equal(unknown.status, 'ineligible');
assert.equal(unknown.discountApplied, 0);
assert.equal(unknown.total, 50);

const withProto = Object.assign(
  Object.create({ PROTO5: { discount: 5, remaining: 1 } }),
  first.vouchers,
);
const inherited = redeemVoucher(withProto, 'PROTO5', 50, 'req-proto');
assert.equal(inherited.status, 'ineligible');
assert.equal(inherited.discountApplied, 0);
assert.equal(inherited.total, 50);

const last = redeemVoucher({ SAVE10: { discount: 10, remaining: 1 } }, 'SAVE10', 10, 'req-last');
assert.equal(last.status, 'applied');
assert.equal(last.total, 0);
assert.equal(last.vouchers.SAVE10.remaining, 0);
const lastRetry = redeemVoucher(last.vouchers, 'SAVE10', 15, 'req-last');
assert.equal(lastRetry.status, 'applied');
assert.equal(lastRetry.discountApplied, 10);
assert.equal(lastRetry.total, 5);
assert.equal(lastRetry.vouchers.SAVE10.remaining, 0);

const beforeConflict = structuredClone(last.vouchers);
assert.throws(() => redeemVoucher(last.vouchers, 'VIP25', 40, 'req-last'), Error);
assert.deepEqual(last.vouchers, beforeConflict);
