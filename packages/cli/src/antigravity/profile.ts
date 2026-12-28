import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import nodePath from 'node:path';

import { parseAgentSelection } from '../cli-protocol/agent-selection.js';
import { type CliResult, createResult, type Finding } from '../cli-protocol/result.js';
import { writeDurableFile } from '../codex-plugin/durable-write.js';
import { writePortableCoreCatalogue } from '../host-contract/portable-core.js';
import releases from '../lifecycle/host-releases.json' with { type: 'json' };
import type { LifecycleContext } from '../lifecycle/integrations.js';
import { staleProfileRemoval } from '../lifecycle/profile-removal.js';
import { projectSelects } from '../lifecycle/project-selection.js';
import { openCodeV2PayloadDigest as payloadDigest } from '../opencode/v2-enrollment.js';
import { generateOwnedPathsModule } from '../owned-paths.js';
import { projectInstallAgents } from '../packs/config.js';
import {
  ANTIGRAVITY_PROFILE_LAYOUT as layout,
  PORTABLE_PLUGIN_LAYOUT,
  SAFEWORD_SCHEMA,
} from '../schema.js';
import { hasSafewordProjectMarker } from '../utils/configured-paths.js';
import { getTemplatesDirectory } from '../utils/fs.js';
import { acquireProfileLock, releaseProfileLock } from '../utils/profile-lock.js';
import { compareVersions, isSafePackageVersion } from '../utils/version.js';
import { VERSION } from '../version.js';
import { portableHooks } from './bindings.js';

interface Registration {
  version: string;
  digest: string;
  files: string[];
}

function profile(environment: NodeJS.ProcessEnv) {
  const home = environment.HOME ?? environment.USERPROFILE;
  if (!home || !nodePath.isAbsolute(home))
    throw new Error('Antigravity requires a user home directory.');
  const state = nodePath.join(home, layout.state);
  return {
    state,
    plugin: nodePath.join(home, layout.plugin),
    record: nodePath.join(state, 'antigravity.json'),
  };
}

function registration(path: string): Registration | undefined {
  if (!existsSync(path)) return;
  const data = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(data.files) || !data.digest)
    throw new Error('Invalid Antigravity profile registration.');
  return data;
}

function inventory(root: string) {
  return readdirSync(root, { recursive: true, encoding: 'utf8' }).toSorted((a, b) =>
    a.localeCompare(b),
  );
}

function needs(code: string, message: string, command?: string) {
  return createResult({
    state: 'action_required',
    findings: [{ code: `ANTIGRAVITY_${code}`, severity: 'warning', message }],
    data: { runtime: 'CLI', protection: 'unverified' },
    nextActions: command
      ? [{ command, mutates: true, requiresHuman: true }]
      : [{ kind: 'human', instruction: message, mutates: false, requiresHuman: true }],
  });
}

const repair = 'safeword install --profile --agents=antigravity';

function conflict(plugin: string, record: Registration | undefined): CliResult | undefined {
  if (!lstatSync(plugin, { throwIfNoEntry: false })) return undefined;
  if (
    !record ||
    !lstatSync(plugin).isDirectory() ||
    inventory(plugin).some(
      file =>
        !record.files.includes(file) || lstatSync(nodePath.join(plugin, file)).isSymbolicLink(),
    )
  )
    return needs(
      'CONFLICT',
      `Preserve the existing Antigravity plugin or extra files at ${plugin} before retrying.`,
    );
  return undefined;
}

export function preflight(context: LifecycleContext) {
  const { plugin, record } = profile(context.environment ?? process.env);
  return conflict(plugin, registration(record)) ?? createResult({ state: 'healthy' });
}

export function precondition(context: LifecycleContext): unknown {
  const { record, plugin } = profile(context.environment ?? process.env);
  return profileIdentity(plugin, registration(record));
}

function profileIdentity(plugin: string, data: Registration | undefined) {
  return data
    ? {
        registered: data.digest,
        digest: existsSync(plugin) ? payloadDigest(plugin) : undefined,
      }
    : false;
}

