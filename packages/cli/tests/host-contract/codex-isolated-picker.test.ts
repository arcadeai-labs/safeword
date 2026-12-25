import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { expect, it, vi } from 'vitest';

import { CodexInternalWorkflowActor } from '../helpers/codex-internal-workflows.js';
import { isolatedConsumerFixture } from './isolated-consumer-fixture.js';

const originalStateHome = process.env.XDG_STATE_HOME;
const { root, identityFile, fault, ready, consumer } = isolatedConsumerFixture('picker');

function json(file: string) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

it('normal mode launches the real picker driver without a trust bypass', async () => {
  const { fixture } = ready();
  const normal = path.join(root, 'normal.json');
  writeFileSync(normal, JSON.stringify(fixture));
  const actor = new CodexInternalWorkflowActor(normal, identityFile);
  writeFileSync(fault, 'normal-trusted');
  // The fake review worker uses disposable XDG state; normal generation uses
  // the command's existing toolchain discovery, without changing mise trust.
  vi.stubEnv('XDG_STATE_HOME', originalStateHome);
  try {
    await actor.prepare();
  } finally {
    vi.stubEnv('XDG_STATE_HOME', path.join(root, 'test-keys'));
  }
  actor.inspectPicker();
  actor.assertPicker();
  expect(json(path.join(actor.artifacts, 'picker-native-argv.json'))).toEqual([
    fixture.binary,
    '--enable',
    'hooks',
    '--enable',
    'plugins',
    '--no-alt-screen',
    '-s',
    'workspace-write',
    '-a',
    'never',
  ]);
  expect(json(path.join(actor.artifacts, 'picker-observed-argv.json'))).toEqual(
    json(path.join(actor.artifacts, 'picker-native-argv.json')),
  );
});

it('preserves only a verified isolated picker launch after its evidence is restored', async () => {
  const actor = await consumer();
  const record = path.join(actor.artifacts, 'picker-native-argv.json');
  const receipt = path.join(actor.artifacts, 'preservation.json');
  async function expectRefusal(reason: string, variant: string) {
    await expect(actor.preserve(), variant).rejects.toThrow(reason);
    expect(existsSync(receipt), variant).toBe(false);
  }

  await expectRefusal('isolated behavior argv missing', 'no launch');
  actor.inspectPicker();
  actor.assertPicker();
  const actual: string[] = json(path.join(actor.artifacts, 'picker-observed-argv.json'));
  expect(actual).toContain('--dangerously-bypass-hook-trust');
  expect(actual).not.toContain('--dangerously-bypass-approvals-and-sandbox');
  const original = readFileSync(record);
  expect(JSON.parse(original.toString())).toEqual(actual);

  // Vary only the evidence for this launch. Each variant starts from the observed arguments.
  rmSync(record);
  await expectRefusal('isolated picker argv missing', 'missing record');
  const withoutFlag = actual.filter(argument => argument !== '--dangerously-bypass-hook-trust');
  writeFileSync(record, JSON.stringify(withoutFlag));
  await expectRefusal('isolated picker argv differs', 'missing flag');
  writeFileSync(record, JSON.stringify(['/foreign/vendor', ...actual.slice(1)]));
  await expectRefusal('isolated picker argv differs', 'foreign binary');

  writeFileSync(record, original);
  await actor.preserve();
  expect(json(receipt)).toMatchObject({
    mode: 'isolated-behavior',
    persistedHookTrustBypassed: true,
    nativeBehaviorArgv: [actual],
    fiveEnabledBindingsUnchanged: true,
    originalFiveTrustedBindingsUnchanged: true,
    admissionEligible: false,
  });
});
