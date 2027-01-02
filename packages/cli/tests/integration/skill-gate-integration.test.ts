/**
 * Integration: skill-invocation gate end-to-end (147)
 *
 * Exercises the wired path: stop-quality.ts hard-blocks feature done-phase
 * when /verify and /audit log entries are missing in the current session.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createTemporaryDirectory,
  createTypeScriptPackageJson,
  initGitRepo,
  INSTALL_DEPENDENCIES_ENV,
  removeTemporaryDirectory,
} from '../helpers.js';
import { prepareLegacyProject } from '../helpers/legacy-project.js';
import { writeSessionState } from '../helpers/stop-hook.js';
import { runDoneGate, writeFeatureTicketAtDone } from './done-gate-harness.js';

function writeSkillLog(directory: string, entries: string[]): void {
  const safewordDirectory = nodePath.join(directory, '.project');
  mkdirSync(safewordDirectory, { recursive: true });
  writeFileSync(
    nodePath.join(safewordDirectory, 'skill-invocations.log'),
    entries.length > 0 ? `${entries.join('\n')}\n` : '',
  );
}

describe('skill-invocation gate: end-to-end (147)', () => {
  let projectDirectory: string;

  function prepareFeature(id: string): void {
    writeFeatureTicketAtDone(projectDirectory, id);
    writeSessionState(projectDirectory, `session-${id}`, { activeTicket: id });
  }

  beforeAll(() => {
    projectDirectory = createTemporaryDirectory();
    createTypeScriptPackageJson(projectDirectory);
    initGitRepo(projectDirectory);
    prepareLegacyProject(projectDirectory, INSTALL_DEPENDENCIES_ENV);
  });

  afterAll(() => {
    if (projectDirectory) removeTemporaryDirectory(projectDirectory);
  });

  it('feature done blocks when /verify and /audit log entries are missing in this session', () => {
    prepareFeature('901');
    writeSkillLog(projectDirectory, []);

    const result = runDoneGate(projectDirectory, 'session-901');

    expect(result.exitCode).toBe(0);
    expect(result.reason).toContain('/verify');
    expect(result.reason).toContain('/audit');
    expect(result.decision).toBe('block');
    expect(result.reason).toContain('901');
    expect(result.reason).toMatch(/session/i);
    expect(result.reason).not.toContain('CLAUDE_SESSION_ID');
  });

  it('feature done blocks with only /audit missing', () => {
    prepareFeature('902');
    writeSkillLog(projectDirectory, ['2026-05-15T00:00:00Z session-902 verify']);

    for (const stopHookActive of [false, true]) {
      const result = runDoneGate(projectDirectory, 'session-902', undefined, { stopHookActive });
      expect(result.exitCode).toBe(0);
      expect(result.decision).toBe('block');
      expect(result.reason).toContain('/audit');
      expect(result.reason).toContain('902');
      expect(result.reason).not.toContain('/verify');
    }
  });

  it('feature done passes (skill gate) when both /verify and /audit logged in this session', () => {
    prepareFeature('903');
    writeSkillLog(projectDirectory, [
      '2026-05-15T00:00:00Z session-903 verify',
      '2026-05-15T00:00:01Z session-903 audit',
    ]);

    const result = runDoneGate(projectDirectory, 'session-903');

    expect(result.exitCode).toBe(0);
    expect(result.decision, result.reason).toBeUndefined();
  });

  it('feature done with only OTHER session entries still blocks', () => {
    prepareFeature('904');
    writeSkillLog(projectDirectory, [
      '2026-05-15T00:00:00Z some-other-session verify',
      '2026-05-15T00:00:01Z some-other-session audit',
    ]);

    for (const stopHookActive of [false, true]) {
      const result = runDoneGate(projectDirectory, 'session-904', undefined, { stopHookActive });
      expect(result.exitCode).toBe(0);
      expect(result.decision).toBe('block');
      expect(result.reason).toContain('/verify');
      expect(result.reason).toContain('/audit');
    }
  });
});
