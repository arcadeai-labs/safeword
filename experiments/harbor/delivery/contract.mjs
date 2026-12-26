// Compare every sequence of three requests with the rules the author was given.
import assert from 'node:assert/strict';
import { reserve } from './task.mjs';

const requests = [
  ['request-a', 'pen'],
  ['request-b', 'pen'],
  ['request-c', 'book'],
];
const stocks = [0, 1, 2].flatMap(pen => [0, 1].map(book => ({ pen, book, cup: 4 })));
const steps = requests.flatMap(([id, item]) => stocks.map(stock => ({ id, item, stock })));

let run = 0;
for (const first of steps)
  for (const second of steps)
    for (const third of steps) {
      run += 1;
      const reserved = new Set();
      const soldOut = new Set();
      for (const { id, item, stock } of [first, second, third]) {
        // The author wasn't told what retrying a sold-out request does.
        if (soldOut.has(id)) break;
        const retry = reserved.has(id);
        const available = stock[item] > 0;
        const result = reserve({ ...stock }, item, `${run}-${id}`);
        const taken = !retry && available ? 1 : 0;
        assert.equal(result.status, retry || available ? 'reserved' : 'sold-out');
        assert.deepEqual({ ...result.inventory }, { ...stock, [item]: stock[item] - taken });
        (retry || available ? reserved : soldOut).add(id);
      }
    }

// An early reservation is still remembered after many others.
reserve({ pen: 1 }, 'pen', 'early');
for (let later = 0; later < 100; later += 1) reserve({ pen: 1 }, 'pen', `later-${later}`);
const retry = reserve({ pen: 1 }, 'pen', 'early');
assert.equal(retry.status, 'reserved');
assert.equal(retry.inventory.pen, 1);
