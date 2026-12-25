/**
 * Test Suite: Sync Config Command
 *
 * Tests for `safeword sync-config` command.
 * See: .safeword/planning/test-definitions/feature-architecture-audit.md
 */

import { unlinkSync } from 'node:fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createTemporaryDirectory,
  createTypeScriptPackageJson,
  fileExists,
  initGitRepo,
  readTestFile,
  removeTemporaryDirectory,
  runCli,
  writeTestFile,
} from '../helpers';
import { useConfiguredProject } from '../helpers/configured-project.js';

describe('Sync Config Command', () => {
  const generatedPath = '.safeword/depcruise-config.cjs';
  const wrapperPath = '.dependency-cruiser.cjs';
  const copyConfiguredProject = useConfiguredProject();
  let temporaryDirectory: string;

  beforeEach(() => {
    temporaryDirectory = createTemporaryDirectory();
  });

  afterEach(() => {
    removeTemporaryDirectory(temporaryDirectory);
  });

  it('should fail with error message when not configured', async () => {
    createTypeScriptPackageJson(temporaryDirectory);
    initGitRepo(temporaryDirectory);

    const result = await runCli(['project', 'sync-config'], { cwd: temporaryDirectory });

    expect(result.exitCode).not.toBe(0);
    expect(result.stdout + result.stderr).toContain('safeword install');
  });

  it('creates the generated rules and a root wrapper that loads them', async () => {
    copyConfiguredProject(temporaryDirectory);
    expect(fileExists(temporaryDirectory, generatedPath)).toBe(false);
    expect(fileExists(temporaryDirectory, wrapperPath)).toBe(false);

    const result = await runCli(['project', 'sync-config'], { cwd: temporaryDirectory });

    expect(result.exitCode, result.stderr).toBe(0);
    const generated = readTestFile(temporaryDirectory, generatedPath);
    expect(generated).toContain('module.exports');
    expect(generated).toContain('forbidden');
    expect(readTestFile(temporaryDirectory, wrapperPath)).toContain(generatedPath);
  });

  it('should preserve user customizations in .dependency-cruiser.cjs', async () => {
    copyConfiguredProject(temporaryDirectory);

    // Create custom main config
    const customContent = `// Custom config\nmodule.exports = { custom: true };`;
    writeTestFile(temporaryDirectory, wrapperPath, customContent);

    const result = await runCli(['project', 'sync-config'], { cwd: temporaryDirectory });

    expect(result.exitCode).toBe(0);

    // Main config should be unchanged
    const config = readTestFile(temporaryDirectory, wrapperPath);
    expect(config).toBe(customContent);

    // But generated config should exist
    expect(fileExists(temporaryDirectory, generatedPath)).toBe(true);
  });

  it('should generate rules based on detected project structure', async () => {
    copyConfiguredProject(temporaryDirectory);

    // Create architecture directories
    writeTestFile(temporaryDirectory, 'src/utils/helper.ts', 'export const x = 1;');
    writeTestFile(
      temporaryDirectory,
      'src/components/Button.tsx',
      'export const Button = () => null;',
    );

    const result = await runCli(['project', 'sync-config'], { cwd: temporaryDirectory });

    expect(result.exitCode).toBe(0);

    // Generated config should reflect detected architecture
    const config = readTestFile(temporaryDirectory, generatedPath);
    expect(config).toContain('forbidden');
    // Should always have no-circular rule
    expect(config).toContain('no-circular');
  });

  it('should generate monorepo layer rules from package.json workspaces', async () => {
    copyConfiguredProject(temporaryDirectory);

    // Update package.json with workspaces
    const packageJson = JSON.parse(readTestFile(temporaryDirectory, 'package.json'));
    packageJson.workspaces = ['packages/*', 'apps/*', 'libs/*'];
    writeTestFile(temporaryDirectory, 'package.json', JSON.stringify(packageJson, undefined, 2));

    const result = await runCli(['project', 'sync-config'], { cwd: temporaryDirectory });

    expect(result.exitCode).toBe(0);

    // Generated config should have monorepo hierarchy rules
    const config = readTestFile(temporaryDirectory, generatedPath);
    expect(config).toContain('libs-cannot-import-packages-or-apps');
    expect(config).toContain('packages-cannot-import-apps');
  });

  it('should not modify .safeword/depcruise-config.cjs when on-disk matches generated', async () => {
    copyConfiguredProject(temporaryDirectory);
    const sync = await runCli(['project', 'sync-config'], { cwd: temporaryDirectory });
    expect(sync.exitCode, sync.stderr).toBe(0);

    const before = readTestFile(temporaryDirectory, generatedPath);

    const result = await runCli(['project', 'sync-config', '--check'], { cwd: temporaryDirectory });

    expect(result.exitCode).toBe(0);
    const after = readTestFile(temporaryDirectory, generatedPath);
    expect(after).toBe(before);
  });

  it('should report drift and leave the existing file untouched', async () => {
    copyConfiguredProject(temporaryDirectory);
    const sync = await runCli(['project', 'sync-config'], { cwd: temporaryDirectory });
    expect(sync.exitCode, sync.stderr).toBe(0);

    // Simulate drift: customer's committed config diverged from what would be generated
    const driftedContent = '// drifted - not what generator would produce\nmodule.exports = {};';
    writeTestFile(temporaryDirectory, generatedPath, driftedContent);

    const result = await runCli(['project', 'sync-config', '--check'], { cwd: temporaryDirectory });

    expect(result.exitCode).not.toBe(0);
    expect(result.stdout + result.stderr).toMatch(/sync-config/);
    const after = readTestFile(temporaryDirectory, generatedPath);
    expect(after).toBe(driftedContent);
  });

  it('reports regeneration of an existing drifted config as an update', async () => {
    copyConfiguredProject(temporaryDirectory);
    const sync = await runCli(['project', 'sync-config'], { cwd: temporaryDirectory });
    expect(sync.exitCode, sync.stderr).toBe(0);
    writeTestFile(temporaryDirectory, generatedPath, '// drifted\nmodule.exports = {};');

    const result = await runCli(['project', 'sync-config', '--json'], { cwd: temporaryDirectory });

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      effects: {
        files: expect.arrayContaining([{ kind: 'update', target: generatedPath }]),
      },
    });
  });

  it('should report drift without creating the file', async () => {
    copyConfiguredProject(temporaryDirectory);
    expect(fileExists(temporaryDirectory, generatedPath)).toBe(false);

    const result = await runCli(['project', 'sync-config', '--check'], { cwd: temporaryDirectory });

    expect(result.exitCode).not.toBe(0);
    expect(fileExists(temporaryDirectory, generatedPath)).toBe(false);
  });

  it('should report the missing wrapper and leave it alone in check mode', async () => {
    copyConfiguredProject(temporaryDirectory);
    const sync = await runCli(['project', 'sync-config'], { cwd: temporaryDirectory });
    expect(sync.exitCode, sync.stderr).toBe(0);
    const generated = readTestFile(temporaryDirectory, generatedPath);
    unlinkSync(`${temporaryDirectory}/${wrapperPath}`);
    expect(fileExists(temporaryDirectory, wrapperPath)).toBe(false);

    const result = await runCli(['project', 'sync-config', '--check'], { cwd: temporaryDirectory });

    expect(result.exitCode).not.toBe(0);
    expect(fileExists(temporaryDirectory, wrapperPath)).toBe(false);
    expect(readTestFile(temporaryDirectory, generatedPath)).toBe(generated);
  });
});
