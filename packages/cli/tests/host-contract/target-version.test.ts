import { rmSync } from 'node:fs';
import nodePath from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import hostReleases from '../../src/lifecycle/host-releases.json' with { type: 'json' };
import {
  createContractRepoFixture,
  runContractRepoCheck,
} from '../helpers/contract-repo-fixture.js';
import { expectedDeliveryLanes } from '../helpers/current-repo-check.js';
import {
  observeExactHostVersion,
  observeGrokBuildVersion,
} from '../helpers/host-contract-version.js';

const fixtures: string[] = [];
afterEach(() => {
  for (const directory of fixtures.splice(0))
    rmSync(nodePath.dirname(directory), { recursive: true, force: true });
});

describe('current-only required target selection', () => {
  it('publishes exactly the current required deliveries through the public checker', () => {
    const directory = createContractRepoFixture();
    fixtures.push(directory);
    const result = runContractRepoCheck(directory);
    const report = JSON.parse(result.output.trim()) as {
      errors: unknown[];
      data: { ownership_graph: { lanes: { id: string }[] }; admission_eligible: boolean };
    };
    expect(report.errors).toEqual([]);
    const expected = expectedDeliveryLanes;
    const actual = report.data.ownership_graph.lanes
      .map(row => row.id)
      .toSorted((left, right) => left.localeCompare(right));
    expect(
      actual.filter(id => !expected.includes(id)),
      'RETIRED_HOST_TARGET_REQUIRED',
    ).toEqual([]);
    expect(actual, 'CURRENT_HOST_TARGET_MISSING').toEqual(expected);
    expect(result.status).toBe(0);
    expect(report.data.admission_eligible).toBe(false);
  });
});

describe('required host version observations', () => {
  it.each([
    ['2.1.319', '2.1.319 (Claude Code)\n'],
    ['0.167.0', 'codex-cli 0.167.0\n'],
    ['3.35.11', '3.35.11\n'],
    [hostReleases.antigravity.version, `${hostReleases.antigravity.version}\n`],
    [hostReleases.opencode.version, `opencode v${hostReleases.opencode.version}\n`],
  ])('recognizes the exact required version %s', (expectedVersion, output) => {
    expect(observeExactHostVersion(expectedVersion, output)).toEqual({
      state: 'verified',
      version: expectedVersion,
    });
  });

  it('rejects a newer binary returned by a version-shaped download URL', () => {
    expect(observeExactHostVersion('3.35.11', '3.35.12\n')).toEqual({
      state: 'unavailable',
      reason: 'version-mismatch',
      expectedVersion: '3.35.11',
      observedVersion: '3.35.12',
    });
  });

  it.each([
    '',
    'requested 3.35.11; actually 3.35.12',
    '3.35.11\n3.35.12\n',
    'opencode v3.35.11-beta.1',
    '3.35.11 trailing diagnostics',
  ])('does not infer the required version from unreadable output %#', output => {
    expect(observeExactHostVersion('3.35.11', output)).toEqual({
      state: 'unavailable',
      reason: 'unreadable-version',
      expectedVersion: '3.35.11',
    });
  });
});

describe('Grok Build CLI identity', () => {
  const banner = 'grok 2.0.25 (d45bc0d81417, public 1.0.116) [unified]';
  it('uses the unified build even when the public version differs', () => {
    expect(observeGrokBuildVersion('2.0.25', banner)).toEqual({
      state: 'verified',
      version: '2.0.25',
    });
    expect(observeGrokBuildVersion('1.0.116', banner)).toMatchObject({
      state: 'unavailable',
      reason: 'version-mismatch',
      observedVersion: '2.0.25',
    });
  });

  it.each([
    '2.0.25',
    'grok 1.0.116',
    'grok 2.0.25 (d45bc0d81417) [stable]',
    '2026.11.05-86047df',
    `${banner}\nother`,
  ])('rejects an unverified CLI banner %s', output => {
    expect(observeGrokBuildVersion('2.0.25', output).state).toBe('unavailable');
  });
});
