import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, expect, it, vi } from 'vitest';

import releases from '../../src/lifecycle/host-releases.json' with { type: 'json' };
import { PRODUCTION_INTEGRATIONS } from '../../src/lifecycle/integrations.js';
import { projectSelects } from '../../src/lifecycle/project-selection.js';
import { openCodeV2PayloadDigest } from '../../src/opencode/v2-enrollment.js';
import { stageOpenCodeV2Profile } from '../../src/opencode/v2-profile.js';
import { OPENCODE_V2_PLUGIN_LAYOUT as layout, SAFEWORD_SCHEMA } from '../../src/schema.js';
import { candidatePlugin } from '../helpers/claude-candidate.js';
import { installFakeCodexRuntime } from '../helpers/fake-codex-runtime.js';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function twoProjects(agents: string) {
  const prefix = nodePath.join(tmpdir(), 'profile-only-');
  const home = realpathSync(mkdtempSync(prefix));
  roots.push(home);
  const host = installFakeCodexRuntime(home, {
    pluginEnabled: true,
    pluginInitiallyInstalled: true,
    pluginVersion: SAFEWORD_SCHEMA.version,
  });
  const executable = nodePath.join(host.bin, 'codex');
  writeFileSync(
    executable,
    readFileSync(executable, 'utf8').replace(
      "  'plugin list --json')",
      `  'plugin remove safeword@safeword --json')
    printf '%s' absent > "$plugin_state"; echo '{}';;
  'plugin list --json')`,
    ),
  );
  const env = {
    PATH: `${host.bin}:/usr/bin:/bin`,
    HOME: home,
    CODEX_HOME: host.codexHome,
    CLAUDE_CONFIG_DIR: nodePath.join(home, 'claude'),
    OPENCODE_CONFIG_DIR: nodePath.join(home, 'open'),
    SAFEWORD_CODEX_LOG: host.logPath,
    GROK_HOME: nodePath.join(home, 'grok'),
  };
  const a = nodePath.join(home, 'A'),
    b = nodePath.join(home, 'B');
  for (const project of [a, b]) {
    mkdirSync(nodePath.join(project, '.safeword'), { recursive: true });
    writeFileSync(nodePath.join(project, '.safeword/enrolled'), '');
    writeFileSync(
      nodePath.join(project, '.safeword/config.json'),
      JSON.stringify({ installAgents: agents, autoUpgrade: false }),
    );
  }
  const run = (project: string, ...args: string[]) => {
    const r = spawnSync(
      process.execPath,
      [
        nodePath.resolve(import.meta.dirname, '../../dist/cli.js'),
        ...args,
        '--offline',
        '--json',
        '--no-input',
      ],
      { cwd: project, env, encoding: 'utf8', timeout: 20_000 },
    );
    if (!r.stdout) throw new Error(r.stderr);
    return JSON.parse(r.stdout);
  };
  const installed = () =>
    readFileSync(nodePath.join(host.codexHome, 'plugin-state'), 'utf8') === 'enabled';
  const selected = (p: string) =>
    JSON.parse(readFileSync(nodePath.join(p, '.safeword/config.json'), 'utf8'));
  return { a, b, home, run, installed, selected, bin: host.bin, env };
}

