import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CommandInvocation } from '../../src/cli-protocol/handler.js';
import { createResult } from '../../src/cli-protocol/result.js';
import { installLifecycle, uninstallLifecycle } from '../../src/lifecycle/commands.js';
import type * as OpenCodeProfile from '../../src/opencode/profile.js';
import { installOpenCodeProfile } from '../../src/opencode/profile.js';
import { selectedOpenCodeV2Enrollment } from '../../src/opencode/v2-profile.js';
import { createTemporaryDirectory, removeTemporaryDirectory } from '../helpers.js';

const probes = vi.hoisted(() => ({ claude: vi.fn(), codex: vi.fn() }));
const profileState = vi.hoisted(() => ({ codex: false, claude: false, opencode: false }));

vi.mock('../../src/opencode/profile.js', async importOriginal => ({
  ...(await importOriginal<typeof OpenCodeProfile>()),
  observeOpenCodeProfile: () =>
    createResult({
      state: 'healthy',
      data: { installed: profileState.opencode, profile_removable: profileState.opencode },
    }),
}));

vi.mock('../../src/opencode/conformance.js', () => ({ observeOpenCodeVersion: () => {} }));

vi.mock('../../src/claude-plugin/profile.js', () => ({
  observeClaudeProfile: () => {
    probes.claude();
    return { plugin: profileState.claude ? { installed: true } : undefined };
  },
  claudeInstallRequiresMutation: () => false,
  plannedClaudeUserSettingsEffects: () => [],
  uninstallClaudePlugin: () => {
    const changed = profileState.claude;
    profileState.claude = false;
    return createResult({ state: changed ? 'changed' : 'healthy' });
  },
}));

vi.mock('../../src/claude-plugin/status.js', () => ({
  observeClaudeStatus: () => createResult({ state: 'healthy' }),
}));

vi.mock('../../src/codex-plugin/operations.js', () => ({
  automaticallyMigrateLegacyCodex: () => ({ migrated: false }),
  observeCodexPlugin: () => ({ installed: profileState.codex }),
  observeCodexMigrationResult: () => {
    probes.codex();
    return { plugin: { installed: profileState.codex } };
  },
  codexInstallRequiresMutation: () => !profileState.codex,
  observeCodexMigration: () =>
    createResult({ state: profileState.codex ? 'healthy' : 'action_required' }),
  uninstallCodexPlugin: () => {
    const changed = profileState.codex;
    profileState.codex = false;
    return createResult({ state: changed ? 'changed' : 'healthy' });
  },
}));

const temporaryDirectories: string[] = [];

function project(): string {
  const cwd = createTemporaryDirectory();
  temporaryDirectories.push(cwd);
  return cwd;
}

function invocation(cwd: string, agents: string, options = {}): CommandInvocation {
  return {
    cwd,
    noInput: true,
    offline: false,
    operands: [],
    options: { agents, modify: false, ...options },
  };
}

const adapters = {
  installClaude: () => Promise.resolve(createResult({ state: 'healthy' })),
  installCodex: () => {
    const changed = !profileState.codex;
    profileState.codex = true;
    return Promise.resolve(createResult({ state: changed ? 'changed' : 'healthy' }));
  },
};

async function installSelected(cwd: string) {
  const result = await installLifecycle(invocation(cwd, 'grok-build,codex'), adapters);
  expect(result.errors).toEqual([]);
  return result;
}

function projectBytes(cwd: string, relativePath: string): string {
  return readFileSync(nodePath.join(cwd, relativePath), 'utf8');
}

// These cases assert lifecycle file ownership and profile state, never installed
// packages; the real dependency install took ~93 s of this file locally and
// pushed single cases past 60 s on CI (#6357).
beforeEach(() => {
  vi.stubEnv('SAFEWORD_SKIP_INSTALL', '1');
  vi.stubEnv('CODEX_HOME', project());
  vi.stubEnv('GROK_HOME', project());
  vi.stubEnv('OPENCODE_CONFIG_DIR', project());
  vi.stubEnv('CLAUDE_CONFIG_DIR', project());
});

afterEach(() => {
  vi.unstubAllEnvs();
  profileState.codex = false;
  profileState.claude = false;
  profileState.opencode = false;
  for (const directory of temporaryDirectories) removeTemporaryDirectory(directory);
  temporaryDirectories.length = 0;
});