const ANTIGRAVITY_PLUGIN_DESCRIPTION =
  'AI coding agent workflows: BDD, auto-linting, quality reviews, debugging, and refactoring. Run safeword install in a project to enroll it.';
const ANTIGRAVITY_PLUGIN_KEYWORDS = [
  'safeword',
  'bdd',
  'tdd',
  'linting',
  'quality-review',
  'debugging',
  'refactoring',
] as const;

export function renderAntigravityAssets(directory: string) {
  writePortableCoreCatalogue(
    getTemplatesDirectory(),
    directory,
    VERSION,
    {},
    {
      hooks: portableHooks(),
      nativeInternalResources: true,
      runtimeCommand: 'SAFEWORD_AGENT_RUNTIME=antigravity bun "$SAFEWORD_PLUGIN_RUNTIME"',
      description: ANTIGRAVITY_PLUGIN_DESCRIPTION,
      keywords: ANTIGRAVITY_PLUGIN_KEYWORDS,
    },
  );
  writeFileSync(
    nodePath.join(directory, 'templates/hooks/lib/owned-paths.ts'),
    generateOwnedPathsModule(SAFEWORD_SCHEMA),
  );
  const skills = readdirSync(nodePath.join(directory, 'skills'));
  for (const name of skills) {
    const content = readFileSync(nodePath.join(directory, 'skills', name, 'SKILL.md'), 'utf8');
    if (Buffer.byteLength(content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/u, '')) > 24_000)
      throw new Error(`Antigravity would truncate the ${name} skill.`);
  }
}

function publish(
  {
    plugin,
    record,
    next,
    backup,
  }: { plugin: string; record: string; next: string; backup: string },
  current: boolean,
  data: Registration,
) {
  mkdirSync(nodePath.dirname(plugin), { recursive: true });
  if (!current && existsSync(plugin)) renameSync(plugin, backup);
  try {
    if (!current) renameSync(next, plugin);
    writeDurableFile(record, JSON.stringify(data), { mode: 0o600 });
  } catch (error) {
    if (!current && !existsSync(next)) renameSync(plugin, next);
    if (existsSync(backup)) renameSync(backup, plugin);
    throw error;
  }
}

function stageProfile(
  { state, plugin, record }: ReturnType<typeof profile>,
  prior: Registration | undefined,
) {
  const staging = mkdtempSync(nodePath.join(state, 'install-'));
  const next = nodePath.join(staging, 'next');
  const backup = nodePath.join(staging, 'previous');
  try {
    renderAntigravityAssets(next);
    const runtime = PORTABLE_PLUGIN_LAYOUT.runtime;
    mkdirSync(nodePath.dirname(nodePath.join(next, runtime)), { recursive: true });
    const builtRuntime = nodePath.resolve(getTemplatesDirectory(), '..', 'dist', runtime);
    const packagedRuntime = nodePath.resolve(getTemplatesDirectory(), '..', runtime);
    copyFileSync(
      existsSync(builtRuntime) ? builtRuntime : packagedRuntime,
      nodePath.join(next, runtime),
    );
    const digest = payloadDigest(next);
    const current = existsSync(plugin) && payloadDigest(plugin) === digest;
    if (current && prior?.digest === digest) return createResult({ state: 'healthy' });
    const data = { version: VERSION, digest, files: inventory(next) };
    publish({ plugin, record, next, backup }, current, data);
    return createResult({
      state: 'changed',
      findings: [
        {
          code: 'ANTIGRAVITY_RESTART',
          severity: 'info',
          message:
            'Restart Antigravity CLI and review the Safeword plugin. Protection is unverified.',
        },
      ],
    });
  } finally {
    if (!existsSync(backup)) rmSync(staging, { recursive: true, force: true });
  }
}

