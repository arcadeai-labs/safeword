import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { expect, it } from 'vitest';

import { createTemporaryDirectory, runCliWithoutInstall, testCliPath } from '../helpers.js';
import { installFakeCodexRuntime } from '../helpers/fake-codex-runtime.js';

it.each([
  { selection: [] },
  { selection: ['--agents=codex'] },
  { selection: ['--agents=opencode'] },
  { selection: ['--agents=none'] },
])('omits project startup hooks for $selection', ({ selection }) => {
  const cwd = createTemporaryDirectory();
  const preview = spawnSync(
    process.execPath,
    [testCliPath, 'plan', 'install', ...selection, '--json'],
    { cwd, encoding: 'utf8' },
  );
  expect(preview.status, preview.stderr).toBe(2);
  const report = JSON.parse(preview.stdout);
  expect(report).toMatchObject({ ok: true, state: 'action_required', errors: [] });
  const files = report.data.plan.effects.files as { target: string }[];
  expect(files.some(effect => effect.target === '.codex/config.toml')).toBe(false);
  expect(existsSync(path.join(cwd, '.codex/config.toml'))).toBe(false);
});

it('preserves an existing Codex configuration when only project setup is selected', async () => {
  const cwd = createTemporaryDirectory();
  mkdirSync(path.join(cwd, '.codex'));
  const config = path.join(cwd, '.codex/config.toml');
  const original = 'model = "user-choice"\n';
  writeFileSync(config, original);
  const result = await runCliWithoutInstall(
    ['install', '--agents=none', '--offline', '--no-input', '--json'],
    { cwd },
  );
  expect(result.exitCode).toBe(0);
  expect(readFileSync(config, 'utf8')).toBe(original);
  expect(JSON.parse(result.stdout).findings).not.toContainEqual(
    expect.objectContaining({ code: 'SETUP_CODEX_PLUGIN_HANDOFF' }),
  );
});

it.each([
  { prefix: '', startup: 'legacy-codex-startup.toml' },
  { prefix: 'model = "user-choice"\n', startup: 'legacy-codex-startup.toml' },
  { prefix: 'model = "user-choice"\n', startup: 'legacy-codex-startup-0.77.toml' },
])(
  'previews and removes only the old Codex hooks in $startup alongside $prefix',
  async ({ prefix, startup }) => {
    const cwd = createTemporaryDirectory();
    mkdirSync(path.join(cwd, '.codex'));
    const config = path.join(cwd, '.codex/config.toml');
    const original =
      prefix + readFileSync(new URL(`../fixtures/${startup}`, import.meta.url), 'utf8');
    writeFileSync(config, original);
    const runtime = installFakeCodexRuntime(createTemporaryDirectory(), {
      pluginEnabled: true,
      pluginInitiallyInstalled: true,
    });
    const env = {
      CODEX_HOME: runtime.codexHome,
      SAFEWORD_CODEX_LOG: runtime.logPath,
      PATH: runtime.bin + path.delimiter + (process.env.PATH ?? ''),
    };
    const args = ['install', '--agents=codex', '--no-input', '--json'];
    const preview = await runCliWithoutInstall(['plan', ...args], { cwd, env });
    const effect = { kind: prefix ? 'update' : 'delete', target: '.codex/config.toml' };
    expect(JSON.parse(preview.stdout).data.plan.effects.files).toContainEqual(effect);
    expect(readFileSync(config, 'utf8')).toBe(original);
    const result = await runCliWithoutInstall(args, { cwd, env });
    expect([0, 2], result.stderr).toContain(result.exitCode);
    const installed = JSON.parse(result.stdout);
    expect(installed.effects.files).toContainEqual(effect);
    if (prefix) expect(readFileSync(config, 'utf8')).toBe(prefix);
    else expect(existsSync(config)).toBe(false);
    for (const entry of [
      '.project/tickets',
      '.project/learnings',
      '.safeword/enrolled',
      '.safeword/config.json',
    ]) {
      expect(existsSync(path.join(cwd, entry)), entry).toBe(true);
    }
  },
);