it('detaches either checkout, including the last one, without removing the shared Codex plugin', () => {
  const { a, b, run, installed } = twoProjects('codex');
  const unrelated = nodePath.join(a, '.cursor/hooks.json');
  mkdirSync(nodePath.dirname(unrelated));
  writeFileSync(unrelated, '{}');
  for (const project of [a, b]) {
    const args = ['uninstall', '--agents=codex'];
    const preview = run(project, ...args);
    expect(preview.data.plan.effects.destructive).not.toContainEqual(
      expect.objectContaining({ operation: 'profile' }),
    );
    expect(run(project, ...args, '--yes', '--plan', preview.data.plan.id).state).toBe('changed');
    expect(installed()).toBe(true);
    expect(existsSync(nodePath.join(project, '.safeword/enrolled'))).toBe(false);
    expect(readFileSync(unrelated, 'utf8')).toBe('{}');
  }
});
it('requires a separate profile-wide confirmation and leaves both projects untouched', () => {
  const { a, b, run, installed, selected } = twoProjects('codex');
  const args = ['uninstall', '--profile', '--agents=codex'];
  const preview = run(a, ...args);
  expect(preview.findings).toContainEqual(
    expect.objectContaining({ message: expect.stringMatching(/all projects/i) }),
  );
  const local = run(a, 'uninstall', '--agents=codex');
  expect(run(a, ...args, '--yes', '--plan', local.data.plan.id).findings[0].code).toBe(
    'PLAN_STALE',
  );
  expect(installed()).toBe(true);
  expect(run(a, ...args, '--yes', '--plan', preview.data.plan.id).state).toBe('changed');
  expect(installed()).toBe(false);
  expect(run(b, 'codex', 'status').data.plugin.installed).toBe(false);
  for (const cwd of [a, b]) expect(selected(cwd).installAgents).toBe('codex');
});
it('keeps other selected agents and settings in the same checkout', () => {
  const { a, b, run, installed, selected } = twoProjects('codex,antigravity');
  const args = ['uninstall', '--agents=codex'];
  const preview = run(a, ...args);
  expect(run(a, ...args, '--yes', '--plan', preview.data.plan.id).state).toBe('changed');
  expect(installed()).toBe(true);
  expect(projectSelects(a, 'codex')).toBe(false);
  expect(projectSelects(b, 'codex')).toBe(true);
  expect(projectSelects(a, 'antigravity')).toBe(true);
  expect(selected(a)).toMatchObject({ installAgents: 'antigravity', autoUpgrade: false });
  expect(selected(b).installAgents).toBe('codex,antigravity');
});

it.each(['antigravity', 'grok-build', 'opencode'] as const)(
  'keeps %s available until explicit removal from the profile',
  agent => {
    const { a, b, home, run } = twoProjects(agent);
    const grokConfig = nodePath.join(home, 'grok/config.toml');
    const original = '# retained\n[plugins]\nenabled = ["another"] # user setting\n';
    mkdirSync(nodePath.dirname(grokConfig));
    writeFileSync(grokConfig, original);
    const open = nodePath.join(home, 'open');
    const source = nodePath.join(home, 'package');
    const targets = {
      antigravity: ['.gemini/config/plugins/safeword/plugin.json'],
      'grok-build': [
        'grok/plugins/safeword/plugin.json',
        'grok/plugins/safeword-grok/.cursor-plugin/plugin.json',
      ],
      opencode: ['open/safeword/opencode-v2-plugin/index.js'],
    };
    if (agent === 'opencode') {
      mkdirSync(open);
      mkdirSync(nodePath.join(source, 'runtime'), { recursive: true });
      writeFileSync(nodePath.join(source, layout.entry), 'entry');
      writeFileSync(nodePath.join(source, layout.runtime), 'runtime');
      writeFileSync(nodePath.join(home, layout.releaseDigest), openCodeV2PayloadDigest(source));
    }
    for (const project of [a, b]) {
      const result =
        agent === 'opencode'
          ? stageOpenCodeV2Profile(open, nodePath.join(open, layout.lock), {
              projectDirectory: project,
              packageDirectory: source,
            })
          : run(project, 'install', `--agents=${agent}`);
      expect(result.state).toBe('changed');
    }
    const files = targets[agent];
    const check = (present: boolean) => {
      for (const file of files) expect(existsSync(nodePath.join(home, file))).toBe(present);
    };
    const remove = (project: string, ...flags: string[]) => {
      const args = ['uninstall', `--agents=${agent}`, ...flags];
      const preview = run(project, 'plan', ...args);
      expect(run(project, ...args, '--yes', '--plan', preview.data.plan.id).state).toBe('changed');
    };
    check(true);
    for (const project of [a, b]) {
      remove(project);
      check(true);
    }
    remove(a, '--profile');
    check(false);
    expect(readFileSync(grokConfig, 'utf8')).toBe(original);
  },
  30_000,
);

it('refuses broad profile removal without an explicit list of agents', () => {
  const { a, run, installed } = twoProjects('codex');
  const invalid = [[], ['--agents=none'], ['--agents=codex', '--full']];
  for (const args of invalid) {
    expect(run(a, 'uninstall', '--profile', ...args).state).toBe('failed');
  }
  expect(installed()).toBe(true);
});

