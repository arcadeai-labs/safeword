import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import nodePath from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { parse } from 'smol-toml';

import { createResult } from '../cli-protocol/result.js';
import { writeDurableFile } from '../codex-plugin/durable-write.js';
import type { LifecycleContext } from '../lifecycle/integrations.js';
import { profileAsset } from '../lifecycle/profile-assets.js';
import {
  CURSOR_CLI_PROFILE_LAYOUT,
  CURSOR_PLUGIN_LAYOUT,
  PORTABLE_PLUGIN_LAYOUT,
} from '../schema.js';
import { getTemplatesDirectory } from '../utils/fs.js';
import { acquireProfileLock, releaseProfileLock } from '../utils/profile-lock.js';

function paths(context: LifecycleContext) {
  const env = context.environment ?? process.env;
  const home = env.HOME ?? env.USERPROFILE;
  const profile = env.GROK_HOME ?? (home && nodePath.join(home, '.grok'));
  if (!profile || !nodePath.isAbsolute(profile))
    throw new Error('Grok Build requires an absolute user profile directory.');
  const distribution = nodePath.resolve(getTemplatesDirectory(), '..', 'dist');
  const packages = (
    [
      ['grok-core', PORTABLE_PLUGIN_LAYOUT.manifest],
      ['grok-extension', CURSOR_PLUGIN_LAYOUT.manifest],
    ] as const
  ).map(([directory, manifest]) => {
    const source = nodePath.join(distribution, directory);
    const { name } = JSON.parse(readFileSync(nodePath.join(source, manifest), 'utf8'));
    if (typeof name !== 'string' || !['safeword', 'safeword-grok'].includes(name))
      throw new Error('Invalid Grok Build plugin name.');
    return { name, source, ...profileAsset(profile, nodePath.join('plugins', name)) };
  });
  return {
    packages,
    legacy: profileAsset(profile, nodePath.join('plugins', 'safeword-cursor')),
    config: nodePath.join(profile, 'config.toml'),
    lock: nodePath.join(profile, CURSOR_CLI_PROFILE_LAYOUT.profileLock),
  };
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
  const changed = remove
    ? digests.some(Boolean)
    : packages.map(pkg => pkg.install(pkg.source)).some(Boolean);
  const retired = retireLegacyExtension(legacy, legacyDigest);
  if (before !== after) writeSettings(config, after);
  if (remove) for (const pkg of packages) pkg.remove();
  return createResult({ state: changed || retired || before !== after ? 'changed' : 'healthy' });
}
