import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { getTemplatesDirectory } from '../../src/utils/fs.js';
import {
  createTemporaryDirectory,
  initGitRepo,
  removeTemporaryDirectory,
  startTicketBranch,
} from '../helpers.js';

const temporaryDirectories: string[] = [];
const dispatcherPath = nodePath.resolve(import.meta.dirname, '../../dist/opencode/dispatcher.js');

function markedProject(): string {
  const project = createTemporaryDirectory();
  temporaryDirectories.push(project);
  mkdirSync(nodePath.join(project, '.safeword'), { recursive: true });
  writeFileSync(nodePath.join(project, '.safeword', 'SAFEWORD.md'), '# enrolled\n');
  cpSync(
    nodePath.join(getTemplatesDirectory(), 'hooks'),
    nodePath.join(project, '.safeword', 'hooks'),
    { recursive: true },
  );
  return project;
}

afterEach(() => {
  for (const directory of temporaryDirectories) removeTemporaryDirectory(directory);
  temporaryDirectories.length = 0;
});

describe('packaged OpenCode dispatcher', () => {
  it('runs after being copied without sibling build chunks or node_modules', () => {
    const project = markedProject();
    const isolated = createTemporaryDirectory();
    temporaryDirectories.push(isolated);
    const copiedDispatcher = nodePath.join(isolated, 'dispatcher.mjs');
    copyFileSync(dispatcherPath, copiedDispatcher);

    const result = spawnSync(process.execPath, [copiedDispatcher], {
      cwd: project,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: project,
        SAFEWORD_AGENT_RUNTIME: 'opencode',
        SAFEWORD_CODEX_DENY_MODE: 'exit-code',
      },
      input: JSON.stringify({
        hook_event_name: 'PreToolUse',
        session_id: 'opencode-session',
        tool_name: 'Bash',
        tool_input: { command: 'printf safe' },
      }),
      encoding: 'utf8',
    });

    expect(result.status, result.stderr).toBe(0);
  });

  it.each([
    ['exit 0', 'printf safe', 0],
    ['exit 2', 'pkill node', 2],
  ] as const)(
    'TBU1.R2.S03 preserves the canonical guard %s contract',
    (_case, command, exitCode) => {
      const project = markedProject();
      const result = spawnSync(process.execPath, [dispatcherPath], {
        cwd: project,
        env: {
          ...process.env,
          CLAUDE_PROJECT_DIR: project,
          SAFEWORD_AGENT_RUNTIME: 'opencode',
          SAFEWORD_CODEX_DENY_MODE: 'exit-code',
        },
        input: JSON.stringify({
          hook_event_name: 'PreToolUse',
          session_id: 'opencode-session',
          tool_name: 'Bash',
          tool_input: { command },
        }),
        encoding: 'utf8',
      });

      expect(result.status, result.stderr).toBe(exitCode);
    },
  );

  it('checks unfinished scenarios and TypeScript proof before closing a feature', () => {
    const project = markedProject();
    const ticketDirectory = nodePath.join(project, '.project', 'tickets', 'T1-feature');
    mkdirSync(ticketDirectory, { recursive: true });
    mkdirSync(nodePath.join(project, 'features'), { recursive: true });
    writeFileSync(
      nodePath.join(ticketDirectory, 'ticket.md'),
      '---\ntype: feature\nphase: done\nstatus: in_progress\n---\n# Feature\n',
    );
    writeFileSync(
      nodePath.join(ticketDirectory, 'test-definitions.md'),
      'Feature source: `features/test.feature`.\n\n- [x] Scenario one\n',
    );
    writeFileSync(
      nodePath.join(ticketDirectory, 'verify.md'),
      '# Verify\n\n**PR Scope:** ✅ Diff matches ticket scope\n',
    );
    writeFileSync(
      nodePath.join(project, 'features', 'test.feature'),
      '@wip\nFeature: Test\n\n  Scenario: one\n    Given it works\n',
    );

    writeFileSync(nodePath.join(project, 'tsconfig.json'), '{"extends":"./base.json"}');
    initGitRepo(project);
    execFileSync('git', ['add', '.'], { cwd: project });
    execFileSync('git', ['commit', '-qm', 'baseline'], { cwd: project });
    startTicketBranch(project);
    const close = (command?: string, prefix = 'status: ', cwd = project) =>
      spawnSync(process.execPath, [dispatcherPath], {
        cwd: project,
        env: {
          ...process.env,
          CLAUDE_PROJECT_DIR: project,
          SAFEWORD_CLI: nodePath.resolve(import.meta.dirname, '../../src/cli.ts'),
          SAFEWORD_AGENT_RUNTIME: 'opencode',
          SAFEWORD_CODEX_DENY_MODE: 'exit-code',
        },
        input: JSON.stringify({
          cwd,
          hook_event_name: 'PreToolUse',
          session_id: 'opencode-session',
          tool_name: command ? 'apply_patch' : 'Edit',
          tool_input: command
            ? { command }
            : {
                file_path: nodePath.join(ticketDirectory, 'ticket.md'),
                old_string: `${prefix}in_progress`,
                new_string: `${prefix}done`,
              },
        }),
        encoding: 'utf8',
      });

    const result = close();
    expect(result.status).toBe(3);
    expect(result.stderr).toContain('features/test.feature');
    expect(result.stderr).toContain('@wip');
    writeFileSync(
      nodePath.join(project, 'features', 'test.feature'),
      'Feature: Test\n\n  Scenario: one\n    Given it works\n',
    );
    expect(close().status).toBe(0);
    const patch = (file: string) =>
      [
        '*** Begin Patch',
        '*** Update File: .project/tickets/T1-feature/ticket.md',
        '@@',
        '-status: in_progress',
        '+status: done',
        `*** Add File: ${file}`,
        '+export const n: number = "bad";',
        '*** End Patch',
      ].join('\n');
    expect(close(patch('README.md')).status).toBe(0);
    expect.soft(close(patch('base.json')).status).toBe(3);
    const nested = nodePath.join(project, 'packages', 'cli');
    mkdirSync(nested, { recursive: true });
    const relative = patch('../../base.json').replace('.project/', '../../.project/');
    const fromPackage = close(relative, undefined, nested);
    expect.soft(fromPackage.status, fromPackage.stderr).toBe(3);
    expect.soft(fromPackage.stderr).toContain('Apply the TypeScript edits first');
    const simultaneous = close(patch('src/new.ts'));
    expect(simultaneous.status).toBe(3);
    expect(simultaneous.stderr).toContain('safeword project verify');
    writeFileSync(nodePath.join(project, 'app.ts'), 'export const value: number = "bad";');
    const missing = close();
    expect(missing.status).toBe(3);
    expect(missing.stderr).toContain('safeword project verify');
    expect(close(undefined, '').status).toBe(3);
    writeFileSync(
      nodePath.join(ticketDirectory, 'ticket.md'),
      '---\ntype: feature\nphase: done\nstatus: done\n---\n# Feature\n',
    );
    const updateLog = patch('README.md').replace(
      '-status: in_progress\n+status: done',
      '-status: done\n+status: done\n+note: Updated',
    );
    expect(close(updateLog).status).toBe(0);
  });
});
