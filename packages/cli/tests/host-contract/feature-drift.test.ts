import { appendFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { afterAll, beforeAll, expect, it } from 'vitest';

import { grokCliHookManifest } from '../../src/cursor-plugin/bindings.js';
import { referencedWorkflows } from '../../src/host-contract/catalogue.js';
import { grokDeliveryFindings } from '../../src/host-contract/grok-delivery.js';
import {
  createContractRepoFixture,
  runContractRepoCheck,
} from '../helpers/contract-repo-fixture.js';

const fixture = { root: '' };
beforeAll(() => {
  fixture.root = createContractRepoFixture();
}, 90_000);
afterAll(() => {
  if (fixture.root) rmSync(path.dirname(fixture.root), { recursive: true, force: true });
});

function check() {
  const result = runContractRepoCheck(fixture.root);
  return JSON.parse(result.output);
}

it('keeps editor continuation off the Grok CLI while retaining both editor deliveries', () => {
  const report = check();
  expect(report.state).toBe('healthy');
  const stop = report.data.ownership_graph.handler_facets.find(
    (row: { id: string }) => row.id === 'behavior:completion.session-evidence',
  );
  const grok = stop.lanes.filter((lane: { id: string }) => lane.id.startsWith('cursor:'));
  for (const delivery of ['native', 'project-hooks'])
    expect(grok).toContainEqual(
      expect.objectContaining({
        id: expect.stringContaining(`:IDE:${delivery}`),
        applicable: true,
      }),
    );
  expect(grok).toContainEqual(
    expect.objectContaining({ id: expect.stringContaining(':CLI:native'), applicable: false }),
  );
}, 60_000);

it('rejects a shared behavior with no routes even when its owner is already registered', () => {
  const file = path.join(fixture.root, 'packages/cli/templates/hooks/lib/behavior-contract.ts');
  const original = readFileSync(file);
  const portable = path.join(fixture.root, 'packages/cli/src/antigravity/bindings.ts');
  const originalBindings = readFileSync(portable);
  try {
    appendFileSync(
      file,
      `
SHARED_BEHAVIOR_BINDINGS.push({
  id: 'probe.missing', owner: 'hooks/pre-tool-quality.ts',
  requireExplicitRoutes: true, trigger: 'pre_tool', guarantees: ['reject_action'],
});
`,
    );
    // Antigravity creates a real route from the shared declaration. Remove
    // only that generated probe binding so the missing-route case is genuine.
    appendFileSync(
      portable,
      `
const probe = portableBindings.findIndex(row => row.behavior === 'probe.missing');
if (probe < 0) throw new Error('Expected automatic Antigravity route');
portableBindings.splice(probe, 1);
`,
    );
    const report = check();
    const missing = report.findings.filter(
      (row: { code: string }) => row.code === 'HOST_CONTRACT_BEHAVIOR_ROUTE_MISSING',
    );
    for (const lane of report.data.ownership_graph.lanes)
      expect(missing).toContainEqual(
        expect.objectContaining({ message: expect.stringContaining(`probe.missing/${lane.id}`) }),
      );
  } finally {
    writeFileSync(portable, originalBindings);
    writeFileSync(file, original);
  }
}, 60_000);

it('requires the other capable clients when a local guard becomes shared', () => {
  const file = path.join(fixture.root, 'packages/cli/templates/hooks/lib/behavior-contract.ts');
  const original = readFileSync(file);
  try {
    appendFileSync(
      file,
      `
const index = SHARED_BEHAVIOR_BINDINGS.findIndex(row => row.id === 'git.repair-bare-state');
SHARED_BEHAVIOR_BINDINGS[index] = { ...SHARED_BEHAVIOR_BINDINGS[index]!, scope: undefined };
`,
    );
    const missing = check()
      .findings.filter(
        (row: { code: string }) => row.code === 'HOST_CONTRACT_BEHAVIOR_ROUTE_MISSING',
      )
      .map((row: { message: string }) => row.message);
    for (const host of ['cursor', 'codex', 'opencode'])
      expect(missing).toContainEqual(expect.stringContaining(`git.repair-bare-state/${host}:`));
    expect(missing).not.toContainEqual(expect.stringContaining('git.repair-bare-state/claude:'));
  } finally {
    writeFileSync(file, original);
  }
}, 60_000);

it.each(['missing', 'duplicate', 'wrong event', 'fail open'])(
  'rejects a %s Grok pre-tool guard in the emitted manifest',
  fault => {
    const manifest = JSON.parse(grokCliHookManifest());
    const guards = manifest.hooks.PreToolUse;
    switch (fault) {
      case 'missing': {
        delete manifest.hooks.PreToolUse;
        break;
      }
      case 'duplicate': {
        guards.push(guards[0]);
        break;
      }
      case 'wrong event': {
        manifest.hooks.PostToolUse.push(guards.pop());
        break;
      }
      case 'fail open': {
        guards[0].hooks[0].failClosed = false;
        break;
      }
      default: {
        throw new Error(`Unexpected fault: ${fault}`);
      }
    }
    expect(grokDeliveryFindings(JSON.stringify(manifest))).toContainEqual(
      expect.objectContaining({
        code: 'HOST_CONTRACT_GROK_DELIVERY_MISMATCH',
        message: expect.stringContaining('PreToolUse'),
      }),
    );
  },
);

it('recognizes explicit references and ignores paths and URLs', () => {
  expect(
    referencedWorkflows(
      [
        'See `/removed`, $safeword:old, /safeword:retired and .safeword/skills/legacy/SKILL.md.',
        'Run /bin/sh or use /tmp/example. See https://example.org/debug.',
      ].join(' '),
    ),
  ).toEqual(new Set(['removed', 'old', 'retired', 'legacy']));
});

it('names the caller of a removed skill without treating paths as workflows', () => {
  const file = path.join(fixture.root, 'packages/cli/templates/skills/debug/SKILL.md');
  const original = readFileSync(file);
  try {
    appendFileSync(
      file,
      [
        '',
        'Run /retire-demo now. See /tmp/example or https://example.com/docs.',
        'Read .safeword/guides/retired.md and .safeword/skills/bdd/REMOVED.md.',
      ].join('\n'),
    );
    const missing = check().findings.filter(
      (row: { code: string }) => row.code === 'HOST_CONTRACT_WORKFLOW_REFERENCE_MISSING',
    );
    expect(missing).toHaveLength(3);
    for (const target of ['retire-demo', 'guides/retired.md', 'bdd/REMOVED.md']) {
      expect(missing).toContainEqual(
        expect.objectContaining({
          message: expect.stringContaining(target),
        }),
      );
    }
    for (const finding of missing) expect(finding.message).toContain('debug/SKILL.md');
  } finally {
    writeFileSync(file, original);
  }
}, 60_000);
