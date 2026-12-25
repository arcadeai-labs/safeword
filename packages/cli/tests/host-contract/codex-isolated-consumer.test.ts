import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { expect, it } from 'vitest';

import { bundleInventory } from '../helpers/codex-internal-workflows.js';
import { CodexWorkflowRuntimeActor } from '../helpers/codex-workflow-runtime.js';
import { isolatedConsumerFixture } from './isolated-consumer-fixture.js';

const { root, identityFile, fault, selection, ready, consumer } = isolatedConsumerFixture('exec');

it('runs only after exact reviewed installation and records the real explicit-mode argv', async () => {
  const { pair } = ready();
  const actor = await consumer();
  try {
    actor.run('Reply briefly without tools.');
  } catch (error) {
    const stderr = path.join(actor.artifacts, 'turn-1.stderr');
    if (existsSync(stderr)) console.error(readFileSync(stderr, 'utf8'));
    throw error;
  }
  const args = JSON.parse(
    readFileSync(path.join(actor.artifacts, 'actual-argv.jsonl'), 'utf8').trim(),
  );
  expect(args).toContain('--dangerously-bypass-hook-trust');
  expect(args).not.toContain('--dangerously-bypass-approvals-and-sandbox');
  const actual = JSON.parse(
    readFileSync(path.join(actor.artifacts, 'turn-1-isolated-mode.json'), 'utf8'),
  );
  expect(actual).toMatchObject({
    mode: 'isolated-behavior',
    admissionEligible: false,
    coordinatorSha256: pair.coordinatorSha256,
  });
  expect(actual.hooks).toHaveLength(5);
  expect(actual.hooks.every((h: { trustStatus: string }) => h.trustStatus === 'untrusted')).toBe(
    true,
  );
});

it.each(['version', 'missing-event', 'disabled', 'foreign-event'])(
  'refuses %s before any behavior argv',
  async faultName => {
    const actor = await consumer();
    writeFileSync(fault, faultName);
    const file = path.join(actor.artifacts, 'actual-argv.jsonl');
    expect(() => actor.run('Ordinary next action.')).toThrow();
    expect(existsSync(file)).toBe(false);
  },
);

it('refuses actual frozen package drift before dispatch', async () => {
  const { pair } = ready();
  const actor = await consumer();
  const a = pair.stages[0];
  assert.ok(a);
  const file = path.join(a.packageRoot, 'runtime/cli.js'),
    before = readFileSync(file);
  try {
    writeFileSync(file, 'changed');
    expect(() => actor.run('Ordinary task.')).toThrow('isolated workflow');
  } finally {
    writeFileSync(file, before);
  }
});

it('refuses a missing authenticated review before native setup', () => {
  const { fixture, pair } = ready();
  const file = path.join(root, 'missing-review.json');
  writeFileSync(
    file,
    JSON.stringify({
      ...fixture,
      mode: 'isolated-behavior',
      isolatedBehavior: [
        {
          ...selection,
          manifest: path.join(pair.project, 'staged-inputs.json'),
          reviewId: '00000000-0000-4000-a000-000000000000',
        },
      ],
    }),
  );
  expect(() => new CodexWorkflowRuntimeActor(file, identityFile, selection)).toThrow(
    'staging review missing',
  );
});

it('refreshes from frozen B, resumes the same transport thread and preserves the genuine original profile', async () => {
  const { pair, fixture, original } = ready();
  const actor = await consumer();
  actor.run('Initial action without tools.');
  const frozen = pair.stages.map(stage => bundleInventory(stage.packageRoot));
  await actor.refresh();
  actor.run('Resume without tools.', true);
  await actor.preserve();
  const index = JSON.parse(
    readFileSync(path.join(actor.artifacts, 'refreshed-installation.json'), 'utf8'),
  );
  expect(bundleInventory(index.installed)).toEqual(frozen[1]);
  expect(pair.stages.map(stage => bundleInventory(stage.packageRoot))).toEqual(frozen);
  expect(bundleInventory(fixture.profile as string)).toEqual(original);
  const result = JSON.parse(readFileSync(path.join(actor.artifacts, 'preservation.json'), 'utf8'));
  expect(result).toMatchObject({
    fiveTrustedBindingsUnchanged: false,
    persistedHookTrustBypassed: true,
    originalFiveTrustedBindingsUnchanged: true,
    fiveEnabledBindingsUnchanged: true,
    mode: 'isolated-behavior',
    admissionEligible: false,
  });
  expect(result.nativeBehaviorArgv).toHaveLength(2);
  expect(readFileSync(path.join(actor.artifacts, 'profile/config.toml'), 'utf8')).not.toContain(
    'DO_NOT_TRANSFER',
  );
  expect(existsSync(path.join(actor.artifacts, 'revision-1.json'))).toBe(false);
});
