import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { prepareReviewPacket } from '../../src/review/packet.js';
import { writePlanningInventories } from '../planning-fixtures.js';

const roots: string[] = [];
const owner = '.project/tickets/OWN982-review-context';
const ticket = `${owner}/ticket.md`;
const spec = `${owner}/spec.md`;
const target = 'implementation.ts';
const inventories = [
  '.project/principles.md',
  '.project/personas.md',
  '.project/surfaces.md',
] as const;

function fixture(contract = 'v1', type = 'feature') {
  const root = mkdtempSync(nodePath.join(tmpdir(), 'safeword-quality-review-context-'));
  roots.push(root);
  writePlanningInventories(root);
  mkdirSync(nodePath.join(root, owner), { recursive: true });
  writeFileSync(
    nodePath.join(root, ticket),
    `---\nid: OWN982\ntype: ${type}\nproduct_plan_contract: ${contract}\n---\n`,
  );
  writeFileSync(nodePath.join(root, spec), '# Product\n');
  writeFileSync(nodePath.join(root, target), 'export const approved = true;\n');
  return root;
}

afterEach(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
  roots.length = 0;
});

describe('general review project context boundaries', () => {
  it('includes each inventory once while keeping explicitly reviewed files as targets', () => {
    const prepared = prepareReviewPacket(
      fixture(),
      'quality-review',
      [target, inventories[1]],
      [ticket, inventories[0]],
    );
    try {
      expect(prepared.packet.logical_files.map(file => file.path)).toEqual([
        target,
        inventories[1],
      ]);
      expect(prepared.packet.context_files?.map(file => file.path)).toEqual([
        ticket,
        inventories[0],
        inventories[2],
      ]);
      expect(prepared.packet.planning_phase).toBeUndefined();
      expect(prepared.packet.planning_context).toBeUndefined();
    } finally {
      prepared.cleanup();
    }
  });

  it('recognizes an owned artifact among the reviewed targets', () => {
    const prepared = prepareReviewPacket(fixture(), 'quality-review', [target, spec]);
    try {
      expect(prepared.packet.context_files?.map(file => file.path)).toEqual(inventories);
      expect(prepared.packet.planning_phase).toBeUndefined();
    } finally {
      prepared.cleanup();
    }
  });

  it('does not infer a ticket owner from unrelated work', () => {
    const prepared = prepareReviewPacket(fixture(), 'quality-review', [target]);
    try {
      expect(prepared.packet.context_files).toBeUndefined();
    } finally {
      prepared.cleanup();
    }
  });

  it('does not infer ownership from a malformed ticket under review', () => {
    const root = fixture();
    writeFileSync(nodePath.join(root, ticket), '---\ninvalid: [\n---\n');
    const prepared = prepareReviewPacket(root, 'quality-review', [target], [ticket]);
    try {
      expect(prepared.packet.context_files?.map(file => file.path)).toEqual([ticket]);
    } finally {
      prepared.cleanup();
    }
  });

  it('keeps unrelated reviews available when project configuration is malformed', () => {
    const root = fixture();
    mkdirSync(nodePath.join(root, '.safeword'));
    writeFileSync(nodePath.join(root, '.safeword/config.json'), '{invalid');
    const prepared = prepareReviewPacket(root, 'quality-review', [target]);
    try {
      expect(prepared.packet.context_files).toBeUndefined();
    } finally {
      prepared.cleanup();
    }
  });

  it('refuses a current-contract review with a missing configured inventory', () => {
    const root = fixture();
    rmSync(nodePath.join(root, inventories[2]));
    expect(() => prepareReviewPacket(root, 'quality-review', [target], [ticket])).toThrow(
      expect.objectContaining({ contextRole: 'surfaces', contextPath: inventories[2] }),
    );
  });

  it.each([
    ['legacy', 'feature'],
    ['v1', 'task'],
  ])('keeps a %s %s review explicitly scoped', (contract, type) => {
    const prepared = prepareReviewPacket(
      fixture(contract, type),
      'quality-review',
      [target],
      [ticket],
    );
    try {
      expect(prepared.packet.context_files?.map(file => file.path)).toEqual([ticket]);
    } finally {
      prepared.cleanup();
    }
  });

  it('tracks automatically captured inventories for stale review detection', () => {
    const root = fixture();
    const prepared = prepareReviewPacket(root, 'quality-review', [target], [ticket]);
    try {
      expect(prepared.sourceChanged()).toBe(false);
      writeFileSync(nodePath.join(root, inventories[0]), '# Changed principles\n');
      expect(prepared.sourceChanged()).toBe(true);
    } finally {
      prepared.cleanup();
    }
  });
});
