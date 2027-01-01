import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import nodePath from 'node:path';

import { isDogfoodRepo } from './dogfood.js';
import { releaseAgeStatus, type UpdateCache } from './update-cache.js';
import { bumpType, upgradeDecision } from './version.js';
import { packageSafewordVersion } from './safeword-cli.js';

function resolveGitCommonDirectory({ projectDir }: { projectDir: string }): string | undefined {
  try {
    const output = execFileSync('git', ['rev-parse', '--git-common-dir'], {
      cwd: projectDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (!output) return undefined;
    return nodePath.resolve(projectDir, output);
  } catch {
    return undefined;
  }
}

export const CHECK_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 3000;

export type AutoUpgradeOutcome =
  { kind: 'skipped'; reason: string } | { kind: 'notify'; message: string };

export interface HookProcessResponse {
  exitCode: number;
  stdout?: string;
  stderr?: string;
}

export interface RunAutoUpgradeOptions {
  projectDir: string;
  env?: NodeJS.ProcessEnv;
  now?: () => number;
  fetchLatestFromNpm?: () => Promise<UpdateCache | undefined>;
  dogfoodRepo?: (projectDir: string) => boolean;
}

/**
 * Fetch the latest version + publish time from npm's packument. Fails closed:
 * network, parse, or missing publish-time errors return undefined so callers
 * can fall back to an existing cache or skip silently.
 */
export async function fetchLatestSafewordFromNpm(
  now: () => number = Date.now,
): Promise<UpdateCache | undefined> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      controller.abort();
    }, FETCH_TIMEOUT_MS);
    const response = await fetch('https://registry.npmjs.org/safeword', {
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (!response.ok) return undefined;

    const data = (await response.json()) as {
      'dist-tags'?: { latest?: string };
      time?: Record<string, string>;
    };
    const latestVersion = data['dist-tags']?.latest;
    const publishedAtIso = latestVersion ? data.time?.[latestVersion] : undefined;
    if (!latestVersion || !publishedAtIso) return undefined;

    const publishedAt = Date.parse(publishedAtIso);
    if (Number.isNaN(publishedAt)) return undefined;

    return { latestVersion, publishedAt, checkedAt: now() };
  } catch {
    return undefined;
  }
}

export function writeCacheAtomic(cachePath: string, cache: UpdateCache, now: () => number): void {
  const tempPath = `${cachePath}.tmp-${now()}-${Math.random().toString(36).slice(2)}`;
  writeFileSync(tempPath, JSON.stringify(cache), 'utf8');
  renameSync(tempPath, cachePath);
}

async function loadOrRefreshCache(
  cachePath: string,
  now: () => number,
  fetchLatest: () => Promise<UpdateCache | undefined>,
): Promise<UpdateCache | undefined> {
  let cache: UpdateCache | undefined;
  if (existsSync(cachePath)) {
    try {
      cache = JSON.parse(readFileSync(cachePath, 'utf8')) as UpdateCache;
    } catch {
      cache = undefined;
    }
  }

  const fresh = cache?.checkedAt !== undefined && now() - cache.checkedAt < CHECK_COOLDOWN_MS;
  if (fresh) return cache;

  const fetched = await fetchLatest();
  if (!fetched) return cache;

  try {
    mkdirSync(nodePath.dirname(cachePath), { recursive: true });
    writeCacheAtomic(cachePath, fetched, now);
  } catch {
    // An unwritable user cache should not suppress a valid notice.
  }
  return fetched;
}

function isAutoUpgradeDisabled(safewordDir: string, env: NodeJS.ProcessEnv): boolean {
  if (env.SAFEWORD_NO_AUTO_UPGRADE || env.CI) return true;

  try {
    const configPath = `${safewordDir}/config.json`;
    if (!existsSync(configPath)) return false;
    const config = JSON.parse(readFileSync(configPath, 'utf8')) as { autoUpgrade?: boolean };
    return config.autoUpgrade === false;
  } catch {
    return false;
  }
}

export function toClaudeAutoUpgradeResponse(outcome: AutoUpgradeOutcome): HookProcessResponse {
  if ('message' in outcome) {
    return { exitCode: 2, stderr: `${outcome.message}\n` };
  }
  return { exitCode: 0 };
}

