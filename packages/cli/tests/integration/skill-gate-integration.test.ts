/**
 * Integration: skill-invocation gate end-to-end (147)
 *
 * Exercises the wired path: stop-quality.ts hard-blocks feature done-phase
 * when /verify and /audit log entries are missing in the current session.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import {
  createTemporaryDirectory,
  createTypeScriptPackageJson,
  initGitRepo,
  INSTALL_DEPENDENCIES_ENV,
  removeTemporaryDirectory,
} from '../helpers.js';
import { prepareLegacyProject } from '../helpers/legacy-project.js';
import { runDoneGate, writeFeatureTicketAtDone, writeTicketAtDone } from './done-gate-harness.js';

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

  beforeAll(() => {
    projectDirectory = createTemporaryDirectory();
    createTypeScriptPackageJson(projectDirectory);
    initGitRepo(projectDirectory);
    prepareLegacyProject(projectDirectory, INSTALL_DEPENDENCIES_ENV);
  });

  afterAll(() => {
    if (projectDirectory) removeTemporaryDirectory(projectDirectory);
  });

  // A ticket left open by one test could be the one the hook checks in the next.
  afterEach(() => {
    rmSync(nodePath.join(projectDirectory, '.project', 'tickets'), {
      recursive: true,
      force: true,
    });
  });

  it('feature done blocks when /verify and /audit log entries are missing in this session', () => {
    writeFeatureTicketAtDone(projectDirectory, '901');
    writeSkillLog(projectDirectory, []);

    const result = runDoneGate(projectDirectory, 'session-901');

    expect(result.exitCode).toBe(0);
    expect(result.reason).toContain('/verify');
    expect(result.reason).toContain('/audit');
    expect(result.reason.toLowerCase()).toContain('missing');
    expect(result.reason).toContain('session-scoped proof');
    expect(result.reason).not.toContain('CLAUDE_SESSION_ID');
  });

  it('feature done blocks with only /audit missing', () => {
    writeFeatureTicketAtDone(projectDirectory, '902');
    writeSkillLog(projectDirectory, ['2026-05-15T00:00:00Z session-902 verify']);

    const result = runDoneGate(projectDirectory, 'session-902');

    expect(result.exitCode).toBe(0);
    expect(result.reason).toContain('/audit');
    expect(result.reason).not.toMatch(/Run \/verify/);
  });

  it('feature done passes (skill gate) when both /verify and /audit logged in this session', () => {
    writeFeatureTicketAtDone(projectDirectory, '903');
    writeSkillLog(projectDirectory, [
      '2026-05-15T00:00:00Z session-903 verify',
      '2026-05-15T00:00:01Z session-903 audit',
    ]);

    const result = runDoneGate(projectDirectory, 'session-903');

    // The skill gate passed; whether downstream gates also pass depends on
    // other ticket state. Assert exit code + raw stdout (not `reason`): a hook
    // crash yields an empty reason that would match negatively for free.
    expect(result.exitCode).toBe(0);
    expect(result.stdout).not.toContain('Required skill invocation');
  });

  it('feature done with only OTHER session entries still blocks', () => {
    writeFeatureTicketAtDone(projectDirectory, '904');
    writeSkillLog(projectDirectory, [
      '2026-05-15T00:00:00Z some-other-session verify',
      '2026-05-15T00:00:01Z some-other-session audit',
    ]);

    const result = runDoneGate(projectDirectory, 'session-904');

    expect(result.exitCode).toBe(0);
    expect(result.reason).toContain('/verify');
    expect(result.reason).toContain('/audit');
  });

  it('task done blocks until /audit is logged in this session', () => {
    writeTicketAtDone(projectDirectory, '911', 'task');
    writeSkillLog(projectDirectory, ['2026-05-15T00:00:00Z session-911 verify']);

    const result = runDoneGate(projectDirectory, 'session-911');

    expect(result.exitCode).toBe(0);
    expect(result.reason).toContain('/audit');
    expect(result.reason).not.toMatch(/Run \/verify/);
  });

  it('task done passes and names the reviews that ran', () => {
    writeTicketAtDone(projectDirectory, '913', 'task');
    writeSkillLog(projectDirectory, [
      '2026-05-15T00:00:00Z session-913 verify',
      '2026-05-15T00:00:01Z session-913 audit',
    ]);

    const result = runDoneGate(projectDirectory, 'session-913');

    expect(result.exitCode).toBe(0);
    expect(result.stdout).not.toContain('Required skill invocation');
    expect(result.stdout).toContain('Reviews run this session: /verify, /audit.');
  });

  it('patch done needs no reviews or verify.md and says nothing about them', () => {
    writeTicketAtDone(projectDirectory, '912', 'patch');
    const ticketFolder = nodePath.join(projectDirectory, '.project', 'tickets', '912');
    rmSync(nodePath.join(ticketFolder, 'verify.md'));
    writeSkillLog(projectDirectory, []);

    const result = runDoneGate(projectDirectory, 'session-912');

    expect(result.exitCode).toBe(0);
    expect(result.stdout).not.toContain('Required skill invocation');
    expect(result.stdout).not.toContain('verify.md');
    expect(result.stdout).not.toContain('Reviews run this session');
    const ticket = readFileSync(nodePath.join(ticketFolder, 'ticket.md'), 'utf8');
    expect(ticket).toContain('status: done');
  });
});
