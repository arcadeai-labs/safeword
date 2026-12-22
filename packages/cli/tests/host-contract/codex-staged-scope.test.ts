import assert from 'node:assert/strict';
import { readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { expect, it } from 'vitest';

import { prepareReviewPacket } from '../../src/review/packet.js';
import {
  workflowReviewCollaborators,
  workflowReviewContext,
  workflowReviewGroups,
} from '../helpers/codex-reviewed-workflow.js';
import { stagedReviewFixture } from './staged-review-fixture.js';

const { repo, state, originals, check, approve, authenticate, digest } = stagedReviewFixture();
const json = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
function replace(file: string, value: unknown) {
  if (!originals.has(file)) originals.set(file, readFileSync(file));
  writeFileSync(file, JSON.stringify(value));
}
async function reviews() {
  const [code, raw] = workflowReviewGroups(state.pair);
  return [await approve(code), await approve(raw)] as const;
}

// Construct the approved role independently from the helper under test.
function judgedRawRole() {
  const code = workflowReviewGroups(state.pair)[0];
  const index = path.join(state.pair.project, 'canonical-input-delta.json');
  const targets = Object.values<string>(json(index).inputs);
  expect(targets).toHaveLength(9);
  expect(code.targets.filter(file => targets.includes(file))).toEqual([]);
  expect(code.context).toHaveLength(6);
  const first = state.pair.stages[0];
  assert.ok(first);
  const staged = (file: string) => path.join(first.source, 'packages/cli', file);
  return {
    role: 'raw-deltas' as const,
    targets: [...targets, ...workflowReviewCollaborators.map(staged)],
    context: [...code.context, ...workflowReviewContext(state.pair.ownership).map(staged)],
  };
}

it('requires raw bytes as judged targets rather than context of an index target', async () => {
  const [code] = workflowReviewGroups(state.pair);
  const raw = judgedRawRole();
  const index = path.join(state.pair.project, 'canonical-input-delta.json');
  const oldRole = {
    ...raw,
    targets: [index],
    context: [...raw.context.filter(file => file !== index), ...raw.targets],
  };
  const codeId = await approve(code);
  const oldId = await approve(oldRole);
  expect(() => check(codeId, oldId)).toThrow('staging review targets incomplete');
  expect(workflowReviewGroups(state.pair)[1]).toEqual(raw);
  const rawId = await approve(raw);
  expect(check(codeId, rawId)).toEqual(state.pair);
});

it.each(['missing', 'extra', 'demoted'] as const)(
  'refuses %s judged raw targets after normal capture',
  async fault => {
    const [code] = workflowReviewGroups(state.pair);
    const raw = judgedRawRole();
    const first = raw.targets[0];
    assert.ok(first);
    if (fault === 'extra') {
      const a = state.pair.stages[0];
      assert.ok(a);
      raw.targets.push(path.join(a.source, 'packages/cli/src/schema.ts'));
    } else {
      raw.targets = raw.targets.slice(1);
      if (fault === 'demoted') raw.context.push(first);
    }
    const ids = [await approve(code), await approve(raw)] as const;
    expect(() => check(...ids)).toThrow(
      fault === 'extra' ? 'staging review targets differ' : 'staging review targets incomplete',
    );
  },
);

it('refuses a changed common input after both judged roles were current', async () => {
  const [code] = workflowReviewGroups(state.pair);
  const raw = judgedRawRole();
  const ids = [await approve(code), await approve(raw)] as const;
  const file = raw.context[0];
  assert.ok(file);
  originals.set(file, readFileSync(file));
  writeFileSync(file, `${readFileSync(file, 'utf8')}\n`);
  expect(() => check(...ids)).toThrow('staging review not approved/current');
});
it.each(['missing', 'extra', 'wrong-path'])(
  'refuses an approving job with %s raw input delta',
  async fault => {
    const file = path.join(state.pair.project, 'canonical-input-delta.json');
    const delta = json(file),
      inputs = delta.inputs ?? delta;
    const first = Object.keys(inputs)[0];
    assert.ok(first);
    if (fault === 'missing') Reflect.deleteProperty(inputs, first);
    else if (fault === 'extra') inputs['unlisted.ts'] = 'unlisted.json';
    else inputs[first] = `${String(inputs[first])}not the actual path`;
    replace(file, delta);
    const ids = await reviews();
    expect(() => check(...ids)).toThrow('input delta differs');
  },
);
it('refuses captured raw bytes that disagree with actual A/B inputs', async () => {
  const delta = json(path.join(state.pair.project, 'canonical-input-delta.json'));
  const file = Object.values<string>(delta.inputs)[0];
  assert.ok(file);
  const raw = json(file);
  raw.B = `${String(raw.B)}not the actual bytes`;
  replace(file, raw);
  const ids = await reviews();
  expect(() => check(...ids)).toThrow('raw input delta differs');
});
it('refuses an actual changed input omitted from the delta even with current inventory approval', async () => {
  const b = state.pair.stages[1];
  assert.ok(b);
  const file = path.join(b.source, 'packages/cli/src/schema.ts');
  originals.set(file, readFileSync(file));
  writeFileSync(file, `${readFileSync(file, 'utf8')}\n// changed staged input\n`);
  const inventory = json(b.inputs);
  inventory.roots['packages/cli/src']['schema.ts'] = digest(file);
  replace(b.inputs, inventory);
  const ids = await reviews();
  expect(() => check(...ids)).toThrow('input delta differs');
});
it('refuses an actual input tree that disagrees with its captured inventory', async () => {
  const b = state.pair.stages[1];
  assert.ok(b);
  const file = path.join(b.source, 'packages/cli/src/schema.ts');
  originals.set(file, readFileSync(file));
  writeFileSync(file, `${readFileSync(file, 'utf8')}\n// unrecorded input change\n`);
  const ids = await reviews();
  expect(() => check(...ids)).toThrow('input tree differs');
});
it('refuses raw-only currency loss while the code review remains current', async () => {
  const ids = await reviews();
  expect(check(...ids)).toEqual(state.pair);
  const delta = json(path.join(state.pair.project, 'canonical-input-delta.json'));
  const file = Object.values<string>(delta.inputs)[0];
  assert.ok(file);
  // Whitespace changes captured bytes without changing the parsed raw-delta value.
  originals.set(file, readFileSync(file));
  writeFileSync(file, `${readFileSync(file, 'utf8')}\n`);
  expect(authenticate(ids[0], workflowReviewGroups(state.pair)[0]).receipt.status).toBe('approved');
  expect(() => authenticate(ids[1], workflowReviewGroups(state.pair)[1])).toThrow(
    'staging review not approved/current',
  );
  expect(() => check(...ids)).toThrow('staging review not approved/current');
});
it.each(['keyset', 'baseline'])('refuses %s generation input faults', async fault => {
  for (const stage of state.pair.stages) {
    if (fault === 'keyset' && stage.label === 'A') continue;
    const file = path.join(stage.source, 'packages/cli/src/schema.ts');
    originals.set(file, readFileSync(file));
    const inventory = json(stage.inputs);
    if (fault === 'keyset') {
      rmSync(file);
      Reflect.deleteProperty(inventory.roots['packages/cli/src'], 'schema.ts');
    } else {
      writeFileSync(file, `${readFileSync(file, 'utf8')}\n// identical foreign baseline\n`);
      inventory.roots['packages/cli/src']['schema.ts'] = digest(file);
    }
    replace(stage.inputs, inventory);
  }
  const ids = await reviews();
  expect(() => check(...ids)).toThrow(
    fault === 'keyset' ? 'input keysets differ' : 'baseline input differs',
  );
});
it('requires B and rechecks execution inputs after an accepted pair', async () => {
  const ids = await reviews();
  check(...ids);
  const b = state.pair.stages[1];
  assert.ok(b);
  renameSync(b.source, `${b.source}-hidden`);
  try {
    expect(() => check(...ids)).toThrow(/ENOENT.*\/B/u);
  } finally {
    renameSync(`${b.source}-hidden`, b.source);
  }
  const file = path.join(b.source, 'packages/cli/tests/helpers/codex-reviewed-workflow.ts');
  originals.set(file, readFileSync(file));
  writeFileSync(file, `${readFileSync(file, 'utf8')}\n// post-acceptance change\n`);
  expect(() => check(...ids)).toThrow('capture/source version differs');
});

it('captures every owned Codex helper and the exercised entrypoints without projections', async () => {
  const ids = await reviews();
  expect(check(...ids)).toEqual(state.pair);
  const a = state.pair.stages[0];
  assert.ok(a);
  for (const relative of [
    ...readdirSync(path.join(repo, 'packages/cli/tests/helpers'))
      .filter(name => /^codex-.*\.(?:ts|py)$/u.test(name))
      .map(name => `packages/cli/tests/helpers/${name}`),
    'packages/cli/scripts/generate-codex-plugin.ts',
    'packages/cli/scripts/check-codex-internal-workflows.ts',
    'packages/cli/tests/fixtures/host-contract/codex-workflow-runtime.steps.ts',
    'packages/cli/tests/fixtures/host-contract/codex-workflow-closure.mjs',
    'packages/cli/tests/helpers/codex-workflow-observation.ts',
    'packages/cli/tests/helpers/codex-workflow-essential.ts',
    'packages/cli/tests/helpers/codex-workflow-git.ts',
    'packages/cli/tests/helpers/codex-workflow-picker.py',
    'steps/consistent-host-contract.steps.ts',
    'packages/cli/src/cli.ts',
    'packages/cli/src/review/coordinator.ts',
  ])
    expect(state.pair.targets).toContain(path.join(a.source, relative));
  const capturedPaths = new Set<string>();
  for (const group of workflowReviewGroups(state.pair)) {
    const captured = prepareReviewPacket(
      state.pair.project,
      'quality-review',
      group.targets,
      group.context,
    );
    try {
      expect(captured.excludedTargets).toEqual([]);
      expect(captured.sourceChanged()).toBe(false);
      expect(captured.snapshotChanged()).toBe(false);
      for (const file of [
        ...captured.packet.logical_files,
        ...(captured.packet.context_files ?? []),
      ]) {
        expect(file.representation).toBeUndefined();
        capturedPaths.add(path.resolve(state.pair.project, file.path));
      }
      const capacity = {
        stagedGroupCapacity: group.role,
        bytes: Buffer.byteLength(JSON.stringify(captured.packet), 'utf8'),
        targets: captured.packet.logical_files.length,
        context: captured.packet.context_files?.length,
      };
      process.stdout.write(`${JSON.stringify(capacity)}\n`);
    } finally {
      captured.cleanup();
    }
  }
  expect([...capturedPaths].toSorted((left, right) => left.localeCompare(right))).toEqual(
    [
      ...new Set([
        ...state.pair.targets,
        ...state.pair.context,
        ...workflowReviewContext(state.pair.ownership).map(file =>
          path.join(a.source, 'packages/cli', file),
        ),
      ]),
    ].toSorted((left, right) => left.localeCompare(right)),
  );
});
it.each(['omitted-capture', 'extra-capture'] as const)(
  'refuses %s of a relevant actual source',
  async fault => {
    const [code, raw] = workflowReviewGroups(state.pair);
    const a = state.pair.stages[0];
    assert.ok(a);
    const relevant = path.join(
      a.source,
      'packages/cli/tests/helpers/codex-workflow-observation.ts',
    );
    const targets =
      fault === 'omitted-capture'
        ? code.targets.filter(file => file !== relevant)
        : [...code.targets, path.join(a.source, 'packages/cli/src/schema-layouts.ts')];
    const ids = [await approve({ ...code, targets }), await approve(raw)] as const;
    expect(() => check(...ids)).toThrow(
      fault === 'omitted-capture'
        ? 'staging review targets incomplete'
        : 'staging review targets differ',
    );
  },
);

it.each(['omitted', 'extra'] as const)(
  'refuses %s source scope in the owned descriptor',
  async fault => {
    const a = state.pair.stages[0];
    assert.ok(a);
    const relevant = path.join(
      a.source,
      'packages/cli/tests/helpers/codex-workflow-observation.ts',
    );
    const targets =
      fault === 'omitted'
        ? state.pair.targets.filter(file => file !== relevant)
        : [...state.pair.targets, path.join(a.source, 'packages/cli/src/schema.ts')];
    replace(path.join(state.pair.project, 'staged-inputs.json'), { ...state.pair, targets });
    const ids = await reviews();
    expect(() => check(...ids)).toThrow('source targets differ');
  },
);

it('rechecks a newly covered B helper while both review receipts remain current', async () => {
  const ids = await reviews();
  expect(check(...ids)).toEqual(state.pair);
  const b = state.pair.stages[1];
  assert.ok(b);
  const file = path.join(b.source, 'packages/cli/tests/helpers/codex-workflow-observation.ts');
  originals.set(file, readFileSync(file));
  writeFileSync(file, `${readFileSync(file, 'utf8')}\n// changed B observation implementation\n`);
  const [code, raw] = workflowReviewGroups(state.pair);
  expect(authenticate(ids[0], code).receipt.status).toBe('approved');
  expect(authenticate(ids[1], raw).receipt.status).toBe('approved');
  expect(() => check(...ids)).toThrow('capture/source version differs');
});