export function toCodexSessionStartResponse({
  outcome,
  additionalContext,
}: {
  outcome: AutoUpgradeOutcome;
  additionalContext?: string | null;
}): HookProcessResponse {
  const output: {
    systemMessage?: string;
    hookSpecificOutput?: {
      hookEventName: 'SessionStart';
      additionalContext: string;
    };
  } = {};

  if ('message' in outcome) {
    output.systemMessage = outcome.message;
  }

  if (additionalContext) {
    output.hookSpecificOutput = {
      hookEventName: 'SessionStart',
      additionalContext,
    };
  }

  if (!output.systemMessage && !output.hookSpecificOutput) {
    return { exitCode: 0 };
  }

  return { exitCode: 0, stdout: `${JSON.stringify(output)}\n` };
}

// Each project updates separately, so each gets one notice per release. Its worktrees
// and simultaneous sessions share it. An unwritable cache must not block startup.
function claimUpdateNotice(cacheRoot: string, projectDir: string, version: string): boolean {
  const notices = nodePath.join(cacheRoot, 'safeword', 'notices');
  try {
    const project = realpathSync(resolveGitCommonDirectory({ projectDir }) ?? projectDir);
    const projectKey = createHash('sha256').update(project).digest('hex').slice(0, 16);
    mkdirSync(notices, { recursive: true });
    writeFileSync(nodePath.join(notices, `${version}-${projectKey}`), '', { flag: 'wx' });
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'EEXIST';
  }
}

// Retain the installed hook's entry point, but never change the project at startup.
export async function runAutoUpgrade({
  projectDir,
  env = process.env,
  now = Date.now,
  fetchLatestFromNpm = () => fetchLatestSafewordFromNpm(now),
  dogfoodRepo = isDogfoodRepo,
}: RunAutoUpgradeOptions): Promise<AutoUpgradeOutcome> {
  const safewordDir = `${projectDir}/.safeword`;

  if (!existsSync(safewordDir)) {
    return { kind: 'skipped', reason: 'missing safeword directory' };
  }

  if (dogfoodRepo(projectDir)) {
    return { kind: 'skipped', reason: 'dogfood repository' };
  }

  if (isAutoUpgradeDisabled(safewordDir, env)) {
    return { kind: 'skipped', reason: 'auto-upgrade disabled' };
  }

  const versionPath = `${safewordDir}/version`;
  const currentVersion = existsSync(versionPath)
    ? readFileSync(versionPath, 'utf8').trim()
    : (packageSafewordVersion(projectDir) ?? '0.0.0');

  const cacheRoot =
    env.XDG_CACHE_HOME && nodePath.isAbsolute(env.XDG_CACHE_HOME)
      ? env.XDG_CACHE_HOME
      : nodePath.join(env.HOME || homedir(), '.cache');
  const cachePath = nodePath.join(cacheRoot, 'safeword', 'update.json');
  const cache = (await loadOrRefreshCache(cachePath, now, fetchLatestFromNpm)) ?? {};
  const latest = cache.latestVersion;
  if (!latest) {
    return { kind: 'skipped', reason: 'missing latest version' };
  }

  if (!/^\d+\.\d+\.\d+(?:[-+][\w.-]+)*$/.test(latest)) {
    return { kind: 'skipped', reason: 'invalid latest version' };
  }

  const bump = bumpType(currentVersion, latest);
  const decision = upgradeDecision(bump);

  if (decision === 'skip') {
    return { kind: 'skipped', reason: 'latest is not newer' };
  }

  if (bump !== 'major') {
    const age = releaseAgeStatus(cache.publishedAt, now());
    if (age.state === 'unknown' || age.state === 'cooling') {
      return { kind: 'skipped', reason: `release age ${age.state}` };
    }
  }
  if (!claimUpdateNotice(cacheRoot, projectDir, latest)) {
    return { kind: 'skipped', reason: 'release already announced' };
  }
  return {
    kind: 'notify',
    message: `Safeword v${latest} available (${bump}). Tell the user they can run \`bunx safeword@${latest} install\` to update. Only update if requested.`,
  };
}
