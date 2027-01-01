/**
 * Check locked and installed dependency versions without installing or running project code.
 * These checks cannot establish the integrity of package contents at the same version.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { parse, type ParseError } from 'jsonc-parser';
import semver from 'semver';
import YAML from 'yaml';

import { readFileSafe } from '../utils/fs.js';
import { detectPackageManager } from '../utils/install.js';
import { getWorkspacePatterns } from '../utils/workspaces.js';
import { javascriptProjects, type PlanEntry } from './resolve.js';

type Manifest = {
  name?: string;
  version?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
};

type Requirement = {
  parent?: string;
  directory: string;
  member: string;
  name: string;
  spec: string;
  group: 'dependencies' | 'devDependencies' | 'optionalDependencies' | 'peerDependencies';
};

type Installed = Requirement & { location: string; version?: string; packageName: string };
type Children = { id: string; manifest?: Manifest };
type Check = (dependency: Installed) => Children;
const LEAF: Children = { id: '' };

function json(file: string) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function validName(name: string): boolean {
  const parts = name.split('/');
  const scoped = parts.length === 2 && /^@[\w.-]+$/.test(parts[0] ?? '');
  return (parts.length === 1 || scoped) && /^[\w-][\w.-]*$/.test(parts.at(-1) ?? '');
}

function requirements(
  root: string,
  directory: string,
  runner: string,
  parent?: Children,
): Requirement[] {
  const manifest = parent?.manifest ?? (json(path.join(directory, 'package.json')) as Manifest);
  const member = path.relative(root, directory).split(path.sep).join('/');
  const groups: Requirement['group'][] = ['dependencies', 'optionalDependencies'];
  if (!parent) groups.push('devDependencies');
  // Bun records even indirect auto-installed peers separately. pnpm's
  // snapshots include them as dependencies, and Yarn expects a provider.
  if (runner === 'bun' || (!parent && runner !== 'yarn')) groups.push('peerDependencies');
  function skip(group: Requirement['group'], name: string) {
    if (group === 'dependencies') return Object.hasOwn(manifest.optionalDependencies ?? {}, name);
    if (group === 'devDependencies') return false;
    if (
      group === 'peerDependencies' &&
      groups.some(other => other !== group && Object.hasOwn(manifest[other] ?? {}, name))
    )
      return true;
    return !installedLocation(root, directory, name);
  }
  return groups.flatMap(group => {
    const entries = manifest[group];
    if (entries === undefined) return [];
    if (!entries || typeof entries !== 'object' || Array.isArray(entries)) {
      throw new Error(`Invalid ${group} in ${directory}`);
    }
    return Object.entries(entries).flatMap(([name, spec]): Requirement[] => {
      if (!validName(name) || !spec || typeof spec !== 'string') {
        throw new Error(`Invalid dependency in ${directory}`);
      }
      if (skip(group, name)) return [];
      return [{ directory, member, name, spec, group, parent: parent?.id }];
    });
  });
}

// Use the nearest installation, including a workspace-local copy shadowing a hoisted package.
function installedLocation(root: string, from: string, name: string): string | undefined {
  for (let directory = from; ; directory = path.dirname(directory)) {
    const location = path.join(directory, 'node_modules', name);
    if (existsSync(location)) return location;
    if (directory === root || directory === path.dirname(directory)) return undefined;
  }
}

function installed(root: string, dependency: Requirement): Installed {
  const location = installedLocation(root, dependency.directory, dependency.name);
  if (location) {
    const { version, name } = json(path.join(location, 'package.json')) as Manifest;
    if (name && typeof name === 'string')
      return { ...dependency, location, version, packageName: name };
  }
  throw new Error(`Missing installed package ${dependency.name} in ${dependency.directory}`);
}

function requireVersion(
  dependency: Installed,
  version: string | undefined,
  name = dependency.name,
): void {
  if (
    !version ||
    typeof version !== 'string' ||
    version !== dependency.version ||
    name !== dependency.packageName
  ) {
    throw new Error(
      `Expected ${name}@${version ?? 'unknown'} in ${dependency.directory}, found ${dependency.packageName}@${dependency.version}`,
    );
  }
}

function requireLink(dependency: Installed, target: string, manifest: Manifest | undefined): void {
  if (realpathSync(dependency.location) !== realpathSync(target)) {
    throw new Error(`Invalid workspace link for ${dependency.name}`);
  }
  // A private workspace can omit its version. Its verified link and package name identify it.
  if (
    manifest &&
    !manifest.version &&
    !dependency.version &&
    dependency.packageName === dependency.name
  )
    return;
  requireVersion(dependency, manifest?.version, manifest?.name);
}

function requireSpec(dependency: Requirement, spec: string | undefined): void {
  if (spec !== dependency.spec) {
    throw new Error(
      `Lockfile does not match the requirement for ${dependency.name} in ${dependency.directory}`,
    );
  }
}

type Overrides = Record<string, unknown>;

function globalPins(overrides: Overrides = {}) {
  return Object.fromEntries(
    Object.entries(overrides).filter(
      (entry): entry is [string, string] => validName(entry[0]) && typeof entry[1] === 'string',
    ),
  );
}

type NpmPackage = Manifest & {
  optional?: boolean;
  devOptional?: boolean;
  resolved?: string;
  integrity?: string;
  link?: boolean;
};
type NpmLock = { lockfileVersion?: number; packages: Record<string, NpmPackage> };

function matchesInventory(expected: NpmPackage, actual: NpmPackage): boolean {
  return (
    expected.version === actual.version &&
    expected.resolved === actual.resolved &&
    expected.integrity === actual.integrity &&
    expected.link === actual.link
  );
}

function omittedOptionalPackage(expected: NpmPackage, file: string): boolean {
  return Boolean(expected.optional || expected.devOptional) && !existsSync(file);
}

// A hidden lock describes the last install. A later nested copy can shadow a
// hoisted dependency without changing either lock. Inspect package slots only.
function checkNpmDirectory(root: string, relative: string, receipt: NpmLock): void {
  const directory = path.join(root, relative);
  if (!existsSync(directory)) return;
  const children = readdirSync(directory, { withFileTypes: true });
  for (const item of children) {
    if (item.name.startsWith('.') || (!item.isDirectory() && !item.isSymbolicLink())) continue;
    const key = `${relative}/${item.name}`;
    if (
      item.isDirectory() &&
      item.name.startsWith('@') &&
      path.basename(relative) === 'node_modules'
    ) {
      checkNpmDirectory(root, key, receipt);
    } else if (!Object.hasOwn(receipt.packages, key)) {
      throw new Error(`Unrecorded npm package at ${key}`);
    }
  }
}

function checkNpmDirectories(root: string, lock: NpmLock, receipt: NpmLock): void {
  checkNpmDirectory(root, 'node_modules', receipt);
  for (const [key, record] of Object.entries(receipt.packages)) {
    if (!Object.hasOwn(lock.packages, key))
      throw new Error(`Unexpected installed npm package at ${key}`);
    // Local file links can point outside this installation. Do not inventory
    // an unrelated checkout's private packages.
    if (!key || record.link || key.split(/[\\/]/u).includes('..')) continue;
    checkNpmDirectory(root, `${key}/node_modules`, receipt);
  }
}

// A hoisted slot can serve a nested npm override. Its path alone does
// not tell us which rule won. Keep checking both inventories in that case.
function npmPins(overrides: Overrides = {}) {
  const pins = globalPins(overrides);
  function excludeConflicts(rules: Overrides, nested: boolean) {
    for (const [selector, value] of Object.entries(rules)) {
      const name = locatorName(selector);
      if (nested || name !== selector) Reflect.deleteProperty(pins, name);
      if (value && typeof value === 'object') excludeConflicts(value as Overrides, true);
    }
  }
  excludeConflicts(overrides, false);
  return pins;
}

function checkNpmInventory(root: string, lock: NpmLock, receipt: NpmLock): void {
  checkNpmDirectories(root, lock, receipt);
  const manifest = json(path.join(root, 'package.json')) as Manifest & { overrides?: Overrides };
  const pins = npmPins(manifest.overrides);
  for (const [key, expected] of Object.entries(lock.packages)) {
    if (!key.split('/').includes('node_modules')) continue;
    const actual = receipt.packages[key];
    // Optional platform packages can be locked without being installed on this machine.
    if (!actual && omittedOptionalPackage(expected, path.join(root, key))) continue;
    if (!actual || !matchesInventory(expected, actual)) {
      throw new Error(`npm's installed inventory does not match the lockfile at ${key}`);
    }
    if (!expected.link) {
      const name = key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
      checkNpmPackage(root, key, expected, pins[name] && overrideValue(manifest, pins[name]));
    }
  }
}

function checkNpmPackage(root: string, key: string, expected: NpmPackage, pin?: string): void {
  const installedPackage = json(path.join(root, key, 'package.json')) as Manifest;
  if (pin && semver.validRange(pin) && !semver.satisfies(installedPackage.version ?? '', pin)) {
    throw new Error(`Installed version does not match the override at ${key}`);
  }
  if (!expected.version || expected.version !== installedPackage.version) {
    throw new Error(`Stale installed version at ${key}`);
  }
}

class DependencyRepairError extends Error {}

function npmLockfile(root: string): string {
  const standard = path.join(root, 'package-lock.json');
  const shrinkwrap = path.join(root, 'npm-shrinkwrap.json');
  if (!existsSync(shrinkwrap)) return standard;

  // npm 12 dropped shrinkwrap. Earlier versions give it priority over package-lock.json.
  const version = execFileSync('npm', ['--version'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 5000,
    stdio: 'pipe',
  });
  if (semver.major(version.trim()) < 12) return shrinkwrap;
  if (!existsSync(standard)) {
    throw new DependencyRepairError(
      'This npm version ignores shrinkwrap. Rename npm-shrinkwrap.json to package-lock.json and run npm ci.',
    );
  }
  return standard;
}

function readNpmLock(file: string): NpmLock {
  const lock = json(file) as NpmLock;
  if (lock?.lockfileVersion === 1) {
    throw new DependencyRepairError(
      `${file} uses npm lockfile v1. Upgrade with npm install --package-lock-only --lockfile-version=3 and review the lockfile changes before running npm ci.`,
    );
  }
  if (!lock?.packages || typeof lock.packages !== 'object' || Array.isArray(lock.packages)) {
    throw new Error(`Missing npm package inventory in ${file}`);
  }
  return lock;
}

function npmCheck(root: string, digest: ReturnType<typeof createHash>): Check {
  const lock = readNpmLock(npmLockfile(root));
  const receipt = readNpmLock(path.join(root, 'node_modules/.package-lock.json'));
  checkNpmInventory(root, lock, receipt);
  // Ignore rules can exclude the lockfile from the runner's Git fingerprint.
  digest.update(JSON.stringify(lock.packages));
  return dependency => {
    const { member, group, name, location } = dependency;
    requireSpec(dependency, lock.packages[member]?.[group]?.[name]);
    const key = path.relative(root, location).split(path.sep).join('/');
    const expected = lock.packages[key];
    if (!expected || !Object.hasOwn(receipt.packages, key))
      throw new Error(`Missing npm installation record for ${name}`);
    if (expected.link) {
      const target = expected.resolved;
      if (!target) throw new Error('Missing npm link destination');
      requireLink(dependency, path.resolve(root, target), lock.packages[target]);
      return LEAF;
    }
    requireVersion(dependency, expected.version, expected.name);
    return LEAF;
  };
}

type Catalogs<T = string> = {
  catalog?: Record<string, T>;
  catalogs?: Record<string, Record<string, T>>;
};

function catalogEntry<T>(source: Catalogs<T>, key: string, name: string): T | undefined {
  if (key === 'default' && source.catalog) return source.catalog[name];
  return source.catalogs?.[key]?.[name];
}

// The manifest keeps the same literal catalog: reference when its version changes.
function requireCatalog(
  dependency: Requirement,
  settings: Catalogs,
  lock: Catalogs<string | { specifier: string }>,
): void {
  if (dependency.parent !== undefined || !dependency.spec.startsWith('catalog:')) return;
  const key = dependency.spec.slice('catalog:'.length) || 'default';
  const requested = catalogEntry(settings, key, dependency.name);
  const entry = catalogEntry(lock, key, dependency.name);
  const locked = typeof entry === 'string' ? entry : entry?.specifier;
  if (!requested || requested !== locked)
    throw new Error(`Catalog ${key} does not match the lockfile for ${dependency.name}`);
}

type BunLock = Catalogs & {
  overrides?: Overrides;
  workspaces: Record<string, Manifest>;
  packages: Record<string, [string, (string | Manifest)?, (Manifest | string)?, ...unknown[]]>;
};

// Bun stores a nested resolution under the nearest parent that overrides the hoisted one.
function bunPackageKey(lock: BunLock, dependency: Installed): string {
  const { member, group, name, parent } = dependency;
  const workspace = lock.workspaces[member];
  if (parent === undefined) requireSpec(dependency, workspace?.[group]?.[name]);
  let prefix = parent ?? workspace?.name;
  while (prefix) {
    const candidate = `${prefix}/${name}`;
    if (Object.hasOwn(lock.packages, candidate)) return candidate;
    const parts: string[] = prefix.split('/');
    parts.pop();
    if (parts.at(-1)?.startsWith('@')) parts.pop();
    prefix = parts.join('/');
  }
  return name;
}

// Bun hashes prerelease and build suffixes. Search only this package's
// version index and still require an exact manifest match.
function bunCacheEntries(cache: string, id: string): string[] {
  const direct = [`${id}@@@1`, id];
  const split = id.indexOf('@', 1);
  const prefix = /^(\d+\.\d+\.\d+)[-+]/u.exec(id.slice(split + 1))?.[1];
  if (!prefix) return direct;
  const name = id.slice(0, split);
  const directory = path.join(cache, name);
  if (!validName(name) || !existsSync(directory)) return direct;
  const matching = readdirSync(directory).filter(key => key.startsWith(prefix));
  return [...direct, ...matching.map(key => path.join(name, key))];
}

// Isolated installs link to Bun's versioned project store. Hoisted installs have no local
// inventory, so require an exact manifest match with Bun's downloaded package instead.
function requireBunInstall(dependency: Installed, id: string): void {
  const parts = realpathSync(dependency.location).split(path.sep);
  const store = parts.lastIndexOf('.bun');
  const installedId = id.replace('/', '+');
  const entry = parts[store + 1];
  if (store > 0 && (entry === installedId || entry?.startsWith(`${installedId}+`))) return;
  const cache =
    process.env.BUN_INSTALL_CACHE_DIR ??
    path.join(process.env.BUN_INSTALL ?? path.join(homedir(), '.bun'), 'install/cache');
  const manifest = readFileSync(path.join(dependency.location, 'package.json'), 'utf8');
  for (const candidate of bunCacheEntries(cache, id)) {
    if (readFileSafe(path.join(cache, candidate, 'package.json')) === manifest) return;
  }
  throw new DependencyRepairError(
    `Cannot match ${dependency.name} to Bun’s isolated store or download cache. Set BUN_INSTALL_CACHE_DIR to the original cache and retry. If the cache is unavailable, run bun install --frozen-lockfile --linker isolated in a separate clean checkout and verify there.`,
  );
}

function requireBunTag(dependency: Installed, tag: string): void {
  if (!tag || readFileSafe(path.join(dependency.location, '.bun-tag')) !== tag) {
    throw new Error(`Missing or stale Bun installation tag for ${dependency.name}`);
  }
}

function bunCheck(root: string, digest: ReturnType<typeof createHash>): Check {
  const errors: ParseError[] = [];
  const lock = parse(readFileSync(path.join(root, 'bun.lock'), 'utf8'), errors, {
    allowTrailingComma: true,
  }) as BunLock;
  if (errors.length > 0) throw new Error('Invalid bun.lock');
  const project = json(path.join(root, 'package.json')) as Catalogs & {
    workspaces?: Catalogs;
    overrides?: Overrides;
    resolutions?: Overrides;
  };
  if (
    !isDeepStrictEqual(
      globalPins(project.overrides ?? project.resolutions),
      globalPins(lock.overrides),
    )
  ) {
    throw new Error('Bun overrides do not match the lockfile');
  }
  const catalogs = { ...project, ...project.workspaces };
  return dependency => {
    const { name } = dependency;
    requireCatalog(dependency, catalogs, lock);
    const key = bunPackageKey(lock, dependency);
    const [id, source, metadata] = lock.packages[key] ?? [];
    if (!id) throw new Error(`No locked version of ${name}`);
    // A Git or archive tuple stores metadata and the exact installed .bun-tag
    // where a registry tuple stores the registry URL and package metadata.
    if (source && typeof source === 'object' && typeof metadata === 'string') {
      requireBunTag(dependency, metadata);
      digest.update(JSON.stringify([id, metadata]));
      return { id: key, manifest: source };
    }
    const separator = id.indexOf('@', 1);
    const version = id.slice(separator + 1);
    if (version.startsWith('file:')) {
      const local = path.resolve(realpathSync(root), version.slice('file:'.length));
      const manifest = json(path.join(local, 'package.json')) as Manifest;
      requireVersion(dependency, manifest.version, manifest.name);
      return { id: key, manifest: typeof source === 'object' ? source : manifest };
    }
    if (version.startsWith('workspace:')) {
      const target = version.slice('workspace:'.length);
      requireLink(dependency, path.join(root, target), lock.workspaces[target]);
      return LEAF;
    }
    requireVersion(dependency, version, id.slice(0, separator));
    requireBunInstall(dependency, id);
    return {
      id: key,
      manifest: typeof metadata === 'object' ? metadata : undefined,
    };
  };
}

type PnpmImporter = Record<string, Record<string, { specifier: string; version: string }>>;
type PnpmLock = Catalogs<{ specifier: string; version: string }> & {
  overrides?: Record<string, string>;
  snapshots?: Record<string, Manifest>;
  importers: Record<string, PnpmImporter>;
  packages: Record<string, { version?: string; resolution?: { directory?: string } }>;
};

function withOverride(dependency: Installed, override?: string): Installed {
  return typeof override === 'string' ? { ...dependency, spec: override } : dependency;
}

function pnpmVersion(dependency: Requirement, lock: PnpmLock, receipt: PnpmLock): string {
  const { member, group, name } = dependency;
  const key = member || '.';
  const section = group === 'peerDependencies' ? 'dependencies' : group;
  const expected = lock.importers[key]?.[section]?.[name];
  const actual = receipt.importers[key]?.[section]?.[name];
  requireSpec(dependency, expected?.specifier);
  if (!expected || !isDeepStrictEqual(expected, actual)) {
    throw new Error(`pnpm's installed inventory does not match ${name}`);
  }
  return expected.version;
}

function installedPnpmMajor(root: string): number {
  const modules = readFileSafe(path.join(root, 'node_modules/.modules.yaml'));
  const manager = modules && (YAML.parse(modules) as { packageManager?: string })?.packageManager;
  return Number(manager?.split('@', 2)[1]?.split('.', 1)[0]);
}

function overrideValue(manifest: Manifest, value: string): string {
  if (!value.startsWith('$')) return value;
  const name = value.slice(1);
  const spec =
    manifest.dependencies?.[name] ??
    manifest.devDependencies?.[name] ??
    manifest.optionalDependencies?.[name];
  if (!spec) throw new Error(`Unknown override reference ${value}`);
  return spec;
}

function pnpmPin(dependency: Installed, overrides: Record<string, string>) {
  const { name, spec } = dependency;
  const prefix = `${name}@`;
  for (const [selector, pin] of Object.entries(overrides)) {
    if (!selector.startsWith(prefix)) continue;
    const range = selector.slice(prefix.length);
    if (
      range === spec ||
      (semver.validRange(range) && semver.validRange(spec) && semver.intersects(range, spec))
    )
      return pin;
  }
  return overrides[name];
}

type PnpmSettings = Catalogs & { overrides?: Record<string, string> };

function pnpmOverrides(
  root: string,
  manifest: Manifest,
  workspace: PnpmSettings['overrides'],
): Record<string, string> {
  const { pnpm } = manifest as Manifest & { pnpm?: PnpmSettings };
  const legacy = pnpm?.overrides;
  if (!legacy && !workspace) return {};
  // pnpm 9 used package.json, 10 preferred it, and 11 ignores it.
  const major = installedPnpmMajor(root);
  const current = workspace ?? {};
  if (major >= 11) return current;
  return legacy ?? (major < 10 ? {} : current);
}

function requirePnpmPackage(
  root: string,
  dependency: Installed,
  pkg: PnpmLock['packages'][string],
  version: string,
  target: string,
) {
  const directory = pkg.resolution?.directory;
  if (directory) {
    const local = json(path.resolve(root, directory, 'package.json')) as Manifest;
    requireVersion(dependency, local.version, local.name);
  } else {
    requireVersion(dependency, pkg.version ?? version, target);
  }
}

function pnpmCheck(root: string): Check {
  const manifest = json(path.join(root, 'package.json')) as Manifest;
  const settings = readFileSafe(path.join(root, 'pnpm-workspace.yaml'));
  const workspace = (settings && (YAML.parse(settings) as PnpmSettings | null)) || {};
  const overrides = pnpmOverrides(root, manifest, workspace.overrides);
  for (const [key, value] of Object.entries(overrides))
    overrides[key] = overrideValue(manifest, value);
  const lock = YAML.parse(readFileSync(path.join(root, 'pnpm-lock.yaml'), 'utf8')) as PnpmLock;
  const receipt = YAML.parse(
    readFileSync(path.join(root, 'node_modules/.pnpm/lock.yaml'), 'utf8'),
  ) as PnpmLock;
  if (
    !isDeepStrictEqual(overrides, lock.overrides ?? {}) ||
    !isDeepStrictEqual(lock.overrides, receipt.overrides) ||
    !isDeepStrictEqual(lock.catalogs, receipt.catalogs) ||
    !isDeepStrictEqual(lock.packages, receipt.packages) ||
    !isDeepStrictEqual(lock.snapshots, receipt.snapshots)
  ) {
    throw new Error("pnpm's installed resolutions do not match the lockfile");
  }
  return dependency => {
    const { name, parent, spec } = dependency;
    requireCatalog(dependency, workspace, lock);
    const resolution =
      parent === undefined
        ? pnpmVersion(withOverride(dependency, pnpmPin(dependency, overrides)), lock, receipt)
        : spec;
    // Peer context distinguishes snapshots but is not part of the installed version.
    const version = resolution.split('(', 1)[0] ?? '';
    if (version.startsWith('link:')) {
      const target = path.resolve(dependency.directory, version.slice('link:'.length));
      requireLink(dependency, target, json(path.join(target, 'package.json')) as Manifest);
      return LEAF;
    }
    // A pnpm alias includes the published name in the resolution, even for a child.
    const alias = version.indexOf('@', 1);
    const target = alias === -1 ? name : version.slice(0, alias);
    const id = alias === -1 ? `${name}@${version}` : version;
    const pkg = lock.packages[id];
    if (!pkg) throw new Error(`Missing pnpm resolution for ${name}`);
    requirePnpmPackage(root, dependency, pkg, version.slice(alias + 1), target);
    const snapshot = alias === -1 ? `${name}@${resolution}` : resolution;
    return { id: snapshot, manifest: lock.snapshots?.[snapshot] };
  };
}

function locatorName(locator: string): string {
  const separator = locator.indexOf('@', 1);
  return separator === -1 ? locator : locator.slice(0, separator);
}

function yarnClassicSource(key: string, entry: string): string | undefined {
  const resolved = /^ {2}resolved "([^"]+)"/m.exec(entry)?.[1];
  // For local directories Yarn 1 records an empty source. A missing record still fails.
  return resolved ?? (/@(?:file|link):/.test(key) ? '' : undefined);
}

function yarnClassicCheck(root: string, text: string, pins: Record<string, string>): Check {
  const receipt = json(path.join(root, 'node_modules/.yarn-integrity')) as {
    lockfileEntries: Record<string, string>;
  };
  const entries = new Map<string, string>();
  for (const block of text.split(/\n(?=[^\s#])/)) {
    const header = block.split('\n', 1)[0]?.trim();
    if (!header?.endsWith(':')) continue;
    const keys = header.slice(0, -1).split(', ');
    for (const key of keys) entries.set(key.replaceAll('"', ''), block);
  }
  for (const [key, entry] of entries) {
    const resolved = yarnClassicSource(key, entry);
    if (resolved === undefined || receipt.lockfileEntries[key] !== resolved)
      throw new Error(`Missing Yarn installation record for ${key}`);
  }
  return dependency => {
    const key = `${dependency.name}@${dependency.spec}`;
    const entry = entries.get(key) ?? '';
    // Classic keeps direct dependencies independent of transitive resolutions.
    const pin = dependency.parent && pins[dependency.name];
    if (pin && entries.get(`${dependency.name}@${pin}`) !== entry)
      throw new Error(`Yarn resolution does not match the lockfile for ${dependency.name}`);
    const target = dependency.spec.startsWith('npm:')
      ? locatorName(dependency.spec.slice(4))
      : dependency.name;
    requireVersion(dependency, /^ {2}version "([^"]+)"/m.exec(entry)?.[1], target);
    const pkg = json(path.join(dependency.location, 'package.json')) as Manifest;
    return { id: key, manifest: pkg };
  };
}

type YarnEntry = Manifest & {
  version: string;
  resolution: string;
  dependenciesMeta?: Record<string, { optional?: boolean }>;
};

function yarnFileKey(entries: Map<string, YarnEntry>, dependency: Installed): string {
  const owner = json(path.join(dependency.directory, 'package.json')) as Manifest;
  const suffix = `@workspace:${dependency.member || '.'}`;
  // Yarn synthesizes the workspace name when the root has no name.
  const locator =
    dependency.parent ??
    (owner.name
      ? owner.name + suffix
      : entries.values().find(entry => entry.resolution?.endsWith(suffix))?.resolution);
  if (!locator) throw new Error(`Unknown Yarn workspace for ${dependency.name}`);
  return `${dependency.name}@${dependency.spec}::locator=${encodeURIComponent(locator)}`;
}

function yarnResolution(
  entries: Map<string, YarnEntry>,
  dependency: Installed,
): YarnEntry | undefined {
  const { name, spec } = dependency;
  if (spec.startsWith('file:')) return entries.get(yarnFileKey(entries, dependency));
  // Yarn records built-in patches (including TypeScript) under the patched locator in
  // .yarn-state.yml, while keeping the original registry resolution in yarn.lock too.
  const range = spec.replace(/^npm:/, '');
  const patched = `${name}@patch:${name}@npm%3A${range}#optional!builtin<compat/${name}>`;
  return (
    entries.get(patched) ?? entries.get(`${name}@${spec}`) ?? entries.get(`${name}@npm:${spec}`)
  );
}

// Yarn adds a peer-context hash to installed locators but not to yarn.lock.
function yarnLocations(root: string) {
  const state = YAML.parse(
    readFileSync(path.join(root, 'node_modules/.yarn-state.yml'), 'utf8'),
  ) as Record<string, { locations?: string[] }>;
  const receipt = new Map<string, Set<string>>();
  for (const [key, entry] of Object.entries(state)) {
    if (!entry.locations) continue;
    const locator = key.replace(/@virtual:[a-f0-9]+#/u, '@');
    const locations = receipt.get(locator) ?? new Set<string>();
    for (const location of entry.locations) locations.add(location);
    receipt.set(locator, locations);
  }
  return receipt;
}

function yarnCheck(root: string, members: string[]): Check {
  const workspaces = new Set(members.map(member => realpathSync(member)));
  const { resolutions } = json(path.join(root, 'package.json')) as {
    resolutions?: Record<string, string>;
  };
  const text = readFileSync(path.join(root, 'yarn.lock'), 'utf8');
  if (text.includes('# yarn lockfile v1')) {
    const check = yarnClassicCheck(root, text, globalPins(resolutions));
    return dependency => (checkYarnWorkspace(dependency, workspaces) ? LEAF : check(dependency));
  }
  const lock = YAML.parse(text) as Record<string, YarnEntry>;
  const receipt = yarnLocations(root);
  const entries = new Map<string, YarnEntry>();
  for (const [keys, value] of Object.entries(lock)) {
    for (const key of keys.split(', ')) entries.set(key, value);
  }
  // Yarn keeps the requested child range on its parent but only writes the
  // overridden selector to the lock when the root pins a package by name.
  const selectors = Object.entries(resolutions ?? {});
  function resolve(dependency: Installed) {
    const { name, spec } = dependency;
    const range = spec.replace(/^npm:/, '');
    // Yarn applies the first matching selector in declaration order.
    const keys = new Set([name, `${name}@${range}`, `${name}@npm:${range}`]);
    const match = selectors.find(([key]) => keys.has(key));
    return yarnResolution(entries, withOverride(dependency, match?.[1]));
  }
  // Yarn locks optional builds for every platform. Keep checking any copy
  // Yarn recorded or Node could load, including an unexpected nested copy.
  function children(entry: YarnEntry, owner: Installed) {
    if (!entry.dependenciesMeta || !entry.dependencies) return entry.dependencies;
    const directory = realpathSync(owner.location);
    return Object.fromEntries(
      Object.entries(entry.dependencies).filter(([name, spec]) => {
        if (entry.dependenciesMeta?.[name]?.optional !== true || !validName(name)) return true;
        const child = resolve({ ...owner, name, spec, parent: entry.resolution });
        return (
          !child ||
          receipt.has(child.resolution) ||
          installedLocation(root, directory, name) !== undefined
        );
      }),
    );
  }
  return dependency => {
    const { name, location } = dependency;
    const entry = resolve(dependency);
    if (checkYarnWorkspace(dependency, workspaces)) {
      const target = path.relative(root, realpathSync(location)).split(path.sep).join('/') || '.';
      if (entry?.resolution !== `${name}@workspace:${target}`)
        throw new Error(`Unexpected Yarn workspace link for ${name}`);
      return LEAF;
    }
    const relative = path.relative(root, location).split(path.sep).join('/');
    if (!entry || !receipt.get(entry.resolution)?.has(relative)) {
      throw new Error(`Missing Yarn node-modules installation record for ${name}`);
    }
    requireVersion(dependency, entry.version, locatorName(entry.resolution));
    return { id: entry.resolution, manifest: { dependencies: children(entry, dependency) } };
  };
}

function checkYarnWorkspace(dependency: Installed, members: Set<string>): boolean {
  const target = realpathSync(dependency.location);
  if (!members.has(target)) return false;
  const range = dependency.spec.replace(/^workspace:/, '');
  const shorthand = ['workspace:*', 'workspace:^', 'workspace:~'].includes(dependency.spec);
  const compatible =
    shorthand || (dependency.version && semver.satisfies(dependency.version, range));
  if (dependency.name !== dependency.packageName || !compatible) {
    throw new Error(`Yarn workspace version does not match ${dependency.name}`);
  }
  return true;
}

function checker(
  root: string,
  runner: string,
  members: string[],
  digest: ReturnType<typeof createHash>,
): Check {
  if (runner === 'npm') return npmCheck(root, digest);
  if (runner === 'bun') return bunCheck(root, digest);
  if (runner === 'pnpm') return pnpmCheck(root);
  if (runner === 'yarn') return yarnCheck(root, members);
  throw new Error(`Cannot verify the ${runner} installation`);
}

function repair(root: string, runner: string): string {
  if (runner === 'yarn' && !existsSync(path.join(root, 'node_modules/.yarn-integrity'))) {
    const file = path.join(root, 'yarn.lock');
    if (readFileSafe(file)?.includes('__metadata')) return 'yarn install --immutable';
  }
  if (runner === 'bun' && !existsSync(path.join(root, 'bun.lock')))
    return 'bun install --save-text-lockfile --frozen-lockfile';
  return runner === 'npm' ? 'npm ci' : `${runner} install --frozen-lockfile`;
}

function dependencyFailure(checkout: string, runner: string, error: unknown): string {
  const detail = error instanceof Error ? error.message : String(error);
  if (error instanceof DependencyRepairError) {
    return `Cannot verify test dependencies in ${checkout}. ${detail}`;
  }
  return `Cannot verify test dependencies. ${detail}. Restore the matching lockfile or provision a clean checkout. Run ${repair(checkout, runner)} in ${checkout} and retry.`;
}

// Follow the installed resolution from the real package directory, including isolated
// stores. A shared package can have several incoming edges. Check each and expand it once.
function verifyTree(
  root: string,
  runner: string,
  direct: Requirement[],
  check: Check,
  digest: ReturnType<typeof createHash>,
): void {
  const seen = new Set<string>();
  const queue = [...direct];
  const peers: Requirement[] = [];
  const verified = new Set<string>();
  const next = () => queue.pop() ?? peers.pop();
  for (let requirement = next(); requirement; requirement = next()) {
    const dependency = installed(root, requirement);
    digest.update(JSON.stringify(dependency));
    const directory = realpathSync(dependency.location);
    // Bun can satisfy an indirect peer with a parent's nested version.
    // Check the actual provider first, then verify any auto-installed peers.
    if (requirement.parent && requirement.group === 'peerDependencies' && verified.has(directory))
      continue;
    const children = check(dependency);
    verified.add(directory);
    if (!children.manifest) continue;
    const key = JSON.stringify([directory, children.id]);
    if (seen.has(key)) continue;
    seen.add(key);
    for (const child of requirements(root, directory, runner, children)) {
      if (child.group === 'peerDependencies') peers.push(child);
      else queue.push(child);
    }
  }
}

function unsupportedYarn(directory: string, runner: string): boolean {
  return (
    runner === 'yarn' &&
    existsSync(path.join(directory, '.pnp.cjs')) &&
    !existsSync(path.join(directory, 'node_modules/.yarn-state.yml'))
  );
}

// A delegated folder can be a workspace or one of its members. Use the owning
// installation's manager and lockfile, including in the suggested repair.
function installationGroups(root: string, javascript: PlanEntry[], delegated: string[]) {
  const projects = new Map(javascript.map(entry => [entry.cwd, entry.runner]));
  for (const directory of delegated) projects.set(directory, detectPackageManager(directory));

  const workspaces = new Map<string, Set<string>>();
  function workspace(directory: string): Set<string> {
    const cached = workspaces.get(directory);
    if (cached) return cached;
    const declared =
      getWorkspacePatterns(directory).length > 0 ||
      existsSync(path.join(directory, 'pnpm-workspace.yaml'));
    const members = new Set<string>(declared ? javascriptProjects(directory).directories : []);
    workspaces.set(directory, members);
    return members;
  }

  function installationRoot(directory: string): string {
    // Check explicit sibling projects without searching their ancestors for workspaces.
    const relative = path.relative(root, directory);
    if (path.isAbsolute(relative) || relative.split(path.sep)[0] === '..') return directory;
    for (let current = directory; ; current = path.dirname(current)) {
      if (workspace(current).has(directory)) return current;
      if (current === root || current === path.dirname(current)) return directory;
    }
  }

  const installations = new Map<string, { runner: string; members: string[] }>();
  for (const [directory, runner] of projects) {
    const owner = installationRoot(directory);
    if (installations.has(owner)) continue;
    const members = workspace(owner);
    installations.set(owner, {
      runner: owner === directory ? runner : detectPackageManager(owner),
      members: members.size > 0 ? [...members] : [owner],
    });
  }
  return installations;
}

/** The root test may delegate to members omitted from the executable plan. Check them too. */
export function checkTestDependencies(
  root: string,
  plan: PlanEntry[],
  delegated: string[] = [],
): { key: string } | { error: string } | undefined {
  const javascript = plan.filter(entry => entry.language === 'javascript' && entry.available);
  if (javascript.length === 0) return undefined;
  const digest = createHash('sha256');
  const groups = installationGroups(root, javascript, delegated);
  for (const [checkout, { runner, members }] of groups) {
    try {
      // Resolve direct and indirect packages against the same physical root, even via a symlink.
      const directory = realpathSync(checkout);
      const paths = members.map(member => path.resolve(directory, path.relative(checkout, member)));
      const required = paths.flatMap(member => requirements(directory, member, runner));
      if (required.length === 0) continue;
      if (unsupportedYarn(directory, runner)) {
        return {
          error:
            "Cannot verify test dependencies in Yarn Plug'n'Play. Use a clean checkout with YARN_NODE_LINKER=node-modules yarn install --immutable and run verification with that linker.",
        };
      }
      verifyTree(directory, runner, required, checker(directory, runner, paths, digest), digest);
    } catch (error) {
      return { error: dependencyFailure(checkout, runner, error) };
    }
  }
  return { key: digest.digest('hex') };
}
