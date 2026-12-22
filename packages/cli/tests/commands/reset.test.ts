/**
 * Test Suite 11: Reset
 *
 * Tests for `safeword reset` command.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createConfiguredProject,
  createTemporaryDirectory,
  createTypeScriptPackageJson,
  fileExists,
  readTestFile,
  removeTemporaryDirectory,
  runCli,
  runConfirmedRemoval,
  writeTestFile,
} from '../helpers';

describe('Test Suite 11: Reset', () => {
  let temporaryDirectory: string;

  beforeEach(() => {
    temporaryDirectory = createTemporaryDirectory();
  });

  afterEach(() => {
    removeTemporaryDirectory(temporaryDirectory);
  });

  it('a confirmed reset removes the installed Safeword runtime', async () => {
    await createConfiguredProject(temporaryDirectory);

    const installedSkill = '.safeword/skills/audit/SKILL.md';
    expect(fileExists(temporaryDirectory, '.safeword/SAFEWORD.md')).toBe(true);
    expect(fileExists(temporaryDirectory, installedSkill)).toBe(true);

    const result = await runConfirmedRemoval(temporaryDirectory);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout).toContain('Complete');
    expect(result.stdout).toContain('Changed: yes');
    expect(result.stdout).toContain('uninstall --agents=none');
    expect(fileExists(temporaryDirectory, installedSkill)).toBe(false);
    expect(fileExists(temporaryDirectory, '.safeword')).toBe(false);
  });

  describe('Test 11.3: Non-interactive reset', () => {
    it('should require an exact plan in non-TTY mode', async () => {
      await createConfiguredProject(temporaryDirectory);

      const handbook = readTestFile(temporaryDirectory, '.safeword/SAFEWORD.md');

      const result = await runCli(['reset'], {
        cwd: temporaryDirectory,
        env: { CI: 'true' },
      });

      expect(result.exitCode).toBe(2);
      expect(result.stdout).toMatch(/--yes --plan [a-f\d]{64}\b/);
      expect(readTestFile(temporaryDirectory, '.safeword/SAFEWORD.md')).toBe(handbook);
    });
  });

  describe('Test 11.5: Removes hooks from settings.json', () => {
    it('should remove safeword hooks but preserve custom hooks', async () => {
      writeTestFile(
        temporaryDirectory,
        '.claude/settings.json',
        '{"hooks":{"SessionStart":[{"hooks":[{"type":"command","command":"bun .safeword/hooks/session-version.ts"}]}]}}\n',
      );
      await createConfiguredProject(temporaryDirectory);

      // Add a custom hook
      const settings = JSON.parse(readTestFile(temporaryDirectory, '.claude/settings.json'));
      settings.hooks.SessionStart ||= [];
      settings.hooks.SessionStart.push({
        command: 'echo "Custom preserved hook"',
        description: 'Custom',
      });
      writeTestFile(
        temporaryDirectory,
        '.claude/settings.json',
        JSON.stringify(settings, undefined, 2),
      );

      await runConfirmedRemoval(temporaryDirectory);

      expect(fileExists(temporaryDirectory, '.claude/settings.json')).toBe(true);

      const updatedSettings = JSON.parse(readTestFile(temporaryDirectory, '.claude/settings.json'));

      // Custom hook preserved
      const hasCustom = updatedSettings.hooks?.SessionStart?.some(
        (h: { command?: string }) => h.command === 'echo "Custom preserved hook"',
      );
      expect(hasCustom).toBe(true);

      // Safeword hooks removed (no references to .safeword)
      const settingsString = JSON.stringify(updatedSettings);
      expect(settingsString).not.toContain('.safeword/hooks');
    });
  });

  describe('Test 11.8: Removes link from AGENTS.md', () => {
    it('should remove safeword link but preserve other content', async () => {
      await createConfiguredProject(temporaryDirectory);

      writeTestFile(
        temporaryDirectory,
        'AGENTS.md',
        '**⚠️ ALWAYS READ FIRST:** `.safeword/SAFEWORD.md`\n\nThe SAFEWORD.md file contains core development patterns, workflows, and conventions.\nRead it BEFORE working on any task in this project.\n\n---\n\n## My Custom Section\n\nCustom content.\n',
      );

      await runConfirmedRemoval(temporaryDirectory);

      expect(fileExists(temporaryDirectory, 'AGENTS.md')).toBe(true);

      const updatedContent = readTestFile(temporaryDirectory, 'AGENTS.md');

      // Link removed
      expect(updatedContent).not.toContain('.safeword/SAFEWORD.md');

      // Custom content preserved
      expect(updatedContent).toContain('My Custom Section');
      expect(updatedContent).toContain('Custom content');
    });
  });

  describe('Test 11.9: Preserves linting config', () => {
    it('should keep eslint and prettier config', async () => {
      await createConfiguredProject(temporaryDirectory);

      expect(fileExists(temporaryDirectory, 'eslint.config.mjs')).toBe(true);
      expect(fileExists(temporaryDirectory, '.prettierrc')).toBe(true);

      const pkgBefore = JSON.parse(readTestFile(temporaryDirectory, 'package.json'));

      await runConfirmedRemoval(temporaryDirectory);

      // Linting files preserved
      expect(fileExists(temporaryDirectory, 'eslint.config.mjs')).toBe(true);
      expect(fileExists(temporaryDirectory, '.prettierrc')).toBe(true);

      // Standalone customer/tooling scripts survive, while Safeword-dependent
      // entry points are removed with the CLI they invoke.
      const pkgAfter = JSON.parse(readTestFile(temporaryDirectory, 'package.json'));
      expect(pkgAfter.scripts?.lint).toBeUndefined();
      expect(pkgAfter.scripts?.['lint:gherkin']).toBeUndefined();
      expect(pkgAfter.scripts?.format).toBe(pkgBefore.scripts?.format);
    });
  });

  describe('Test 11.10: Unconfigured project message', () => {
    it('should show nothing to remove message', async () => {
      createTypeScriptPackageJson(temporaryDirectory);
      // No setup

      const result = await runConfirmedRemoval(temporaryDirectory);

      expect(result.exitCode).toBe(0);
      expect(result.stdout.toLowerCase()).toMatch(/nothing|already|not configured/i);
    });
  });

  describe('Test 11.11: Removes safeword slash commands', () => {
    it('should remove safeword commands but preserve custom ones', async () => {
      await createConfiguredProject(temporaryDirectory);

      // Cursor is the project-authoritative command surface.
      expect(fileExists(temporaryDirectory, '.cursor/commands')).toBe(true);
      expect(fileExists(temporaryDirectory, '.cursor/commands/verify.md')).toBe(true);

      writeTestFile(
        temporaryDirectory,
        '.cursor/commands/my-custom-command.md',
        '# My Custom Command\n\nDo something custom.',
      );

      await runConfirmedRemoval(temporaryDirectory);

      // Custom command should be preserved
      expect(fileExists(temporaryDirectory, '.cursor/commands/my-custom-command.md')).toBe(true);
      const customContent = readTestFile(
        temporaryDirectory,
        '.cursor/commands/my-custom-command.md',
      );
      expect(customContent).toContain('My Custom Command');

      // Safeword commands should be removed.
      expect(fileExists(temporaryDirectory, '.cursor/commands/verify.md')).toBe(false);
    });
  });

  describe('Test 11.12: Removes MCP servers from .mcp.json', () => {
    it('should remove default MCP servers and preserve unrelated servers', async () => {
      await createConfiguredProject(temporaryDirectory);

      // Verify MCP config exists
      expect(fileExists(temporaryDirectory, '.mcp.json')).toBe(true);

      // Add a custom MCP server
      const mcpConfig = JSON.parse(readTestFile(temporaryDirectory, '.mcp.json'));
      mcpConfig.mcpServers['my-custom-server'] = {
        command: 'my-server',
        args: ['--port', '3000'],
      };
      writeTestFile(temporaryDirectory, '.mcp.json', JSON.stringify(mcpConfig, undefined, 2));

      await runConfirmedRemoval(temporaryDirectory);

      // .mcp.json should still exist with custom server
      expect(fileExists(temporaryDirectory, '.mcp.json')).toBe(true);

      const updatedConfig = JSON.parse(readTestFile(temporaryDirectory, '.mcp.json'));

      // Custom server preserved
      expect(updatedConfig.mcpServers['my-custom-server']).toBeDefined();
      expect(updatedConfig.mcpServers['my-custom-server'].command).toBe('my-server');

      // Safeword servers removed
      expect(updatedConfig.mcpServers.context7).toBeUndefined();
      expect(updatedConfig.mcpServers.playwright).toBeUndefined();
      expect(updatedConfig.mcpServers.openalex).toBeUndefined();
    });

    it('should delete or empty .mcp.json if only safeword servers remain', async () => {
      await createConfiguredProject(temporaryDirectory);

      // Overwrite with only safeword servers
      const mcpConfig = {
        mcpServers: {
          context7: { url: 'https://mcp.context7.com/mcp' },
          playwright: { command: 'bunx', args: ['@playwright/mcp@latest'] },
        },
      };
      writeTestFile(temporaryDirectory, '.mcp.json', JSON.stringify(mcpConfig, undefined, 2));

      await runConfirmedRemoval(temporaryDirectory);

      // Either .mcp.json is deleted OR mcpServers is empty
      if (fileExists(temporaryDirectory, '.mcp.json')) {
        const updatedConfig = JSON.parse(readTestFile(temporaryDirectory, '.mcp.json'));
        const serverCount = Object.keys(updatedConfig.mcpServers || {}).length;
        expect(serverCount).toBe(0);
      }
      // If file doesn't exist, test passes implicitly
    });
  });
});
