/**
 * Test Suite 10: Diff
 *
 * Tests for `safeword diff` command.
 */

import nodePath from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createTemporaryDirectory,
  createTypeScriptPackageJson,
  removeTemporaryDirectory,
  runCli,
  writeTestFile,
} from '../helpers';
import { useConfiguredProject } from '../helpers/configured-project.js';

describe('Test Suite 10: Diff', () => {
  const copyConfiguredProject = useConfiguredProject();
  let temporaryDirectory: string;

  beforeEach(() => {
    temporaryDirectory = createTemporaryDirectory();
  });

  afterEach(() => {
    removeTemporaryDirectory(temporaryDirectory);
  });

  function writeUpdateCache(latestVersion: string): void {
    writeTestFile(
      temporaryDirectory,
      '.safeword/.update-cache.json',
      JSON.stringify({ latestVersion }),
    );
  }

  function registryMockEnvironment(script: string): Record<string, string> {
    writeTestFile(temporaryDirectory, 'mock-registry.mjs', script);
    const mockPath = nodePath.join(temporaryDirectory, 'mock-registry.mjs');
    return {
      NODE_OPTIONS: [process.env.NODE_OPTIONS, `--import=${pathToFileURL(mockPath).href}`]
        .filter(Boolean)
        .join(' '),
    };
  }

  function registryLatestEnvironment(latestVersion: string): Record<string, string> {
    return registryMockEnvironment(`globalThis.fetch = async () => ({
  ok: true,
  json: async () => ({ version: ${JSON.stringify(latestVersion)} }),
});
`);
  }

  function registryFailureEnvironment(): Record<string, string> {
    return registryMockEnvironment(`globalThis.fetch = async () => {
  throw new Error('offline');
};
`);
  }

  it('should show file counts without full diff', async () => {
    copyConfiguredProject(temporaryDirectory);

    // Modify version to create differences
    writeTestFile(temporaryDirectory, '.safeword/version', '0.0.1');

    const result = await runCli(['plan'], { cwd: temporaryDirectory });

    expect(result.exitCode).toBe(2);

    expect(result.stdout).toContain('Planned effects:');

    // Should NOT show full diff markers by default
    expect(result.stdout).not.toMatch(/^[+-]{3}/m);
    expect(result.stdout).not.toMatch(/^@@/m);
  });

  it('includes created or updated files in the JSON plan', async () => {
    copyConfiguredProject(temporaryDirectory);

    // Create a difference
    writeTestFile(temporaryDirectory, '.safeword/enrolled', 'edited\n');

    const result = await runCli(['plan', '--json'], { cwd: temporaryDirectory });

    expect(result.exitCode).toBe(2);

    const output = JSON.parse(result.stdout) as {
      data: { plan: { effects: { files: { kind: string }[] } } };
    };
    expect(output.data.plan.effects.files.map(effect => effect.kind)).toEqual(
      expect.arrayContaining([expect.stringMatching(/create|update/)]),
    );
  });

  describe('Local plans across project versions', () => {
    it('returns a versioned install plan for an older project', async () => {
      copyConfiguredProject(temporaryDirectory);

      // Set older project version
      writeTestFile(temporaryDirectory, '.safeword/version', '0.83.1');

      const result = await runCli(['plan', '--json'], { cwd: temporaryDirectory });

      expect(result.exitCode).toBe(2);
      expect(JSON.parse(result.stdout)).toMatchObject({
        schema_version: 1,
        state: 'action_required',
        data: { plan: { schema_version: 1, command: 'install' } },
      });
    });

    it('does not consult the registry while planning', async () => {
      copyConfiguredProject(temporaryDirectory);
      writeTestFile(temporaryDirectory, '.safeword/version', '0.0.1');

      const result = await runCli(['plan'], {
        cwd: temporaryDirectory,
        env: registryLatestEnvironment('999.0.0'),
      });

      expect(result.exitCode).toBe(2);
      expect(result.stdout).not.toContain('999.0.0');
      expect(result.stdout).toContain('Next: safeword install');
    });

    it('does not let cached registry metadata change the local plan', async () => {
      copyConfiguredProject(temporaryDirectory);
      writeTestFile(temporaryDirectory, '.safeword/version', '0.0.1');
      writeUpdateCache('999.0.0');

      const result = await runCli(['plan'], {
        cwd: temporaryDirectory,
        env: registryFailureEnvironment(),
      });

      expect(result.exitCode).toBe(2);
      expect(result.stdout).not.toContain('999.0.0');
      expect(result.stdout).toContain('Next: safeword install');
    });

    it('still produces a local plan when project config is newer than the CLI', async () => {
      copyConfiguredProject(temporaryDirectory);
      writeTestFile(temporaryDirectory, '.safeword/version', '999.0.0');

      const result = await runCli(['plan'], {
        cwd: temporaryDirectory,
        env: registryLatestEnvironment('999.1.0'),
      });

      expect(result.exitCode).toBe(2);
      expect(result.stdout).toContain('Next: safeword install');
      expect(result.stdout).not.toContain('bunx');
    });
  });

  it('shows planned file changes without raw diff hunks with --verbose', async () => {
    copyConfiguredProject(temporaryDirectory);

    // Create a modification
    writeTestFile(temporaryDirectory, '.safeword/eslint.config.mjs', '// Modified\n');

    const result = await runCli(['plan', '--verbose'], {
      cwd: temporaryDirectory,
    });

    expect(result.exitCode).toBe(2);
    expect(result.stdout).toContain('Planned effects:');
    expect(result.stdout).toMatch(/files: (create|update) /);
    expect(result.stdout).not.toMatch(/^@@.*@@/m);
  });

  it('should show the setup plan for an unconfigured project', async () => {
    createTypeScriptPackageJson(temporaryDirectory);
    // No setup

    const result = await runCli(['plan'], { cwd: temporaryDirectory });

    expect(result.exitCode).toBe(2);
    expect(result.stdout).toContain('Planned effects:');
    expect(result.stdout).toContain('Next: safeword install');
  });
});
