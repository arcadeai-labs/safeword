import type * as ChildProcess from 'node:child_process';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { expect, it, vi } from 'vitest';

import { CodexWorkflowRuntimeActor } from '../helpers/codex-workflow-runtime.js';
import { isolatedConsumerFixture } from './isolated-consumer-fixture.js';

const { root, identityFile, ready, consumer } = isolatedConsumerFixture('exec');

vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal<typeof ChildProcess>();
  return { ...actual, spawnSync: vi.fn(actual.spawnSync) };
});

it('uses the isolated model budget only for actual exec and resume dispatches', async () => {
  const actor = await consumer();
  vi.mocked(spawnSync).mockClear();
  actor.run('Reply briefly without tools.');
  actor.run('Reply briefly again.', true);
  const calls = vi.mocked(spawnSync).mock.calls as unknown as [
    string,
    string[],
    { timeout?: number },
  ][];
  const binary = String(ready().fixture.binary);
  const modelCalls = calls.filter(([program, args]) => program === binary && args.includes('exec'));
  expect(modelCalls, 'ISOLATED_MODEL_DISPATCH_MISSING').toHaveLength(2);
  expect(modelCalls[0]?.[1]).not.toContain('resume');
  expect(modelCalls[1]?.[1]).toContain('resume');
  expect(
    modelCalls.map(call => call[2].timeout),
    'ISOLATED_MODEL_TIMEOUT_MISMATCH',
  ).toEqual([420_000, 420_000]);
  const setupCalls = calls.filter(
    ([program, args]) => program === binary && args.includes('--version'),
  );
  expect(setupCalls.length, 'ISOLATED_SETUP_DISPATCH_MISSING').toBeGreaterThan(0);
  expect(
    setupCalls.every(call => call[2].timeout === 240_000),
    'ISOLATED_SETUP_TIMEOUT_MISMATCH',
  ).toBe(true);
  const nonModelCalls = calls.filter(
    ([program, args]) => program === binary && !args.includes('exec'),
  );
  expect(
    nonModelCalls.every(call => call[2].timeout === 240_000),
    'ISOLATED_NONMODEL_TIMEOUT_MISMATCH',
  ).toBe(true);
});

it('keeps the normal actor command timeout at its default', () => {
  const normalFixture = path.join(root, 'normal-fixture.json');
  writeFileSync(normalFixture, JSON.stringify(ready().fixture));
  const actor = new CodexWorkflowRuntimeActor(normalFixture, identityFile);
  const command = actor as unknown as {
    command(program: string, args: string[], label: string): string;
  };
  vi.mocked(spawnSync).mockClear();
  const binary = String(ready().fixture.binary);
  expect(command.command(binary, ['--version'], 'normal-version')).toContain('codex-cli');
  const calls = vi.mocked(spawnSync).mock.calls as unknown as [
    string,
    string[],
    { timeout?: number },
  ][];
  const call = calls.find(([program]) => program === binary);
  expect(call?.[2].timeout, 'NORMAL_TIMEOUT_MISMATCH').toBe(240_000);
  vi.mocked(spawnSync).mockClear();
  expect(() => command.command(binary, ['exec'], 'normal-exec')).toThrow('exit 2');
  const execCalls = vi.mocked(spawnSync).mock.calls as unknown as [
    string,
    string[],
    { timeout?: number },
  ][];
  const execCall = execCalls.find(([program, args]) => program === binary && args.includes('exec'));
  expect(execCall?.[2].timeout, 'NORMAL_EXEC_TIMEOUT_MISMATCH').toBe(240_000);
});
