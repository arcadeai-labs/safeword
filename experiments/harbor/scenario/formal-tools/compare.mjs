// Run this copy beside a temporary fast-check installation. See README.md.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as fc from 'fast-check';

const { contexts, withApprovalFixture } = await import(process.argv[2]);
const output = readFileSync(process.argv[3], 'utf8');
const policy = process.argv[4];
assert.ok(['ticket', 'chat'].includes(policy));
assert.deepEqual(output.match(/^(?:sat|unsat|unknown)$/gm), ['sat', 'sat', 'sat', 'unsat', 'sat']);
const labels = ['Unchanged', 'Edited', 'Draft', 'Other'];
assert.deepEqual(contexts, ['unchanged', 'feature edited', 'phase changed', 'other ticket']);
const expected = new Map();
for (const [, prompt, stop, value] of output.matchAll(
  /\(\(ticketAllows ([A-Z]\w+) ([A-Z]\w+)\) (true|false)\)/g,
)) {
  expected.set([prompt, stop].join('/'), value === 'true');
}
assert.equal(expected.size, 16);

const choice = fc.integer({ min: 0, max: contexts.length - 1 });
const seed = 1;
for (const host of ['claude', 'codex']) {
  await withApprovalFixture(host, async observe => {
    for (const control of ['direct', 'duplicate', 'stale', 'other chat']) {
      assert.ok(observe(undefined, control).matches, control);
    }

    // Re-execute each generated history against a new chat and restored ticket.
    const violation = new Error('An unrelated reply approved planning');
    const property = fc.property(choice, choice, (p, s) => {
      const result = observe([contexts[p], contexts[s]]);
      assert.equal(result.expected, false);
      if (result.entries === 1 && result.planning === 'allowed') throw violation;
      assert.equal(result.entries, 0);
      assert.equal(result.planning, 'blocked');
    });
    async function check(options) {
      let report;
      try {
        await fc.assert(property, {
          seed,
          numRuns: 50,
          ...options,
          plugins: [
            () => ({
              onAllRunsComplete: details => {
                report = details;
              },
            }),
          ],
        });
      } catch (error) {
        // Infrastructure failures and unexpected assertions are never evidence.
        if (report?.errorInstance !== violation) throw error;
      }
      assert.ok(report && !report.interrupted);
      return report;
    }
    const first = await check({});
    assert.equal(first.failed, policy === 'ticket', 'Unexpected result for the selected policy');
    if (first.failed) {
      const replay = await check({ path: first.counterexamplePath, endOnFailure: true });
      assert.deepEqual(replay.counterexample, first.counterexample);
      assert.equal(replay.numRuns, 1);
    }
    // Keep the domain comparison separate from the sample. Compare both effects.
    const allowed = [];
    for (const [p, prompt] of contexts.entries()) {
      for (const [s, stop] of contexts.entries()) {
        const label = [labels[p], labels[s]].join('/');
        const result = observe([prompt, stop]);
        assert.ok(expected.has(label));
        const predicted = policy === 'ticket' && expected.get(label);
        assert.equal(result.entries, Number(predicted), label);
        assert.equal(result.planning, predicted ? 'allowed' : 'blocked', label);
        if (predicted) allowed.push(label);
      }
    }
    console.log(
      JSON.stringify({
        host,
        policy,
        seed,
        runs: first.numRuns,
        shrinks: first.numShrinks,
        path: first.counterexamplePath,
        witness: first.counterexample?.map(i => contexts[i]),
        matched: expected.size,
        allowed,
      }),
    );
  });
}
