import { spawnSync } from 'node:child_process';
import nodePath from 'node:path';

export function legacyProjectArguments(
  distribution: string,
  operation: 'install' | 'upgrade' | 'remove',
) {
  return [
    nodePath.join(import.meta.dirname, 'reconcile-legacy-project.ts'),
    distribution,
    operation,
  ];
}

/** Exercise the old project schema only in tests of its files and their consumers.
 * Public CLI tests use an actual supported agent or --agents=none.
 */
export function legacyProjectResult(
  cwd: string,
  operation: 'install' | 'upgrade' | 'remove' = 'install',
  distribution = nodePath.resolve(import.meta.dirname, '../..'),
  env: NodeJS.ProcessEnv = {},
) {
  return spawnSync('bun', legacyProjectArguments(distribution, operation), {
    cwd,
    env: { ...process.env, SAFEWORD_SKIP_INSTALL: '1', ...env },
    encoding: 'utf8',
    timeout: 120_000,
  });
}

export function prepareLegacyProject(cwd: string, env?: NodeJS.ProcessEnv) {
  const result = legacyProjectResult(cwd, 'install', undefined, env);
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || String(result.error));
}
