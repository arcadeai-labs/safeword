/**
 * Plugin hosts carry their own Safeword version, so a project they serve does not
 * also track one in `.safeword/version` (ticket PZ3KSC). Its `package.json` entry
 * answers for the project instead. Hosts that run hooks copied into the project,
 * and the cloud test workflow, still read the file and keep it.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { writeClaudePluginMode } from '../../src/claude-plugin/migration-state.js';
import { setupManagedRemoteWorkflow } from '../../src/commands/test-execution.js';
import { checkHealth } from '../../src/health.js';
import { convergeSetup } from '../../src/lifecycle/project-install.js';
import { projectLifecycleSchema } from '../../src/lifecycle/schema.js';
import { captureGateEscalation, readReports } from '../../templates/hooks/lib/self-report.js';
import { createTemporaryDirectory, removeTemporaryDirectory } from '../helpers.js';
import { useIsolatedClaudePluginState } from '../helpers/claude-plugin-state.js';

useIsolatedClaudePluginState();

const VERSION_FILE = '.safeword/version';
const roots: string[] = [];

beforeEach(() => {
  vi.stubEnv('SAFEWORD_SKIP_INSTALL', '1');
});

afterEach(() => {
  vi.unstubAllEnvs();
  for (const root of roots) removeTemporaryDirectory(root);
  roots.length = 0;
});

function project(files: Record<string, string> = {}): string {
  const cwd = createTemporaryDirectory();
  roots.push(cwd);
  const contents = { 'package.json': '{"name":"p"}\n', ...files };
  for (const [path, content] of Object.entries(contents)) {
    mkdirSync(nodePath.dirname(nodePath.join(cwd, path)), { recursive: true });
    writeFileSync(nodePath.join(cwd, path), content);
  }
  return cwd;
}

function withSafeword(spec: string): string {
  return `${JSON.stringify({ name: 'p', devDependencies: { safeword: spec } })}\n`;
}

function install(cwd: string, agents: readonly string[]) {
  return convergeSetup(cwd, { noModify: true, schema: projectLifecycleSchema(cwd, agents) });
}

describe('the project version file', () => {
  it.each([[['claude']], [['codex']], [['claude', 'codex', 'opencode']], [[]]])(
    'is not written for a new project served by %j',
    async agents => {
      const cwd = project();

      const result = await install(cwd, agents);

      expect(result.errors).toEqual([]);
      expect(existsSync(nodePath.join(cwd, VERSION_FILE))).toBe(false);
      expect(existsSync(nodePath.join(cwd, '.safeword/enrolled'))).toBe(true);
    },
  );

  it('is removed, and the removal reported, when a plugin project updates', async () => {
    const cwd = project();
    writeClaudePluginMode(cwd, {
      schema_version: 2,
      state: 'clean',
      plugin_version: '0.0.0-characterization',
      hook_manifest_sha256: 'a'.repeat(64),
      catalogue_sha256: 'b'.repeat(64),
      unresolved_paths: [],
    });

    await install(cwd, ['claude']);
    writeFileSync(nodePath.join(cwd, VERSION_FILE), '0.1.0');

    const result = await install(cwd, ['claude']);

    expect(result.errors).toEqual([]);
    expect(existsSync(nodePath.join(cwd, VERSION_FILE))).toBe(false);
    // Nothing else needed changing, so the removal alone must be reported.
    expect(result.changed).toBe(true);
    expect(result.effects.destructive).toEqual([{ kind: 'remove', target: VERSION_FILE }]);
  });

  it.each([
    ['a project that runs copied Claude hooks', '.claude/settings.json', '{ retained legacy', []],
    [
      'a project with the cloud test workflow',
      '.github/workflows/safeword-remote-tests.yml',
      '',
      [],
    ],
    ['a Cursor project', '.cursor/rules/mine.mdc', '', ['cursor']],
  ])('is kept for %s', (_project, path, content, agents) => {
    const schema = projectLifecycleSchema(project({ [path]: content }), agents);

    expect(schema.ownedFiles[VERSION_FILE]).toBeDefined();
    expect(schema.deprecatedFiles).not.toContain(VERSION_FILE);
  });
});

describe('a plugin project without a version file', () => {
  it('reports the version its package.json entry names', async () => {
    const cwd = project({ '.safeword/enrolled': '', 'package.json': withSafeword('^1.2.3') });

    const health = await checkHealth(cwd, { schema: projectLifecycleSchema(cwd, ['claude']) });

    expect(health.projectVersion).toBe('1.2.3');
    expect(health.issues.join('\n')).not.toContain(VERSION_FILE);
  });

  it.each(['workspace:^', 'file:../safeword', 'latest'])(
    'reports no version for the unversioned entry %s',
    async spec => {
      const cwd = project({ '.safeword/enrolled': '', 'package.json': withSafeword(spec) });

      const health = await checkHealth(cwd, { schema: projectLifecycleSchema(cwd, ['claude']) });

      expect(health.projectVersion).toBeUndefined();
    },
  );

  it('names the running plugin version in its self-reports', () => {
    const cwd = project();
    const plugin = project({ 'package.json': '{"name":"safeword","version":"7.7.7"}' });
    vi.stubEnv('SAFEWORD_PLUGIN_CLI', nodePath.join(plugin, 'runtime', 'cli.js'));

    captureGateEscalation(cwd, 'session', 'location');

    expect(readReports(cwd).map(report => report.safewordVersion)).toEqual(['7.7.7']);
  });

  it.each([
    ['', () => {}],
    [' after it adds the cloud test workflow', setupManagedRemoteWorkflow],
  ])('still refuses an install from an older Safeword%s', async (_when, prepare) => {
    const manifest = withSafeword('^999.0.0');
    const cwd = project({ '.safeword/enrolled': '', 'package.json': manifest });
    prepare(cwd);

    const result = await install(cwd, ['claude']);

    expect(result.errors).toContainEqual(
      expect.objectContaining({ code: 'CLI_DOWNGRADE_REFUSED' }),
    );
    expect(readFileSync(nodePath.join(cwd, 'package.json'), 'utf8')).toBe(manifest);
  });
});
