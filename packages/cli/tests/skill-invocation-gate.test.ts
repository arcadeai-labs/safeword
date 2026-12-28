import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  checkSkillInvocations,
  requiredSkillsForDone,
} from '../templates/hooks/lib/skill-invocation-log.js';

function makeProjectWithLog(lines: string[]): string {
  const root = mkdtempSync(nodePath.join(tmpdir(), 'gate-'));
  mkdirSync(nodePath.join(root, '.safeword-project'), { recursive: true });
  writeFileSync(
    nodePath.join(root, '.safeword-project', 'skill-invocations.log'),
    lines.length > 0 ? `${lines.join('\n')}\n` : '',
  );
  return root;
}

describe('skill-invocation gate (147)', () => {
  describe('Rule: end-of-work reviews scale with the size of the change', () => {
    // The second arg is `wholeTicketPass` — the shared trigger
    // (wholeTicketPassApplies): ≥2 annotated loops, legacy/single-loop exempt.
    it.each(['task', 'feature'])('a %s requires verify and audit', type => {
      expect(requiredSkillsForDone(type, false)).toEqual(['verify', 'audit']);
    });

    it.each(['task', 'feature'])('a %s with several loops also requires quality-review', type => {
      expect(requiredSkillsForDone(type, true)).toEqual(['verify', 'audit', 'quality-review']);
    });

    it('a patch requires no reviews, even across several loops', () => {
      expect(requiredSkillsForDone('patch', false)).toEqual([]);
      expect(requiredSkillsForDone('patch', true)).toEqual([]);
    });

    it('any other ticket requires quality-review only when it has several loops', () => {
      expect(requiredSkillsForDone(undefined, false)).toEqual([]);
      expect(requiredSkillsForDone(undefined, true)).toEqual(['quality-review']);
    });
  });

  describe('Rule: Missing required skills hard-block', () => {
    it('passes when both verify and audit entries exist for current session', () => {
      const root = makeProjectWithLog([
        '2026-05-15T00:00:00Z session-abc verify',
        '2026-05-15T00:00:01Z session-abc audit',
      ]);

      const result = checkSkillInvocations({
        sessionId: 'session-abc',
        required: ['verify', 'audit'],
        rootDirectory: root,
      });

      expect(result.ok).toBe(true);
      expect(result.missing).toEqual([]);
    });

    it('fails when verify entry missing for current session', () => {
      const root = makeProjectWithLog(['2026-05-15T00:00:01Z session-abc audit']);

      const result = checkSkillInvocations({
        sessionId: 'session-abc',
        required: ['verify', 'audit'],
        rootDirectory: root,
      });

      expect(result.ok).toBe(false);
      expect(result.missing).toContain('verify');
      expect(result.missing).not.toContain('audit');
    });

    it('fails when both missing', () => {
      const root = makeProjectWithLog([]);

      const result = checkSkillInvocations({
        sessionId: 'session-abc',
        required: ['verify', 'audit'],
        rootDirectory: root,
      });

      expect(result.ok).toBe(false);
      expect(result.missing).toEqual(['verify', 'audit']);
    });

    it('other-session entries do not satisfy current-session gate', () => {
      const root = makeProjectWithLog([
        '2026-05-15T00:00:00Z other-session verify',
        '2026-05-15T00:00:01Z other-session audit',
      ]);

      const result = checkSkillInvocations({
        sessionId: 'session-abc',
        required: ['verify', 'audit'],
        rootDirectory: root,
      });

      expect(result.ok).toBe(false);
      expect(result.missing).toEqual(['verify', 'audit']);
    });

    it('log file missing fails closed (blocks)', () => {
      const root = mkdtempSync(nodePath.join(tmpdir(), 'gate-'));
      // No .safeword-project/ directory at all

      const result = checkSkillInvocations({
        sessionId: 'session-abc',
        required: ['verify', 'audit'],
        rootDirectory: root,
      });

      expect(result.ok).toBe(false);
      expect(result.missing).toEqual(['verify', 'audit']);
    });
  });

  describe('Rule: Log parsing is robust to malformed entries', () => {
    it('malformed lines (missing fields) are ignored, not crashed-on', () => {
      const root = makeProjectWithLog([
        'malformed-line-no-spaces',
        '2026-05-15T00:00:00Z session-abc verify',
        'partial line',
        '2026-05-15T00:00:01Z session-abc audit',
      ]);

      const result = checkSkillInvocations({
        sessionId: 'session-abc',
        required: ['verify', 'audit'],
        rootDirectory: root,
      });

      expect(result.ok).toBe(true);
    });

    it('empty log file means no invocations recorded', () => {
      const root = makeProjectWithLog([]);

      const result = checkSkillInvocations({
        sessionId: 'session-abc',
        required: ['verify', 'audit'],
        rootDirectory: root,
      });

      expect(result.ok).toBe(false);
      expect(result.missing).toEqual(['verify', 'audit']);
    });

    it('empty required list passes trivially', () => {
      const root = makeProjectWithLog([]);

      const result = checkSkillInvocations({
        sessionId: 'session-abc',
        required: [],
        rootDirectory: root,
      });

      expect(result.ok).toBe(true);
      expect(result.missing).toEqual([]);
    });
  });
});