it('installs and previews Antigravity profile-only without touching the current directory', () => {
  const { home, run } = twoProjects('claude,codex');
  const empty = nodePath.join(home, 'scratch');
  mkdirSync(empty);

  const preview = run(empty, 'plan', '--profile', '--agents=antigravity');
  expect(preview.state).toBe('action_required');
  expect(preview.findings[0]?.message).toContain('without reconciling this project');
  expect(preview.next_actions[0]?.command).toBe('safeword install --agents=antigravity --profile');
  expect(preview.data.surfaces).toEqual([
    { name: 'antigravity', selected: true, state: 'planned' },
  ]);

  const installed = run(empty, 'install', '--profile', '--agents=antigravity');
  expect(installed.state).toBe('changed');
  expect(installed.data.surfaces).toEqual([
    { name: 'antigravity', selected: true, state: 'changed' },
  ]);
  expect(existsSync(nodePath.join(home, '.gemini/config/plugins/safeword/plugin.json'))).toBe(true);
  expect(existsSync(nodePath.join(empty, '.safeword'))).toBe(false);

  const typo = run(empty, 'install', '--profile', '--agents=antigravty');
  expect(typo.state).toBe('failed');
  expect(typo.errors[0]).toMatchObject({
    code: 'AGENT_SELECTION_INVALID',
    message: expect.stringContaining('antigravity'),
  });

  for (const command of ['plan', 'install'] as const) {
    const opencode = run(empty, command, '--profile', '--agents=opencode');
    expect(opencode.state).toBe('failed');
    expect(opencode.errors[0]?.message).toContain('requires project enrollment');
  }
  expect(existsSync(nodePath.join(empty, '.safeword'))).toBe(false);

  const invalid = [
    [],
    ['--agents=none'],
    ['--agents=antigravity', '--no-modify'],
    ['--agents=antigravity', '--repair-version-marker'],
  ];
  for (const args of invalid) {
    expect(run(empty, 'install', '--profile', ...args).state).toBe('failed');
  }
});

function stageClaude(bin: string, version: string) {
  const plugin = {
    id: 'safeword@safeword',
    scope: 'user',
    enabled: true,
    version,
    installPath: candidatePlugin,
  };
  writeFileSync(
    nodePath.join(bin, 'claude'),
    `#!/bin/sh
set -eu
case "$*" in
  '--version') echo '${releases.claude.version}' ;;
  'plugin marketplace list --json') echo '[]' ;;
  'plugin list --json')
    if test -f "$HOME/removed"; then echo '[]'; else echo '${JSON.stringify([plugin])}'; fi ;;
  'plugin uninstall safeword@safeword --scope user --keep-data') touch "$HOME/removed" ;;
  *) exit 97 ;;
esac
`,
    { mode: 0o755 },
  );
}

it('plans user-scoped Claude installation and only calls its native uninstaller for an explicit profile removal', () => {
  const { a, b, bin, home, run, selected } = twoProjects('claude');
  const removed = nodePath.join(home, 'removed');
  stageClaude(bin, SAFEWORD_SCHEMA.version);
  const plan = run(a, 'plan', 'install', '--agents=claude').data.plan;
  expect(plan.effects.configuration).toContainEqual({
    kind: 'install',
    target: 'safeword@safeword',
    operation: 'user',
  });
  const scopes = [[], ['--profile']];
  for (const flags of scopes) {
    const args = ['uninstall', '--agents=claude', ...flags];
    const preview = run(a, ...args);
    expect(run(a, ...args, '--yes', '--plan', preview.data.plan.id).state).toBe('changed');
    expect(existsSync(removed)).toBe(flags.length > 0);
    expect(selected(b).installAgents).toBe('claude');
  }
});

it('installs Grok packaged skills that stamp the Grok runtime on helper commands', () => {
  const { a, home, run } = twoProjects('grok-build');
  expect(run(a, 'install', '--agents=grok-build').state).toBe('changed');
  const skill = readFileSync(
    nodePath.join(home, 'grok/plugins/safeword/skills/quality-review/SKILL.md'),
    'utf8',
  );
  expect(skill).toContain('SAFEWORD_AGENT_RUNTIME=grok bun "$SAFEWORD_PLUGIN_RUNTIME"');
  expect(skill).not.toContain('SAFEWORD_AGENT_RUNTIME=antigravity');
});

