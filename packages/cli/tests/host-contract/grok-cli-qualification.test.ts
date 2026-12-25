import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { expect, it, onTestFinished, vi } from 'vitest';

import { runNativeProof } from '../../scripts/run-host-contract-proof.js';
import {
  cursorCliCases,
  hostContractFeature,
} from '../fixtures/host-contract/native-contract-cases.js';

const cucumber = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', async importOriginal => ({
  ...(await importOriginal<object>()),
  spawnSync: cucumber,
}));

const cases = cursorCliCases();
const rows = cases.map(row => ({
  name: row.scenario,
  line: row.line,
  steps: Array.from({ length: row.stepCount }, () => ({ result: { status: 'passed' } })),
}));

function qualify(elements: typeof rows) {
  cucumber.mockReset();
  let directory = '';
  cucumber.mockImplementationOnce((_command: string, args: string[]) => {
    expect(args).toContain(
      'packages/cli/tests/fixtures/host-contract/cucumber.native-cursor-cli.mjs',
    );
    const report = args.at(-1)?.slice('json:'.length);
    if (!report) throw new Error('Missing Cucumber output');
    directory = path.dirname(report);
    onTestFinished(() => {
      rmSync(directory, { recursive: true, force: true });
    });
    writeFileSync(report, JSON.stringify([{ uri: hostContractFeature, elements }]));
    return { status: 0 };
  });
  const result = runNativeProof(['--proof', 'native-cursor-cli', '--require-targets']);
  expect(result).toBe(0);
  expect(cucumber).toHaveBeenCalledTimes(1);
  return JSON.parse(readFileSync(path.join(directory, 'completed-cases.json'), 'utf8')).case_ids;
}

it('finishes Grok CLI qualification with one feature run and no additional live setup', () => {
  expect(qualify(rows)).toEqual(
    ['denied-write', 'allowed-write', 'catalogue-helper', 'portable-components'].map(
      name => `cursor-cli-${cases[0]?.version}-${name}`,
    ),
  );
});

it('rejects missing, duplicate and unexpected results even when Cucumber exits successfully', () => {
  expect(() => qualify(rows.slice(1))).toThrow('Expected every contracted CLI scenario');
  const duplicate = rows.map((row, index) => (index === 1 ? (rows[0] ?? row) : row));
  expect(() => qualify(duplicate)).toThrow(/strictly equal/u);
  const foreign = rows.map(row => ({ ...row, name: 'Unexpected scenario' }));
  expect(() => qualify(foreign)).toThrow(/strictly equal/u);
});
