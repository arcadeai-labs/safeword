/**
 * Legacy Cursor project schema
 *
 * Tests for Cursor IDE configuration (rules, commands, hooks, MCP).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createTemporaryDirectory,
  createTypeScriptPackageJson,
  fileExists,
  initGitRepo,
  readTestFile,
  removeTemporaryDirectory,
  writeTestFile,
} from '../helpers';
import { legacyProjectResult, prepareLegacyProject } from '../helpers/legacy-project.js';

describe('Legacy Cursor project schema', () => {
  let temporaryDirectory: string;

  beforeEach(() => {
    temporaryDirectory = createTemporaryDirectory();
  });

  afterEach(() => {
    removeTemporaryDirectory(temporaryDirectory);
  });

  describe('Cursor Rules', () => {
    it('should create .cursor/rules/safeword-core.mdc', () => {
      createTypeScriptPackageJson(temporaryDirectory);
      initGitRepo(temporaryDirectory);

      prepareLegacyProject(temporaryDirectory);

      expect(fileExists(temporaryDirectory, '.cursor/rules/safeword-core.mdc')).toBe(true);

      const content = readTestFile(temporaryDirectory, '.cursor/rules/safeword-core.mdc');
      expect(content).toContain('alwaysApply: true');
      expect(content).toContain('@.safeword/SAFEWORD.md');
    });

    it('installs host-neutral worktree-entry verification guidance', () => {
      createTypeScriptPackageJson(temporaryDirectory);
      initGitRepo(temporaryDirectory);

      prepareLegacyProject(temporaryDirectory);

      const content = readTestFile(temporaryDirectory, '.safeword/SAFEWORD.md');
      expect(content).toContain('**Worktree entry (all hosts).**');
      expect(content).toContain('git rev-parse --show-toplevel');
      expect(content).toContain('git branch --show-current');
      expect(content).toContain('before evidence gathering or edits');
    });
  });

  describe('Cursor Commands', () => {
    it('should create .cursor/commands/ directory with command files', () => {
      createTypeScriptPackageJson(temporaryDirectory);
      initGitRepo(temporaryDirectory);

      prepareLegacyProject(temporaryDirectory);

      expect(fileExists(temporaryDirectory, '.cursor/commands')).toBe(true);
      expect(fileExists(temporaryDirectory, '.cursor/commands/lint.md')).toBe(true);
      expect(fileExists(temporaryDirectory, '.cursor/commands/quality-review.md')).toBe(true);
    });

    it('should install cursor commands from templates', () => {
      createTypeScriptPackageJson(temporaryDirectory);
      initGitRepo(temporaryDirectory);

      prepareLegacyProject(temporaryDirectory);

      // Cursor commands are installed (Claude commands moved to skills)
      expect(fileExists(temporaryDirectory, '.cursor/commands')).toBe(true);
    });
  });

  describe('Cursor Hooks', () => {
    it('should create .cursor/hooks.json with version and hooks', () => {
      createTypeScriptPackageJson(temporaryDirectory);
      initGitRepo(temporaryDirectory);

      prepareLegacyProject(temporaryDirectory);

      expect(fileExists(temporaryDirectory, '.cursor/hooks.json')).toBe(true);

      const hooksConfig = JSON.parse(readTestFile(temporaryDirectory, '.cursor/hooks.json'));
      expect(hooksConfig.version).toBe(1);
      expect(hooksConfig.hooks).toBeDefined();
      expect(hooksConfig.hooks.sessionStart).toBeDefined();
      expect(hooksConfig.hooks.afterFileEdit).toBeDefined();
      expect(hooksConfig.hooks.stop).toBeDefined();
    });

    it('should create Grok hook scripts in .safeword/hooks/grok/', () => {
      createTypeScriptPackageJson(temporaryDirectory);
      initGitRepo(temporaryDirectory);

      prepareLegacyProject(temporaryDirectory);

      expect(fileExists(temporaryDirectory, '.safeword/hooks/grok/after-file-edit.ts')).toBe(true);
      expect(fileExists(temporaryDirectory, '.safeword/hooks/grok/stop.ts')).toBe(true);
      expect(fileExists(temporaryDirectory, '.safeword/hooks/grok/gate-adapter.ts')).toBe(true);
      expect(fileExists(temporaryDirectory, '.safeword/hooks/session-cursor-auto-upgrade.ts')).toBe(
        true,
      );
      expect(fileExists(temporaryDirectory, '.safeword/hooks/grok/pre-tool-quality.ts')).toBe(true);
      expect(fileExists(temporaryDirectory, '.safeword/hooks/grok/before-shell-execution.ts')).toBe(
        true,
      );
      expect(fileExists(temporaryDirectory, '.safeword/hooks/grok/post-tool-quality.ts')).toBe(
        true,
      );
    });

    it('should reference correct hook script paths in hooks.json', () => {
      createTypeScriptPackageJson(temporaryDirectory);
      initGitRepo(temporaryDirectory);

      prepareLegacyProject(temporaryDirectory);

      // Cursor runs hooks from workspace root, so paths use ./ prefix
      const hooksConfig = JSON.parse(readTestFile(temporaryDirectory, '.cursor/hooks.json'));
      expect(hooksConfig.hooks.sessionStart[0].command).toBe(
        'bun ./.safeword/hooks/session-safeword-context.ts --agent=cursor',
      );
      expect(hooksConfig.hooks.sessionStart).toHaveLength(2);
      expect(hooksConfig.hooks.sessionStart[1].command).toBe(
        'bun ./.safeword/hooks/session-cursor-auto-upgrade.ts',
      );
      expect(hooksConfig.hooks.afterFileEdit[0].command).toBe(
        'bun ./.safeword/hooks/grok/after-file-edit.ts',
      );
      expect(hooksConfig.hooks.stop[0].command).toBe('bun ./.safeword/hooks/grok/stop.ts');
      // F2TKR3: no beforeSubmitPrompt gate — the phase gate lives at preToolUse
      // (path-aware, session-bound) to avoid the prompt-send catch-22.
      expect(hooksConfig.hooks.beforeSubmitPrompt).toBeUndefined();
      expect(hooksConfig.hooks.preToolUse[0].command).toBe(
        'bun ./.safeword/hooks/grok/pre-tool-quality.ts',
      );
      // preToolUse is scoped to the edit tool so it never spawns on reads/searches.
      expect(hooksConfig.hooks.preToolUse[0].matcher).toBe('Write');
      // The close edit runs acceptance too; preserve its forty-minute host budget.
      expect(hooksConfig.hooks.preToolUse[0].timeout).toBe(40 * 60);
      expect(hooksConfig.hooks.stop[0].loop_limit).toBe(1);
      expect(hooksConfig.hooks.beforeShellExecution[0].command).toBe(
        'bun ./.safeword/hooks/grok/before-shell-execution.ts',
      );
      expect(hooksConfig.hooks.beforeShellExecution[0].timeout).toBe(12);
      expect(hooksConfig.hooks.postToolUse[0].command).toBe(
        'bun ./.safeword/hooks/grok/post-tool-quality.ts',
      );
      expect(hooksConfig.hooks.postToolUse[0].matcher).toBe('Write|Shell');
    });

    it('should preserve user-authored Cursor hooks on setup', () => {
      createTypeScriptPackageJson(temporaryDirectory);
      initGitRepo(temporaryDirectory);
      writeTestFile(
        temporaryDirectory,
        '.cursor/hooks.json',
        `${JSON.stringify(
          {
            version: 1,
            hooks: {
              sessionStart: [{ command: 'node ./scripts/custom-session-start.js' }],
              preToolUse: [{ command: 'node ./scripts/custom-pre-tool.js', matcher: 'Write' }],
            },
          },
          undefined,
          2,
        )}\n`,
      );

      prepareLegacyProject(temporaryDirectory);

      const hooksConfig = JSON.parse(readTestFile(temporaryDirectory, '.cursor/hooks.json'));
      expect(
        hooksConfig.hooks.sessionStart.map((hook: { command: string }) => hook.command),
      ).toEqual([
        'node ./scripts/custom-session-start.js',
        'bun ./.safeword/hooks/session-safeword-context.ts --agent=cursor',
        'bun ./.safeword/hooks/session-cursor-auto-upgrade.ts',
      ]);
      expect(hooksConfig.hooks.preToolUse).toEqual([
        { command: 'node ./scripts/custom-pre-tool.js', matcher: 'Write' },
        {
          command: 'bun ./.safeword/hooks/grok/pre-tool-quality.ts',
          matcher: 'Write',
          failClosed: true,
          timeout: 40 * 60,
        },
      ]);
    });

    it('should replace older safeword Cursor shell hooks on setup', () => {
      createTypeScriptPackageJson(temporaryDirectory);
      initGitRepo(temporaryDirectory);
      writeTestFile(
        temporaryDirectory,
        '.cursor/hooks.json',
        `${JSON.stringify(
          {
            version: 1,
            hooks: {
              beforeShellExecution: [
                { command: 'node ./scripts/custom-shell-gate.js' },
                {
                  command: 'bun ./.safeword/hooks/grok/before-shell-execution.ts',
                  failClosed: true,
                },
              ],
            },
          },
          undefined,
          2,
        )}\n`,
      );

      prepareLegacyProject(temporaryDirectory);

      const hooksConfig = JSON.parse(readTestFile(temporaryDirectory, '.cursor/hooks.json'));
      expect(hooksConfig.hooks.beforeShellExecution).toEqual([
        { command: 'node ./scripts/custom-shell-gate.js' },
        {
          command: 'bun ./.safeword/hooks/grok/before-shell-execution.ts',
          failClosed: true,
          timeout: 12,
        },
      ]);
    });

    it('moves hooks installed under the former hooks/cursor path to hooks/grok', () => {
      createTypeScriptPackageJson(temporaryDirectory);
      initGitRepo(temporaryDirectory);
      prepareLegacyProject(temporaryDirectory);
      const current = readTestFile(temporaryDirectory, '.cursor/hooks.json');
      writeTestFile(
        temporaryDirectory,
        '.cursor/hooks.json',
        current.replaceAll('/hooks/grok/', '/hooks/cursor/'),
      );
      for (const name of [
        'after-file-edit',
        'before-shell-execution',
        'gate-adapter',
        'post-tool-quality',
        'pre-tool-quality',
        'stop',
      ]) {
        writeTestFile(temporaryDirectory, `.safeword/hooks/cursor/${name}.ts`, '// former');
      }

      expect(legacyProjectResult(temporaryDirectory, 'upgrade').status).toBe(0);

      expect(JSON.parse(readTestFile(temporaryDirectory, '.cursor/hooks.json'))).toEqual(
        JSON.parse(current),
      );
      expect(fileExists(temporaryDirectory, '.safeword/hooks/cursor')).toBe(false);
    });

    it('should preserve user-authored Cursor hooks on reset', () => {
      createTypeScriptPackageJson(temporaryDirectory);
      initGitRepo(temporaryDirectory);
      writeTestFile(
        temporaryDirectory,
        '.cursor/hooks.json',
        `${JSON.stringify(
          {
            version: 1,
            hooks: {
              sessionStart: [{ command: 'node ./scripts/custom-session-start.js' }],
            },
          },
          undefined,
          2,
        )}\n`,
      );

      prepareLegacyProject(temporaryDirectory);
      expect(legacyProjectResult(temporaryDirectory, 'remove').status).toBe(0);

      const hooksConfig = JSON.parse(readTestFile(temporaryDirectory, '.cursor/hooks.json'));
      expect(hooksConfig).toEqual({
        version: 1,
        hooks: {
          sessionStart: [{ command: 'node ./scripts/custom-session-start.js' }],
        },
      });
    });

    it('should set failClosed only on the blocking gate hooks (ANAXG4)', () => {
      createTypeScriptPackageJson(temporaryDirectory);
      initGitRepo(temporaryDirectory);

      prepareLegacyProject(temporaryDirectory);

      const hooksConfig = JSON.parse(readTestFile(temporaryDirectory, '.cursor/hooks.json'));

      // Blocking gates deny on crash/timeout/invalid-JSON instead of failing open.
      expect(hooksConfig.hooks.preToolUse[0].failClosed).toBe(true);
      expect(hooksConfig.hooks.beforeShellExecution[0].failClosed).toBe(true);

      // Observational hooks stay fail-open (default) — a crashing lint/state/nudge
      // hook must never block legitimate work.
      expect(hooksConfig.hooks.sessionStart[0].failClosed).toBeUndefined();
      expect(hooksConfig.hooks.afterFileEdit[0].failClosed).toBeUndefined();
      expect(hooksConfig.hooks.postToolUse[0].failClosed).toBeUndefined();
      expect(hooksConfig.hooks.stop[0].failClosed).toBeUndefined();
    });
  });

  describe('Cursor MCP Configuration', () => {
    it('should create .cursor/mcp.json with same servers as .mcp.json', () => {
      createTypeScriptPackageJson(temporaryDirectory);
      initGitRepo(temporaryDirectory);

      prepareLegacyProject(temporaryDirectory);

      expect(fileExists(temporaryDirectory, '.cursor/mcp.json')).toBe(true);

      const cursorMcp = JSON.parse(readTestFile(temporaryDirectory, '.cursor/mcp.json'));
      const claudeMcp = JSON.parse(readTestFile(temporaryDirectory, '.mcp.json'));

      expect(cursorMcp.mcpServers).toEqual(claudeMcp.mcpServers);
    });
  });

  describe('Reset removes Cursor files', () => {
    it('should remove .cursor directory on reset', () => {
      createTypeScriptPackageJson(temporaryDirectory);
      initGitRepo(temporaryDirectory);

      prepareLegacyProject(temporaryDirectory);
      expect(fileExists(temporaryDirectory, '.cursor')).toBe(true);

      expect(legacyProjectResult(temporaryDirectory, 'remove').status).toBe(0);
      expect(fileExists(temporaryDirectory, '.cursor')).toBe(false);
    });

    it('should remove .safeword/hooks/grok/ on reset', () => {
      createTypeScriptPackageJson(temporaryDirectory);
      initGitRepo(temporaryDirectory);

      prepareLegacyProject(temporaryDirectory);
      expect(fileExists(temporaryDirectory, '.safeword/hooks/grok')).toBe(true);

      expect(legacyProjectResult(temporaryDirectory, 'remove').status).toBe(0);
      expect(fileExists(temporaryDirectory, '.safeword/hooks/grok')).toBe(false);
    });
  });
});