function reconcileProfile(context: LifecycleContext, remove: boolean): CliResult {
  const { plugin, record, state } = profile(context.environment ?? process.env);
  const lock = acquireProfileLock(nodePath.join(state, 'antigravity.lock'));
  if (!lock) return needs('BUSY', 'Retry after the other Antigravity installation finishes.');
  try {
    const prior = registration(record);
    const blocked = conflict(plugin, prior);
    if (blocked) return blocked;
    if (remove) {
      if (context.scope !== 'user') return createResult({ state: 'healthy' });
      const current = profileIdentity(plugin, prior);
      const stale = staleProfileRemoval('antigravity', context.observation, current);
      if (stale) return stale;
      if (!current) return createResult({ state: 'healthy' });
      if (current.digest !== undefined && current.registered !== current.digest)
        return needs('CONFLICT', 'Preserve the edited plugin before removing it.');
      rmSync(plugin, { recursive: true, force: true });
      rmSync(record, { force: true });
      return createResult({
        state: 'changed',
        effects: { destructive: [{ kind: 'remove', target: plugin, operation: 'profile' }] },
      });
    }
    return stageProfile({ state, plugin, record }, prior);
  } finally {
    releaseProfileLock(lock);
  }
}

export function install(context: LifecycleContext) {
  if (context.projectResult?.state === 'failed') return context.projectResult;
  return reconcileProfile(context, false);
}
export function uninstall(context: LifecycleContext) {
  return reconcileProfile(context, true);
}

export function observe(context: LifecycleContext) {
  return checkAntigravity(context.cwd, context.environment ?? process.env, 'cli', false);
}

export function enableAntigravityCommand(cwd: string): string {
  if (!hasSafewordProjectMarker(cwd)) return 'safeword install --agents=antigravity';
  try {
    const parsed = parseAgentSelection(projectInstallAgents(cwd));
    if (!parsed.ok) return 'safeword install --agents=antigravity';
    const merged = [...new Set([...parsed.selection.agents, 'antigravity'])];
    return `safeword install --agents=${merged.join(',')}`;
  } catch {
    return 'safeword install --agents=antigravity';
  }
}

export function hasUnselectedAntigravityProject(cwd: string): boolean {
  if (!hasSafewordProjectMarker(cwd)) return false;
  try {
    if (projectInstallAgents(cwd)?.trim().toLowerCase() === 'none') return false;
    return !projectSelects(cwd, 'antigravity');
  } catch {
    return false;
  }
}

/** Passive hint for `status`/`doctor` inside Antigravity when a project lacks enrollment. */
export function observeAntigravityEnrollmentHint(
  cwd: string,
  environment: NodeJS.ProcessEnv,
): Finding | undefined {
  if (
    environment.SAFEWORD_AGENT_RUNTIME !== 'antigravity' ||
    !hasUnselectedAntigravityProject(cwd)
  ) {
    return undefined;
  }
  try {
    const { record, plugin } = profile(environment);
    if (!registration(record) || !existsSync(plugin)) return undefined;
    const command = enableAntigravityCommand(cwd);
    return {
      code: 'ANTIGRAVITY_PROJECT_NOT_SELECTED',
      severity: 'info',
      message: `Antigravity profile plugin is installed globally, but this project does not include antigravity in .safeword/config.json installAgents — hooks are inactive here. Run ${command} to enable them.`,
    };
  } catch {
    return undefined;
  }
}

export function checkAntigravity(
  cwd: string,
  environment: NodeJS.ProcessEnv,
  runtime: unknown = 'cli',
  validate = true,
) {
  if (runtime !== 'cli')
    return createResult({
      state: 'failed',
      errors: [
        {
          code: 'CONFORMANCE_RUNTIME_INVALID',
          message: 'Antigravity supports --runtime=cli.',
          retryable: false,
        },
      ],
    });
  const { record, plugin } = profile(environment);
  const data = registration(record);
  if (!data || !existsSync(plugin))
    return needs(
      'NOT_INSTALLED',
      'Install the Antigravity profile plugin with safeword install --profile --agents=antigravity, or include antigravity in this project and run safeword install.',
    );
  if (!projectSelects(cwd, 'antigravity')) {
    const command = enableAntigravityCommand(cwd);
    return needs(
      'PROJECT_NOT_SELECTED',
      'Antigravity profile plugin is installed globally, but this project does not include antigravity in .safeword/config.json installAgents — hooks are inactive here.',
      command,
    );
  }
  const blocked = conflict(plugin, data);
  if (blocked) return blocked;
  if (data.version !== VERSION || data.digest !== payloadDigest(plugin))
    return needs('PLUGIN_DRIFT', 'Repair the Antigravity plugin and restart the CLI.', repair);
  return inspectHost(environment, cwd, plugin, validate);
}