it('replaces the plugin Grok Build users installed under its Cursor name', () => {
  const { a, home, run } = twoProjects('grok-build');
  const profile = nodePath.join(home, 'grok');
  const legacy = nodePath.join(profile, 'plugins/safeword-cursor');
  const receipt = nodePath.join(profile, 'safeword/safeword-cursor.sha256');
  mkdirSync(legacy, { recursive: true });
  mkdirSync(nodePath.dirname(receipt), { recursive: true });
  writeFileSync(nodePath.join(legacy, 'package.json'), '{}');
  writeFileSync(receipt, openCodeV2PayloadDigest(legacy));
  const config = nodePath.join(profile, 'config.toml');
  writeFileSync(config, '[plugins]\nenabled = ["mine", "safeword", "safeword-cursor"]\n');

  expect(run(a, 'install', '--agents=grok-build').state).toBe('changed');

  expect(existsSync(legacy)).toBe(false);
  expect(existsSync(receipt)).toBe(false);
  const settings = readFileSync(config, 'utf8');
  expect(settings).toContain('"mine"');
  expect(settings).toContain('"safeword-grok"');
  expect(settings).not.toContain('safeword-cursor');
});

it('checks Grok Build planning against the installed plugin without a project skill copy', () => {
  const { a, home, run } = twoProjects('grok-build');
  expect(run(a, 'install', '--agents=grok-build').state).toBe('changed');
  const ticket = nodePath.join(a, '.project/tickets/PLN123-planning');
  mkdirSync(ticket, { recursive: true });
  writeFileSync(nodePath.join(ticket, 'ticket.md'), '---\nid: PLN123\n---\n');
  expect(existsSync(nodePath.join(a, '.safeword/skills'))).toBe(false);
  const plugin = nodePath.join(home, 'grok/plugins/safeword-grok');
  const runtime = nodePath.join(plugin, 'runtime/cli.js');
  const check = () =>
    spawnSync(
      'bun',
      [runtime, 'ticket', 'planning-contract-check', 'PLN123', 'plan-implementation', '--json'],
      {
        cwd: a,
        encoding: 'utf8',
        env: { PATH: process.env.PATH, HOME: home, SAFEWORD_AGENT_RUNTIME: 'grok' },
      },
    );
  const result = check();
  expect(result.status, result.stderr || result.stdout).toBe(0);
  expect(JSON.parse(result.stdout).data.status).toBe('current');
  writeFileSync(nodePath.join(plugin, 'templates/skills/bdd/PLAN_IMPLEMENTATION.md'), 'changed');
  const changed = check();
  expect(changed.status).toBe(2);
  expect(JSON.parse(changed.stdout).findings).toContainEqual(
    expect.objectContaining({ code: 'canonical_contract_copy_mismatch' }),
  );
});

it.each(['claude', 'codex', 'antigravity'] as const)(
  'preserves a changed %s plugin between plan validation and its removal turn',
  async agent => {
    const { a, b, env, bin, run } = twoProjects(agent);
    const adapter = PRODUCTION_INTEGRATIONS.find(item => item.id === agent);
    if (!adapter?.profile.available) throw new Error('Missing profile adapter');
    const context = { cwd: a, agents: [agent], scope: 'user', operation: 'uninstall' } as const;
    const updated = '9.8.7';
    if (agent === 'claude') stageClaude(bin, SAFEWORD_SCHEMA.version);
    try {
      for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
      const observation = await adapter.profile.observePrecondition(context);
      if (agent === 'claude') stageClaude(bin, updated);
      else if (agent === 'codex')
        writeFileSync(nodePath.join(env.CODEX_HOME, 'plugin-version'), updated);
      else expect(run(b, 'install', '--agents=antigravity').state).toBe('changed');

      const replacement = await adapter.profile.observePrecondition(context);
      expect(replacement).not.toEqual(observation);
      const result = await adapter.uninstall({ ...context, observation });
      expect(await adapter.profile.observePrecondition(context)).toEqual(replacement);
      expect(result).toMatchObject({
        state: 'action_required',
        changed: false,
        findings: [{ code: 'PLAN_STALE' }],
      });
    } finally {
      vi.unstubAllEnvs();
    }
  },
);
