import { createHash } from 'node:crypto';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { parse } from 'smol-toml';

import { createResult } from '../cli-protocol/result.js';
import { writeDurableFile } from '../codex-plugin/durable-write.js';
import { writePortableCoreCatalogue } from '../host-contract/portable-core.js';
import type { LifecycleContext } from '../lifecycle/integrations.js';
import { profileAsset } from '../lifecycle/profile-assets.js';
import {
  CURSOR_CLI_PROFILE_LAYOUT,
  CURSOR_PLUGIN_LAYOUT,
  PORTABLE_PLUGIN_LAYOUT,
} from '../schema.js';
import { getTemplatesDirectory } from '../utils/fs.js';
import { acquireProfileLock, releaseProfileLock } from '../utils/profile-lock.js';
import { VERSION } from '../version.js';
import { GROK_RUNTIME_COMMAND, grokCliHookManifest } from './bindings.js';

function paths(context: LifecycleContext) {
  const env = context.environment ?? process.env;
  const home = env.HOME ?? env.USERPROFILE;
  const profile = env.GROK_HOME ?? (home && nodePath.join(home, '.grok'));
  if (!profile || !nodePath.isAbsolute(profile))
    throw new Error('Grok Build requires an absolute user profile directory.');
  const packages = (['safeword', 'safeword-grok'] as const).map(name => ({
    name,
    ...profileAsset(profile, nodePath.join('plugins', name)),
  }));
  return {
    packages,
    legacy: profileAsset(profile, nodePath.join('plugins', 'safeword-cursor')),
    config: nodePath.join(profile, 'config.toml'),
    lock: nodePath.join(profile, CURSOR_CLI_PROFILE_LAYOUT.profileLock),
  };
}

function stageGrokPackages(stageRoot: string): Record<'safeword' | 'safeword-grok', string> {
  const templates = getTemplatesDirectory();
  const runtimeRoot = nodePath.resolve(templates, '..', 'dist', 'grok-runtime');
  const cliRuntime = nodePath.join(runtimeRoot, nodePath.basename(CURSOR_PLUGIN_LAYOUT.runtime));
  const dispatcherRuntime = nodePath.join(
    runtimeRoot,
    nodePath.basename(CURSOR_PLUGIN_LAYOUT.dispatcher),
  );
  const core = nodePath.join(stageRoot, 'grok-core');
  writePortableCoreCatalogue(
    templates,
    core,
    VERSION,
    {},
    { runtimeCommand: GROK_RUNTIME_COMMAND },
  );
  const coreRuntime = nodePath.join(core, PORTABLE_PLUGIN_LAYOUT.runtime);
  mkdirSync(nodePath.dirname(coreRuntime), { recursive: true });
  copyFileSync(cliRuntime, coreRuntime);

  const extension = nodePath.join(stageRoot, 'grok-extension');
  for (const relative of ['.cursor-plugin', 'hooks', 'runtime'])
    mkdirSync(nodePath.join(extension, relative), { recursive: true });
  const writeJson = (relative: string, value: unknown): void => {
    writeFileSync(nodePath.join(extension, relative), `${JSON.stringify(value, undefined, 2)}\n`);
  };
  writeJson(CURSOR_PLUGIN_LAYOUT.manifest, {
    name: 'safeword-grok',
    version: VERSION,
    hooks: `./${CURSOR_PLUGIN_LAYOUT.hooks}`,
  });
  writeFileSync(nodePath.join(extension, CURSOR_PLUGIN_LAYOUT.hooks), grokCliHookManifest());
  writeJson('package.json', {
    name: 'safeword-grok-plugin',
    version: VERSION,
    type: 'module',
  });
  cpSync(templates, nodePath.join(extension, CURSOR_PLUGIN_LAYOUT.templates), { recursive: true });
  copyFileSync(cliRuntime, nodePath.join(extension, CURSOR_PLUGIN_LAYOUT.runtime));
  copyFileSync(dispatcherRuntime, nodePath.join(extension, CURSOR_PLUGIN_LAYOUT.dispatcher));
  return { safeword: core, 'safeword-grok': extension };
}

function enabledNames(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string');
}

