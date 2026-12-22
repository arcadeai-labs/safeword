#!/usr/bin/env bun
// Safeword: Lint configuration sync check (SessionStart)
// Warns if ESLint or Prettier configs are missing or out of sync

import { existsSync, readdirSync } from 'node:fs';
import nodePath from 'node:path';

import {
  detectAlternativeFormatter,
  detectEslintConfig,
  detectPrettierConfig,
  shouldWarnMissingEslint,
  shouldWarnMissingPrettier,
} from './lib/lint-config.ts';
import { BIOME_CONFIG_FILES, resolveHostToolchain } from './lib/host-toolchain.ts';
import { readSessionProjectDirectory } from './lib/project-directory.ts';

const projectDir = readSessionProjectDirectory();
const safewordDir = `${projectDir}/.safeword`;

// Not a safeword project, skip silently
if (!existsSync(safewordDir)) {
  process.exit(0);
}

const warnings: string[] = [];

// List the project directory once; the helpers below match each tool's exact
// supported config filenames and deliberately reject backup/disabled variants.
const entries = (() => {
  try {
    return readdirSync(projectDir);
  } catch {
    return [];
  }
})();

const ownsAlternativeFormatter = detectAlternativeFormatter(entries);
// Biome/ultracite lint through the host toolchain, so ESLint is the fallback
// for repos without one — not a requirement (#3792). Formatting and linting
// have separate owners: dprint/oxfmt/deno format only, and still want ESLint.
const hostLintConfig = BIOME_CONFIG_FILES.find(name => entries.includes(name));
const hostToolchain = hostLintConfig
  ? resolveHostToolchain(nodePath.join(projectDir, hostLintConfig), projectDir)
  : undefined;

if (hostToolchain?.kind === 'unavailable') {
  const owner = hostToolchain.owner === 'biome' ? 'Biome' : 'Ultracite';
  warnings.push(
    `${owner} config found, but no project-local executable is available - install project dependencies`,
  );
} else if (hostToolchain?.kind === 'outside-root') {
  warnings.push('Biome config resolves outside the project root, so safeword will not run it');
}

// ESLint and Prettier are JavaScript/TypeScript tooling. Only report their
// setup warnings when the worktree declares a Node project at its root;
// language-only worktrees (for example Go services) should stay quiet.
const pkgJsonFile = Bun.file(`${projectDir}/package.json`);
if (await pkgJsonFile.exists()) {
  let pkgJson: PackageManifest | undefined;
  try {
    pkgJson = (await pkgJsonFile.json()) as PackageManifest;
  } catch (error) {
    if (process.env.DEBUG) console.error('[session-lint-check] package.json parse error:', error);
  }

  const manifest = pkgJson ?? {};
  const workspacePackages = Array.isArray(manifest.workspaces)
    ? manifest.workspaces
    : manifest.workspaces?.packages;
  const workspaceRoot =
    (Array.isArray(workspacePackages) && workspacePackages.length > 0) ||
    entries.includes('pnpm-workspace.yaml');

  // Workspace manifests can be orchestration-only. Explicit root tooling
  // still needs setup when a different linter or formatter is also present.
  const hasEslint = declaresDependency(manifest, 'eslint');
  const hasPrettier = declaresDependency(manifest, 'prettier');
  const hasInlinePrettierConfig = manifest.prettier !== undefined;
  const explicitEslint =
    hasEslint || detectEslintConfig(entries) || invokesTool(manifest, 'eslint');
  const explicitPrettier =
    hasPrettier ||
    hasInlinePrettierConfig ||
    detectPrettierConfig(entries) ||
    invokesTool(manifest, 'prettier');
  const checkEslint = explicitEslint || (!workspaceRoot && hostLintConfig === undefined);
  const checkPrettier = explicitPrettier || (!workspaceRoot && !ownsAlternativeFormatter);

  if (checkEslint && shouldWarnMissingEslint(entries, explicitEslint)) {
    warnings.push("ESLint config not found - run 'bun run lint' may fail");
  }
  if (
    checkPrettier &&
    !hasInlinePrettierConfig &&
    shouldWarnMissingPrettier(entries, explicitPrettier)
  ) {
    warnings.push('Prettier config not found - formatting may be inconsistent');
  }
  if (pkgJson && checkEslint && !hasEslint) {
    warnings.push("ESLint not in package.json - run 'bun add -D eslint'");
  }
  if (pkgJson && checkPrettier && !hasPrettier) {
    warnings.push("Prettier not in package.json - run 'bun add -D prettier'");
  }
}

interface PackageManifest {
  workspaces?: unknown[] | { packages?: unknown[] };
  prettier?: unknown;
  dependencies?: Record<string, unknown>;
  devDependencies?: Record<string, unknown>;
  peerDependencies?: Record<string, unknown>;
  optionalDependencies?: Record<string, unknown>;
  scripts?: Record<string, unknown>;
}

function declaresDependency(manifest: PackageManifest, tool: string): boolean {
  return [
    manifest.dependencies,
    manifest.devDependencies,
    manifest.peerDependencies,
    manifest.optionalDependencies,
  ].some(dependencies => dependencies != null && Object.hasOwn(dependencies, tool));
}

function invokesTool(manifest: PackageManifest, tool: string): boolean {
  return Object.values(manifest.scripts ?? {}).some(
    script => typeof script === 'string' && script.split(/[\s;&|]+/u).includes(tool),
  );
}

// Output warnings if any
if (warnings.length > 0) {
  console.log(
    "Heads-up: your code-style tools aren't fully set up, so safeword's automatic checks may not run:",
  );
  for (const warning of warnings) {
    console.log(`  ⚠️  ${warning}`);
  }
}
