import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { describe, expect, it } from 'vitest';

import { prepareReviewPacket } from '../../src/review/packet.js';
import { writePlanningInventories } from '../planning-fixtures.js';
import { PLANNING_ROLE_PRODUCT, writeImplementationRoleInputs } from '../planning-role-fixtures.js';

const root = nodePath.resolve(import.meta.dirname, '../../../..');

describe('architecture overview budget', () => {
  it.each([
    [32_767, 0, ''],
    [32_768, 0, '::warning::'],
    [65_536, 0, '::warning::'],
    [65_537, 1, '::error file=ARCHITECTURE.md::'],
  ] as const)('reports the CI outcome for %i bytes', (bytes, status, annotation) => {
    const cwd = mkdtempSync(nodePath.join(tmpdir(), 'architecture-budget-'));
    try {
      writeFileSync(nodePath.join(cwd, 'ARCHITECTURE.md'), Buffer.alloc(bytes, 'a'));
      const result = spawnSync('sh', [nodePath.join(root, 'scripts/check-architecture-size.sh')], {
        cwd,
        encoding: 'utf8',
      });
      expect(result.status).toBe(status);
      if (annotation === '') expect(result.stdout + result.stderr).toBe('');
      else expect(result.stdout + result.stderr).toContain(annotation);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('packages the repository overview and explicit approval records for an owned plan', () => {
    const records = [
      '.project/architecture/digest-bound-planning-decisions-in-the-shared-review-ledger.md',
      '.project/architecture/semantically-projected-planning-review-provenance.md',
    ];
    const plan = '.project/tickets/PLAN42-owned-plan/impl-plan.md';
    const project = mkdtempSync(nodePath.join(tmpdir(), 'architecture-overview-'));
    try {
      for (const path of ['ARCHITECTURE.md', ...records]) {
        mkdirSync(nodePath.dirname(nodePath.join(project, path)), { recursive: true });
        cpSync(nodePath.join(root, path), nodePath.join(project, path));
      }
      const ticket = nodePath.join(project, nodePath.dirname(plan));
      mkdirSync(ticket, { recursive: true });
      writeFileSync(
        nodePath.join(ticket, 'ticket.md'),
        '---\nid: PLAN42\ntype: feature\nproduct_plan_contract: v1\n---\n# Ticket\n',
      );
      writeFileSync(nodePath.join(ticket, 'spec.md'), PLANNING_ROLE_PRODUCT);
      writeFileSync(nodePath.join(project, plan), '# Implementation Plan\n');
      writePlanningInventories(project);
      writeImplementationRoleInputs(project, plan, 'owned-plan.feature');
      mkdirSync(nodePath.join(project, '.safeword'));
      writeFileSync(
        nodePath.join(project, '.safeword/config.json'),
        JSON.stringify({ paths: { architecture: 'ARCHITECTURE.md' } }),
      );

      const prepared = prepareReviewPacket(project, 'plan-implementation', [plan], records);
      try {
        expect(prepared.packet.planning_phase).toBe('plan-implementation');
        for (const path of ['ARCHITECTURE.md', ...records]) {
          const file = prepared.packet.context_files?.find(candidate => candidate.path === path);
          expect(file?.content).toBe(readFileSync(nodePath.join(root, path), 'utf8'));
        }
      } finally {
        prepared.cleanup();
      }
    } finally {
      rmSync(project, { recursive: true, force: true });
    }
  });
});
