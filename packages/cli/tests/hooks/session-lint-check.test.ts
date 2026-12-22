import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

describe('SessionStart lint configuration warnings', () => {
  const projectDirectories: string[] = [];

  afterEach(() => {
    for (const directory of projectDirectories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  const runHook = (files: Record<string, string>): string => {
    const projectDirectory = mkdtempSync(path.join(tmpdir(), 'session-lint-check-'));
    projectDirectories.push(projectDirectory);
    mkdirSync(path.join(projectDirectory, '.safeword'));

    for (const [name, content] of Object.entries(files)) {
      const destination = path.join(projectDirectory, name);
      mkdirSync(path.dirname(destination), { recursive: true });
      writeFileSync(destination, content);
    }

    const script = path.resolve(import.meta.dirname, '../../templates/hooks/session-lint-check.ts');

    return execFileSync('bun', [script], {
      cwd: projectDirectory,
      env: { ...process.env, CLAUDE_PROJECT_DIR: projectDirectory },
      encoding: 'utf8',
    });
  };

  it('stays silent in a Go-only worktree without a root package.json', () => {
    const output = runHook({
      'go.mod': 'module example.com/service\n',
      'main.go': 'package main\n',
    });

    expect(output).toBe('');
  });

  it('retains ESLint and Prettier setup warnings for a JavaScript project', () => {
    const output = runHook({
      'package.json': '{}\n',
      'index.js': 'console.log("hello");\n',
    });

    expect(output).toContain('ESLint config not found');
    expect(output).toContain('Prettier config not found');
    expect(output).toContain('ESLint not in package.json');
    expect(output).toContain('Prettier not in package.json');
  });

  it('does not emit missing-config warnings when JavaScript tooling is configured', () => {
    const output = runHook({
      'package.json': '{"devDependencies":{"eslint":"^10.0.0","prettier":"^3.0.0"}}\n',
      'eslint.config.js': 'export default [];\n',
      '.prettierrc': '{}\n',
    });

    expect(output).toBe('');
  });

  it('reports missing Biome dependencies without suggesting ESLint or Prettier', () => {
    const output = runHook({
      'package.json': '{"devDependencies":{"@biomejs/biome":"2.0.0"}}\n',
      'biome.json': '{}\n',
    });

    expect(output).toContain('Biome config found, but no project-local executable');
    expect(output).not.toMatch(/ESLint|Prettier/);
  });

  it.each<Record<string, string>>([
    { 'package.json': '{"workspaces":["apps/*"],"scripts":{"lint":"bun --filter * lint"}}' },
    { 'package.json': '{"workspaces":{"packages":["apps/*"]}}' },
    { 'package.json': '{}', 'pnpm-workspace.yaml': 'packages:\n  - apps/*\n' },
  ])('does not demand root tooling when workspace apps own it', workspace => {
    const output = runHook({
      ...workspace,
      'apps/web/package.json': '{"devDependencies":{"eslint":"^10.0.0","prettier":"^3.0.0"}}',
      'apps/web/eslint.config.js': 'export default [];',
      'apps/web/.prettierrc': '{}',
    });

    expect(output).toBe('');
  });

  it('preserves diagnostics for tooling explicitly used at the workspace root', () => {
    const output = runHook({
      'package.json':
        '{"workspaces":["apps/*"],"scripts":{"lint":"eslint ."},"devDependencies":{"prettier":"^3.0.0"}}',
    });

    expect(output).toContain('ESLint config not found');
    expect(output).toContain('ESLint not in package.json');
    expect(output).toContain('Prettier config not found');
    expect(output).not.toContain('Prettier not in package.json');
  });

  it.each([
    { tool: 'ESLint', script: 'eslint .', alternative: 'biome.json', otherTool: 'Prettier' },
    { tool: 'Prettier', script: 'prettier .', alternative: 'dprint.json', otherTool: 'ESLint' },
  ])(
    'warns when a workspace script uses $tool alongside $alternative',
    ({ tool, script, alternative, otherTool }) => {
      const output = runHook({
        'package.json': JSON.stringify({ workspaces: ['apps/*'], scripts: { check: script } }),
        [alternative]: '{}\n',
      });

      expect(output).toContain(`${tool} config not found`);
      expect(output).toContain(`${tool} not in package.json`);
      expect(output).not.toContain(otherTool);
    },
  );

  it.each([true, false])(
    'recognizes package.json Prettier config alongside dprint with dependency declared: %s',
    declaresPrettier => {
      const output = runHook({
        'package.json': JSON.stringify({
          workspaces: ['apps/*'],
          prettier: { semi: false },
          devDependencies: declaresPrettier ? { prettier: '^3.10.3' } : {},
        }),
        'dprint.json': '{}\n',
      });

      expect(output).not.toContain('Prettier config not found');
      expect(output.includes('Prettier not in package.json')).toBe(!declaresPrettier);
    },
  );
});
