import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterEach, beforeAll, expect, it } from 'vitest';

import {
  createCleanContractReader,
  createContractRepoFixture,
  runContractRepoCheck,
} from '../helpers/contract-repo-fixture.js';

const fixtures: string[] = [];
const clean = createCleanContractReader(runContractRepoCheck);
beforeAll(() => {
  clean();
}, 60_000);

afterEach(() => {
  for (const directory of fixtures.splice(0))
    rmSync(nodePath.dirname(directory), { recursive: true, force: true });
});

interface Target {
  agent: string;
  version: string;
  runtimes: string[];
  delivery_variants?: string[];
}

interface Targets {
  targets: Target[];
  first: Target;
  opencode: Target;
}

// Exercise the complete build for a missing runtime. The remaining variations
// affect only the independent target list, so check the graph before and after repair.
it.each([
  [
    'missing runtime',
    'all',
    ['HOST_CONTRACT_TARGET_MISSING'],
    ({ opencode }: Targets) => {
      opencode.runtimes = ['CLI'];
    },
  ],
  [
    'missing native delivery',
    'source',
    ['HOST_CONTRACT_TARGET_MISSING'],
    ({ targets }: Targets) => {
      const target = targets.find(row => row.agent === 'cursor' && row.runtimes.includes('IDE'));
      if (!target?.delivery_variants?.includes('native'))
        throw new Error('Missing Cursor IDE fixture');
      target.delivery_variants = target.delivery_variants.filter(delivery => delivery !== 'native');
      return `cursor:${target.version}:IDE:native`;
    },
  ],
  [
    'wrong version',
    'source',
    ['HOST_CONTRACT_TARGET_UNDECLARED'],
    ({ first }: Targets) => {
      first.version = 'unlisted';
    },
  ],
  [
    'wrong runtime',
    'source',
    ['HOST_CONTRACT_TARGET_UNDECLARED'],
    ({ first }: Targets) => {
      first.runtimes = ['TUI'];
    },
  ],
  [
    'extra host',
    'source',
    ['HOST_CONTRACT_TARGET_UNDECLARED', 'HOST_CONTRACT_GRAPH_LANE_UNKNOWN'],
    ({ targets }: Targets) => {
      targets.push({ agent: 'unselected', version: 'unlisted', runtimes: ['CLI'] });
    },
  ],
  [
    'duplicate delivery',
    'source',
    ['HOST_CONTRACT_GRAPH_LANE_DUPLICATE'],
    ({ targets, first }: Targets) => {
      targets.push(structuredClone(first));
    },
  ],
  [
    'wrong delivery',
    'source',
    ['HOST_CONTRACT_GRAPH_LANE_UNKNOWN'],
    ({ first }: Targets) => {
      first.delivery_variants = ['unregistered'];
    },
  ],
] as const)(
  'rejects %s at the public boundary and clears after repair',
  (_name, scope, codes, change) => {
    const directory = createContractRepoFixture({ generated: scope === 'all' });
    fixtures.push(directory);
    const file = nodePath.join(directory, 'packages/cli/tests/fixtures/host-contract/targets.json');
    const original = readFileSync(file, 'utf8');
    const matrix = JSON.parse(original) as { targets: Target[] };
    const first = matrix.targets[0];
    const opencode = matrix.targets.find(row => row.agent === 'opencode');
    expect(first).toBeDefined();
    expect(opencode).toBeDefined();
    if (!first || !opencode) throw new Error('Target fixture setup unavailable');
    const missingTarget = change({ targets: matrix.targets, first, opencode });
    writeFileSync(file, JSON.stringify(matrix));
    const rejected = runContractRepoCheck(directory, scope);
    const report = JSON.parse(rejected.output.trim()) as {
      findings: { code: string }[];
      data: { inventory_complete: boolean; admission_eligible: boolean };
    };
    expect(rejected.status).toBe(2);
    for (const code of codes)
      expect(report.findings).toContainEqual(
        expect.objectContaining({
          code,
          ...(missingTarget && { metadata: { id: missingTarget } }),
        }),
      );
    expect(report.data.inventory_complete).toBe(false);
    expect(report.data.admission_eligible).toBe(false);
    writeFileSync(file, original);
    const repaired = runContractRepoCheck(directory, scope);
    expect(repaired.status, repaired.output).toBe(0);
  },
);

it('rejects a product pin that disagrees with the independent current snapshot', () => {
  const directory = createContractRepoFixture();
  fixtures.push(directory);
  const baseline = clean();
  expect(baseline.entrypoint).toBe('packages/cli/scripts/check-host-contract.ts');
  expect(baseline.status, baseline.output).toBe(0);
  expect(JSON.parse(baseline.output).state).toBe('healthy');
  const file = nodePath.join(directory, 'packages/cli/src/lifecycle/host-releases.json');
  const original = readFileSync(file, 'utf8');
  const releases = JSON.parse(original);
  releases.codex.version = 'unlisted';
  writeFileSync(file, JSON.stringify(releases));
  const rejected = runContractRepoCheck(directory);
  expect(rejected.entrypoint).toBe(baseline.entrypoint);
  expect([0, 2], 'PRODUCT_PIN_CHECK_UNAVAILABLE').toContain(rejected.status);
  expect(rejected.status, 'PRODUCT_HOST_PIN_BYPASSED').toBe(2);
  expect(JSON.parse(rejected.output).findings).toContainEqual(
    expect.objectContaining({ code: 'HOST_CONTRACT_TARGET_UNDECLARED' }),
  );
  writeFileSync(file, original);
  const repaired = runContractRepoCheck(directory);
  expect(repaired.entrypoint).toBe(baseline.entrypoint);
  expect(repaired.status, repaired.output).toBe(0);
});