// Patch only the [plugins] table. Reparse below before writing any settings.
function updateList(before: string, value: string, hasTable: boolean, hasList: boolean) {
  if (!hasTable) return `${before}\n[plugins]\nenabled = ${value}\n`;
  const lines = before.split('\n');
  const table = lines.findIndex(line => line.split('#', 1)[0]?.trim() === '[plugins]');
  if (table === -1) return before;
  if (hasList) {
    for (let index = table + 1; index < lines.length; index++) {
      const line = lines[index] ?? '';
      if (line.trimStart().startsWith('[')) break;
      if (!/^enabled\s*=/u.test(line.trimStart())) continue;
      lines[index] = line.replace(
        /^(\s*enabled\s*=\s*)\[[^\]#]*\]/u,
        (_, prefix: string) => prefix + value,
      );
      break;
    }
  } else {
    lines.splice(table + 1, 0, `enabled = ${value}`);
  }
  return lines.join('\n');
}

function editSettings(before: string, names: string[], remove: boolean) {
  const settings = parse(before);
  const plugins = settings.plugins ?? parse('');
  if (typeof plugins !== 'object' || Array.isArray(plugins) || plugins instanceof Date)
    throw new Error('Check the Grok Build plugins table.');
  const enabled = plugins.enabled ?? [];
  if (!enabledNames(enabled)) throw new Error('Check the Grok Build enabled plugins list.');
  const current = enabled.filter(name => name !== 'safeword-cursor');
  const list = remove
    ? current.filter(name => !names.includes(name))
    : [...new Set([...current, ...names])];
  if (isDeepStrictEqual(enabled, list)) return before;
  const after = updateList(
    before,
    JSON.stringify(list),
    settings.plugins !== undefined,
    plugins.enabled !== undefined,
  );
  plugins.enabled = list;
  settings.plugins = plugins;
  if (!isDeepStrictEqual(parse(after), settings))
    throw new Error(
      'Preserved the existing Grok Build settings. Check [plugins] enabled in config.toml.',
    );
  return after;
}

function inspect(context: LifecycleContext) {
  const { packages, legacy, config } = paths(context);
  const before = existsSync(config) ? readFileSync(config, 'utf8') : '';
  const packageDigests = packages.map(pkg => pkg.inspect());
  const legacyDigest = legacy.inspect();
  const digests = [...packageDigests, legacyDigest];
  const remove = context.operation === 'uninstall';
  const names = packages
    .filter((_, index) => !remove || packageDigests[index])
    .map(pkg => pkg.name);
  const after = editSettings(before, names, remove);
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([config, before, digests]))
    .digest('hex');
  return {
    packages,
    legacy,
    config,
    before,
    after,
    packageDigests,
    legacyDigest,
    digests,
    fingerprint: digests.some(Boolean) ? fingerprint : undefined,
  };
}

function needs(message: string) {
  return createResult({
    state: 'action_required',
    findings: [{ code: 'GROK_BUILD_PROFILE', severity: 'warning', message }],
    data: { protection: 'unverified' },
  });
}

export function precondition(context: LifecycleContext) {
  return inspect(context).fingerprint;
}

export function observe(context: LifecycleContext) {
  try {
    const { packageDigests, legacyDigest, before, after } = inspect(context);
    if (context.operation === 'install' || context.operation === 'uninstall')
      return createResult({ state: 'healthy' });
    return needs(
      packageDigests.every(Boolean) && !legacyDigest && before === after
        ? 'Grok Build plugins are installed. Native protection is unverified.'
        : 'Run safeword install --agents=grok-build in this project.',
    );
  } catch (error) {
    return needs(String(error));
  }
}

export function reconcile(context: LifecycleContext) {
  const remove = context.operation === 'uninstall';
  if (remove && context.scope !== 'user') return createResult({ state: 'healthy' });
  const lock = acquireProfileLock(paths(context).lock);
  if (!lock) return needs('Another Grok Build profile change is in progress.');
  try {
    return updateProfile(context, remove);
  } catch (error) {
    return needs(String(error));
  } finally {
    releaseProfileLock(lock);
  }
}

function writeSettings(config: string, after: string) {
  writeDurableFile(config, after, {
    mode: existsSync(config) ? statSync(config).mode & 0o777 : 0o600,
  });
}

function retireLegacyExtension(
  legacy: ReturnType<typeof profileAsset>,
  digest: string | undefined,
) {
  if (!digest) return false;
  legacy.remove();
  return true;
}

function updateProfile(context: LifecycleContext, remove: boolean) {
  const { packages, legacy, config, before, after, digests, legacyDigest, fingerprint } =
    inspect(context);
  if (remove && fingerprint !== context.observation)
    return needs('Grok Build changed. Preview removal again.');
  let changed: boolean;
  if (remove) {
    changed = digests.some(Boolean);
  } else {
    const stageRoot = mkdtempSync(nodePath.join(tmpdir(), 'safeword-grok-'));
    try {
      const staged = stageGrokPackages(stageRoot);
      changed = packages.map(pkg => pkg.install(staged[pkg.name])).some(Boolean);
    } finally {
      rmSync(stageRoot, { recursive: true, force: true });
    }
  }
  // Settings stop naming the former plugin before its files go, so a failed write leaves it usable.
  if (before !== after) writeSettings(config, after);
  const retired = retireLegacyExtension(legacy, legacyDigest);
  if (remove) for (const pkg of packages) pkg.remove();
  return createResult({ state: changed || retired || before !== after ? 'changed' : 'healthy' });
}
