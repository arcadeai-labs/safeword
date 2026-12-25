import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { expect, it } from 'vitest';

import { workflowReviewGroups } from '../helpers/codex-reviewed-workflow.js';
import { stagedReviewFixture } from './staged-review-fixture.js';

const { state, originals, check, approve, authenticate } = stagedReviewFixture();

it('refuses an old nine-target review after valid authenticated capture', async () => {
  const [code] = workflowReviewGroups(state.pair);
  const index = JSON.parse(
    readFileSync(path.join(state.pair.project, 'canonical-input-delta.json'), 'utf8'),
  ) as { inputs: Record<string, string> };
  const targets = Object.values(index.inputs);
  expect(targets).toHaveLength(9);
  const raw = { role: 'raw-deltas' as const, targets, context: [...code.context] };
  expect(raw.context).toHaveLength(6);
  const ids = [await approve(code), await approve(raw)] as const;
  try {
    check(...ids);
  } catch (error) {
    expect(String(error)).toContain('staging review targets incomplete');
    return;
  }
  throw new Error('EXPANDED_STAGED_SCOPE_ACCEPTED');
}, 180_000);

it('accepts both fully captured current expanded roles', async () => {
  const [code, raw] = workflowReviewGroups(state.pair);
  expect(code.context).toHaveLength(6);
  const first = state.pair.stages[0];
  expect(first).toBeDefined();
  if (!first) throw new Error('missing staged fixture');
  const staged = (file: string) => path.join(first.source, 'packages/cli', file);
  const helperDirectory = staged('tests/helpers');
  const expectedCode = [
    ...readdirSync(helperDirectory)
      .filter(name => /^codex-.*\.(?:ts|py)$/u.test(name))
      .map(name => path.join(helperDirectory, name)),
    ...[
      'scripts/generate-codex-plugin.ts',
      'scripts/check-codex-internal-workflows.ts',
      'tests/fixtures/host-contract/codex-workflow-runtime.steps.ts',
      'tests/fixtures/host-contract/codex-workflow-closure.mjs',
      'tests/fixtures/host-contract/native-contract-cases.ts',
      'tests/helpers/contract-repo-fixture.ts',
      'src/cli.ts',
      'src/lifecycle/host-targets.ts',
      'src/review/command.ts',
      'src/review/coordinator.ts',
      'src/review/packet.ts',
      'src/review/job.ts',
      'src/review/planning-context-identity.ts',
      'templates/hooks/lib/read-receipt.ts',
      'templates/hooks/lib/safeword-cli.ts',
      'templates/hooks/run-review.ts',
    ].map(staged),
    path.join(first.source, 'steps/consistent-host-contract.steps.ts'),
    path.join(first.source, 'steps/world.ts'),
  ];
  expect(code.targets.toSorted((left, right) => left.localeCompare(right))).toEqual(
    expectedCode.toSorted((left, right) => left.localeCompare(right)),
  );
  const files = [
    'tests/fixtures/host-contract/codex-node-control.mjs',
    'tests/fixtures/host-contract/build-isolated-grader.mjs',
    'tests/fixtures/host-contract/isolated-grader-reviewer.cjs',
    'scripts/check-codex-internal-reference.ts',
    'scripts/check-codex-wiring-calibration.ts',
    'src/review/isolated-grader.ts',
    'src/review/runtime.ts',
    'tests/helpers/codex-wiring-capability.ts',
    'tests/helpers/codex-wiring-capability.fixture.ts',
    'tests/helpers/native-helper-command.ts',
    'tests/helpers/native-catalogue-probe.ts',
    'tests/helpers/propagation-policy-case.ts',
    'tests/fixtures/host-contract/codex-stop-observer.mjs',
  ];
  const index = JSON.parse(
    readFileSync(path.join(state.pair.project, 'canonical-input-delta.json'), 'utf8'),
  ) as { inputs: Record<string, string> };
  expect(raw.targets.toSorted((left, right) => left.localeCompare(right))).toEqual(
    [...Object.values(index.inputs), ...files.map(staged)].toSorted((left, right) =>
      left.localeCompare(right),
    ),
  );
  const reviewContext = [
    'src/review/coordinator.ts',
    'tests/helpers/codex-wiring-grade.ts',
    'tests/helpers/codex-reviewed-workflow.ts',
    'tests/review/isolated-grader-transport.test.ts',
    'tests/host-contract/codex-internal-reference.test.ts',
    'tests/host-contract/codex-wiring-calibration.test.ts',
    'tests/helpers/codex-wiring-dispatch.ts',
    'tests/helpers/codex-isolated-project.ts',
    'tests/helpers/codex-review-wiring.ts',
    'tests/fixtures/host-contract/codex-wiring-calibration.json',
    'src/review/codex-app-server-proof.ts',
  ];
  expect(raw.context).toEqual([...code.context, ...reviewContext.map(staged)]);
  expect(check(await approve(code), await approve(raw))).toEqual(state.pair);
}, 180_000);

it.each(['target', 'context'] as const)(
  'refuses missing collaborator %s after current capture',
  async fault => {
    const [code, raw] = workflowReviewGroups(state.pair);
    const altered =
      fault === 'target'
        ? { ...raw, targets: raw.targets.slice(0, -1) }
        : { ...raw, context: raw.context.slice(0, -1) };
    const ids = [await approve(code), await approve(altered)] as const;
    expect(() => check(...ids)).toThrow(
      fault === 'target'
        ? 'staging review targets incomplete'
        : 'staging review context incomplete',
    );
  },
  180_000,
);

it('refuses a collaborator changed after both reviews', async () => {
  const [code, raw] = workflowReviewGroups(state.pair);
  const ids = [await approve(code), await approve(raw)] as const;
  const file = raw.targets.at(-1);
  expect(file).toBeDefined();
  if (!file) throw new Error('missing collaborator fixture');
  originals.set(file, readFileSync(file));
  writeFileSync(file, `${readFileSync(file, 'utf8')}\n`);
  expect(() => authenticate(ids[1], raw)).toThrow('staging review not approved/current');
}, 180_000);