describe('selected authority lifecycle reconciliation', () => {
  it('removes selected legacy Claude files while preserving the selected agents and their runtime', async () => {
    const cwd = project();
    profileState.codex = true;
    await installSelected(cwd);
    const legacyPath = nodePath.join(cwd, '.claude/skills/debug/SKILL.md');
    mkdirSync(nodePath.dirname(legacyPath), { recursive: true });
    writeFileSync(
      legacyPath,
      readFileSync(new URL('../../templates/skills/debug/SKILL.md', import.meta.url)),
    );
    mkdirSync(nodePath.join(cwd, '.codex'), { recursive: true });
    writeFileSync(nodePath.join(cwd, '.codex/config.toml'), 'model = "user-choice"\n');
    const preserved = ['.safeword/enrolled', '.safeword/config.json', '.codex/config.toml'];
    const before = new Map(preserved.map(path => [path, projectBytes(cwd, path)]));

    const preview = await uninstallLifecycle(invocation(cwd, 'claude'));
    const plan = (preview.data as { readonly plan: { readonly id: string } }).plan.id;
    const result = await uninstallLifecycle(invocation(cwd, 'claude', { yes: true, plan }));

    expect(result.errors).toEqual([]);
    expect(existsSync(legacyPath)).toBe(false);
    for (const [path, content] of before) expect(projectBytes(cwd, path)).toBe(content);
    expect(profileState.codex).toBe(true);
  });

  it('honors explicit project removal without uninstalling profile plugins', async () => {
    const cwd = project();
    profileState.claude = true;
    profileState.codex = true;
    const installed = await installLifecycle(invocation(cwd, 'codex'), adapters);
    expect(installed.errors).toEqual([]);
    expect(existsSync(nodePath.join(cwd, '.safeword/enrolled'))).toBe(true);
    mkdirSync(nodePath.join(cwd, '.project'), { recursive: true });
    writeFileSync(nodePath.join(cwd, '.project/authored.md'), 'authored knowledge\n');

    const preview = await uninstallLifecycle(invocation(cwd, 'none'));
    const plan = (preview.data as { readonly plan: { readonly id: string } }).plan.id;
    const result = await uninstallLifecycle(invocation(cwd, 'none', { yes: true, plan }));

    expect(result.errors).toEqual([]);
    expect(existsSync(nodePath.join(cwd, '.safeword/enrolled'))).toBe(false);
    expect(profileState.claude).toBe(true);
    expect(profileState.codex).toBe(true);
    expect(projectBytes(cwd, '.project/authored.md')).toBe('authored knowledge\n');
  });

  it.each([
    ['codex', 'claude'],
    ['claude', 'codex'],
    ['codex', 'opencode'],
    ['grok-build', 'claude'],
  ] as const)(
    'removes %s without unenrolling the remaining %s host',
    async (removed, remaining) => {
      const cwd = project();
      profileState[remaining] = true;
      if (removed !== 'grok-build') profileState[removed] = true;
      const installed = await installLifecycle(invocation(cwd, removed), adapters);
      expect(installed.errors).toEqual([]);
      expect(existsSync(nodePath.join(cwd, '.cursor'))).toBe(false);
      const settings = JSON.parse(projectBytes(cwd, '.safeword/config.json'));
      const configPath = nodePath.join(cwd, '.safeword/config.json');
      writeFileSync(
        configPath,
        JSON.stringify({ ...settings, installAgents: [removed, remaining].join(',') }),
      );
      const profile = project();
      switch (remaining) {
        case 'opencode': {
          vi.stubEnv('OPENCODE_CONFIG_DIR', profile);
          const candidate = project();
          mkdirSync(nodePath.join(candidate, 'runtime'));
          writeFileSync(nodePath.join(candidate, 'index.js'), 'fixture entry');
          writeFileSync(nodePath.join(candidate, 'runtime/cli.js'), 'fixture runtime');
          expect(
            installOpenCodeProfile(profile, {
              nativeV2: {
                projectDirectory: cwd,
                packageDirectory: candidate,
                epoch: 'fixture',
              },
            }).state,
          ).toBe('changed');

          break;
        }
        case 'claude': {
          vi.stubEnv('CLAUDE_CONFIG_DIR', profile);
          const plugins = nodePath.join(profile, 'plugins');
          mkdirSync(plugins);
          writeFileSync(
            nodePath.join(plugins, 'installed_plugins.json'),
            JSON.stringify({
              version: 2,
              plugins: { 'safeword@safeword': [{ scope: 'user' }] },
            }),
          );

          break;
        }
        case 'codex': {
          vi.stubEnv('CODEX_HOME', profile);
          writeFileSync(
            nodePath.join(profile, 'config.toml'),
            '[plugins."safeword@safeword"]\nenabled = true\n',
          );

          break;
        }
        // No default
      }
      vi.clearAllMocks();
      const preserved = ['.safeword/enrolled'];
      const before = new Map(preserved.map(path => [path, projectBytes(cwd, path)]));

      const preview = await uninstallLifecycle(invocation(cwd, removed));
      const plan = (preview.data as { readonly plan: { readonly id: string } }).plan.id;
      const result = await uninstallLifecycle(invocation(cwd, removed, { yes: true, plan }));

      expect(result.errors).toEqual([]);
      expect(probes.claude).not.toHaveBeenCalled();
      expect(probes.codex).not.toHaveBeenCalled();
      if (removed === 'grok-build') {
        expect(
          existsSync(nodePath.join(process.env.GROK_HOME ?? '', 'plugins/safeword/plugin.json')),
        ).toBe(true);
      } else {
        expect(profileState[removed]).toBe(true);
      }
      expect(JSON.parse(projectBytes(cwd, '.safeword/config.json'))).toEqual({
        ...settings,
        installAgents: remaining,
      });
      if (remaining === 'opencode')
        expect(selectedOpenCodeV2Enrollment(profile, cwd)).toBeDefined();
      else expect(profileState[remaining]).toBe(true);
      for (const [path, content] of before) expect(projectBytes(cwd, path)).toBe(content);
      expect(existsSync(nodePath.join(cwd, '.safeword/hooks'))).toBe(false);
      expect(existsSync(nodePath.join(cwd, '.cursor/commands/audit.md'))).toBe(false);
    },
  );

  it('invalidates a preview when Claude starts sharing the Codex project before removal', async () => {
    const cwd = project();
    await installLifecycle(invocation(cwd, 'codex'), adapters);
    const config = nodePath.join(cwd, '.safeword/config.json');
    const settings = JSON.parse(projectBytes(cwd, '.safeword/config.json'));
    const preview = await uninstallLifecycle(invocation(cwd, 'codex'));
    const plan = (preview.data as { readonly plan: { readonly id: string } }).plan.id;
    writeFileSync(config, JSON.stringify({ ...settings, installAgents: 'codex,claude' }));
    const result = await uninstallLifecycle(invocation(cwd, 'codex', { yes: true, plan }));
    expect(result.findings.map(finding => finding.code)).toContain('PLAN_STALE');
    expect(existsSync(nodePath.join(cwd, '.safeword/enrolled'))).toBe(true);
  });

  it('removes shared enrollment when no sibling owns the project', async () => {
    const cwd = project();
    await installLifecycle(invocation(cwd, 'codex'), adapters);
    const marker = nodePath.join(cwd, '.safeword/enrolled');
    expect(existsSync(marker)).toBe(true);
    const preview = await uninstallLifecycle(invocation(cwd, 'codex'));
    const plan = (preview.data as { readonly plan: { readonly id: string } }).plan.id;
    const result = await uninstallLifecycle(invocation(cwd, 'codex', { yes: true, plan }));
    expect(result.errors).toEqual([]);
    expect(existsSync(marker)).toBe(false);
  });

  it('uninstalls the Codex profile without changing Grok Build or project content', async () => {
    const cwd = project();
    profileState.codex = true;
    await installSelected(cwd);
    mkdirSync(nodePath.join(cwd, '.codex'), { recursive: true });
    writeFileSync(nodePath.join(cwd, '.codex/config.toml'), 'model = "user-choice"\n');
    const preserved = ['.safeword/enrolled', '.safeword/config.json', '.codex/config.toml'];
    const grokConfig = nodePath.join(process.env.GROK_HOME ?? '', 'config.toml');
    const beforeGrok = readFileSync(grokConfig);
    mkdirSync(nodePath.join(cwd, '.project'), { recursive: true });
    writeFileSync(nodePath.join(cwd, '.project/authored.md'), 'authored knowledge\n');
    writeFileSync(nodePath.join(cwd, 'unrelated.txt'), 'unrelated content\n');
    const before = new Map(preserved.map(path => [path, projectBytes(cwd, path)]));

    const preview = await uninstallLifecycle(invocation(cwd, 'codex', { profile: true }));
    const plan = (preview.data as { readonly plan: { readonly id: string } }).plan.id;
    const result = await uninstallLifecycle(
      invocation(cwd, 'codex', { profile: true, yes: true, plan }),
    );

    expect(result.errors).toEqual([]);
    expect(profileState.codex).toBe(false);
    expect(readFileSync(grokConfig)).toEqual(beforeGrok);
    for (const [path, content] of before) expect(projectBytes(cwd, path)).toBe(content);
    expect(projectBytes(cwd, '.project/authored.md')).toBe('authored knowledge\n');
    expect(projectBytes(cwd, 'unrelated.txt')).toBe('unrelated content\n');
  });

  it('reconciles Codex and Grok Build without restoring native project runtime', async () => {
    const cwd = project();
    profileState.codex = true;
    await installSelected(cwd);
    const retired = nodePath.join(cwd, '.safeword/hooks/codex/post-tool-quality.ts');
    expect(existsSync(retired)).toBe(false);
    mkdirSync(nodePath.join(cwd, '.project'), { recursive: true });
    writeFileSync(nodePath.join(cwd, '.project/authored.md'), 'authored knowledge\n');
    writeFileSync(nodePath.join(cwd, 'unrelated.txt'), 'unrelated content\n');
    const grok = process.env.GROK_HOME ?? '';
    const manifest = 'plugins/safeword/plugin.json',
      skill = 'plugins/safeword/skills/audit/SKILL.md';
    const before = [projectBytes(grok, manifest), projectBytes(grok, skill)];
    const result = await installSelected(cwd);

    expect(result.errors).toEqual([]);
    expect(profileState.codex).toBe(true);
    expect(existsSync(retired)).toBe(false);
    expect([projectBytes(grok, manifest), projectBytes(grok, skill)]).toEqual(before);
    expect(projectBytes(cwd, '.project/authored.md')).toBe('authored knowledge\n');
    expect(existsSync(nodePath.join(cwd, '.safeword/SAFEWORD.md'))).toBe(false);
    expect(projectBytes(cwd, 'unrelated.txt')).toBe('unrelated content\n');
  });
});
