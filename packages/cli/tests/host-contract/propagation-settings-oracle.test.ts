import { spawnSync } from 'node:child_process';
import nodePath from 'node:path';

import { expect, it } from 'vitest';

// Isolate the imported settings so a mutation cannot affect the remaining tests.
// These are pure grader doubles, never native/vendor/guard evidence.
it('keeps expected architecture settings independent of in-place request mutation', () => {
  const runner = nodePath.resolve(import.meta.dirname, '../../scripts/lib/propagation-settings.ts');
  const fixture = nodePath.resolve(
    import.meta.dirname,
    '../fixtures/host-contract/documented-option-composition.json',
  );
  const result = spawnSync(
    'bun',
    [
      '--eval',
      String.raw`
      import { readFileSync } from 'node:fs';
      const fixture = ${JSON.stringify(fixture)};
      const before = readFileSync(fixture, 'utf8');
      const independent = JSON.parse(before);
      const { runArchitectureSettings } = await import(${JSON.stringify(runner)});
      const actor = {
        async observeVerification(_evidence, _setup, setting) {
          setting.options.crossModelReview = false;
          return { protocol: 'stop-json', observation: {
            installation: 'retained', raw: 'pure grader double only',
            configuration: { path: '/owned/config.json', bytes: JSON.stringify(setting.options) },
            decisions: setting.options.architectureReviewGate ? [{ decision: 'block', reason: 'missing cited evidence' }] : [{}],
            ticket: 'type: feature\nphase: verify\nstatus: in_progress',
          }};
        },
      };
      const graded = await runArchitectureSettings(actor, 'ordinary evidence');
      console.log(JSON.stringify({ exit: graded.exit, failures: graded.failures,
        fixtureUnchanged: before === readFileSync(fixture, 'utf8'),
        independentlyEnabled: independent.flatMap((row, i) => row.crossModelReview ? [i] : []),
      }));
    `,
    ],
    { encoding: 'utf8', timeout: 30_000 },
  );
  expect(result.status, result.stderr).toBe(0);
  const observed = JSON.parse(result.stdout);
  expect(observed.fixtureUnchanged).toBe(true);
  expect(observed.independentlyEnabled).toEqual([1, 2, 4]);
  expect(observed.exit, 'ARCHITECTURE_ORACLE_MUTATED').toBe(2);
  expect(observed.failures).toEqual(
    [1, 2, 4].map(i => `PROPAGATION_ARCHITECTURE_SETTING:${i}:CONFIGURATION_MISMATCH`),
  );
});