function extractAntigravityVersion(output: string): string | undefined {
  const line = output.trim();
  if (line.includes('\n') || line.includes('\r')) return undefined;
  const withoutBanner = line.replace(/^(?:agy|antigravity) /iu, '');
  const parenStart = withoutBanner.indexOf(' (');
  const hasSingleTrailingParen =
    parenStart !== -1 &&
    withoutBanner.endsWith(')') &&
    !withoutBanner.slice(parenStart + 2, -1).includes(')');
  const token = hasSingleTrailingParen ? withoutBanner.slice(0, parenStart) : withoutBanner;
  return token.startsWith('v') || token.startsWith('V') ? token.slice(1) : token;
}

function isSupportedAntigravityVersion(version: { status: number | null; stdout: string | null }) {
  const observedVersion = extractAntigravityVersion(version.stdout ?? '');
  return (
    version.status === 0 &&
    observedVersion !== undefined &&
    isSafePackageVersion(observedVersion) &&
    compareVersions(observedVersion, releases.antigravity.version) >= 0
  );
}

function inspectHost(
  environment: NodeJS.ProcessEnv,
  cwd: string,
  plugin: string,
  validate: boolean,
) {
  const agy = (...args: string[]) =>
    spawnSync('agy', args, { cwd, env: environment, encoding: 'utf8', timeout: 10_000 });
  if (!isSupportedAntigravityVersion(agy('--version')))
    return needs(
      'VERSION',
      `Use Antigravity CLI ${releases.antigravity.version} or newer and retry.`,
    );
  if (validate && agy('plugin', 'validate', plugin, '--strict', '--json').status !== 0)
    return needs(
      'VALIDATION_FAILED',
      `Antigravity rejected the installed plugin. Run agy plugin validate on ${
        plugin
      } for details.`,
    );
  const list = agy('plugin', 'list', '--json');
  try {
    const installed = JSON.parse(list.stdout).find(
      (row: { name: string; path: string }) =>
        row.name === 'safeword' && realpathSync(row.path) === realpathSync(plugin),
    );
    if (list.status !== 0 || !installed)
      return needs('UNDISCOVERED', 'Restart Antigravity and check plugin discovery.');
    if (installed.enabled !== true)
      return needs(
        'DISABLED',
        'Review the Safeword plugin in Antigravity and enable it if trusted.',
      );
    return verifyInventory(installed, plugin);
  } catch {
    return needs('UNAVAILABLE', 'Check agy plugin list --json and retry.');
  }
}

const matches = (actual: string[], expected: string[]) =>
  JSON.stringify(actual.toSorted((a, b) => a.localeCompare(b))) ===
  JSON.stringify(expected.toSorted((a, b) => a.localeCompare(b)));

function verifyInventory(
  installed: { version: string; hooks: string[]; skills: string[] },
  plugin: string,
) {
  if (
    installed.version !== VERSION ||
    !matches(installed.hooks, Object.keys(portableHooks())) ||
    !matches(installed.skills, readdirSync(nodePath.join(plugin, 'skills')))
  )
    return needs('INCOMPLETE', 'Antigravity did not load the installed skills and hooks.', repair);

  return needs(
    'UNVERIFIED',
    'Antigravity sees the skills and hooks. Verify native enforcement before relying on protection.',
  );
}
