import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import nodePath from 'node:path';

type RequireFunction = ReturnType<typeof createRequire>;

const requireFromHere = createRequire(import.meta.url);
const hereDirectory = import.meta.dirname;

function unwrapEsmDefault(loaded: unknown): unknown {
  if (
    loaded !== null &&
    typeof loaded === 'object' &&
    'default' in loaded &&
    loaded.default !== undefined &&
    loaded.default !== null &&
    !('configs' in loaded || 'rules' in loaded || 'flatConfigs' in loaded)
  ) {
    return loaded.default;
  }
  return loaded;
}

function resolveExportCondition(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (value === null || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  for (const key of ['import', 'default', 'node', 'require']) {
    const candidate = resolveExportCondition(record[key]);
    if (candidate !== undefined) return candidate;
  }
  return undefined;
}

function findPackageManifestPath(
  packageName: string,
  req: RequireFunction,
  startDirectory: string,
): string | undefined {
  try {
    return req.resolve(`${packageName}/package.json`);
  } catch {
    // Some packages omit `./package.json` from `exports`; walk node_modules ancestors.
  }
  let current = nodePath.resolve(startDirectory);
  for (;;) {
    const candidate = nodePath.join(current, 'node_modules', packageName, 'package.json');
    if (existsSync(candidate)) return candidate;
    const parent = nodePath.dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

function resolveImportOnlyEntry(
  packageName: string,
  req: RequireFunction,
  startDirectory: string,
): string | undefined {
  const manifestPath = findPackageManifestPath(packageName, req, startDirectory);
  if (manifestPath === undefined) return undefined;
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      exports?: unknown;
      module?: string;
      main?: string;
    };
    const rootExport =
      manifest.exports !== null &&
      typeof manifest.exports === 'object' &&
      '.' in (manifest.exports as Record<string, unknown>)
        ? (manifest.exports as Record<string, unknown>)['.']
        : manifest.exports;
    const relativeEntry = resolveExportCondition(rootExport) ?? manifest.module ?? manifest.main;
    return typeof relativeEntry === 'string'
      ? nodePath.resolve(nodePath.dirname(manifestPath), relativeEntry)
      : undefined;
  } catch {
    return undefined;
  }
}

function tryRequireFromContext(
  packageName: string,
  req: RequireFunction,
  startDirectory: string,
): unknown {
  try {
    return unwrapEsmDefault(req(packageName));
  } catch {
    const importEntry = resolveImportOnlyEntry(packageName, req, startDirectory);
    if (importEntry === undefined) return undefined;
    try {
      return unwrapEsmDefault(req(importEntry));
    } catch {
      return undefined;
    }
  }
}

/**
 * Load an optional ESLint plugin from the user's project first, then from
 * safeword's own install context. Supports both CJS/dual packages and ESM-only
 * packages whose `exports["."]` only defines an `"import"` condition (via
 * Node >=22.12 / Bun synchronous `require(esm)` on the resolved entry file).
 */
export function optionalRequire(packageName: string): unknown {
  const cwd = process.cwd();
  const requireFromCwd = createRequire(nodePath.join(cwd, '__placeholder__.js'));
  const fromCwd = tryRequireFromContext(packageName, requireFromCwd, cwd);
  if (fromCwd !== undefined) return fromCwd;
  return tryRequireFromContext(packageName, requireFromHere, hereDirectory);
}

export function hasOptionalDependency(packageName: string): boolean {
  return optionalRequire(packageName) !== undefined;
}
