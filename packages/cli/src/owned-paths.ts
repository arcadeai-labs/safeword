/**
 * Derive the set of top-level path prefixes and formatter ignore directories
 * that safeword manages, sourced from SAFEWORD_SCHEMA.
 */

import nodePath from 'node:path';

import type { JsonMergeDefinition, ProjectContext } from './packs/types.js';
import type { SafewordSchema } from './schema.js';
import { resolveNamespaceRoot } from './utils/configured-paths.js';

/**
 * Safeword-owned top-level directories a customer's OWN formatter must skip, so
 * safeword's files never churn in their diffs/CI (ticket EYRK34). Single source
 * for every formatter's ignore wiring — `.prettierignore`, Biome excludes, ruff
 * `extend-exclude`, etc. — so adding an owned dir updates all of them in one
 * place. Bare names (no trailing slash); each tool maps to its own syntax.
 *
 * Covers the two well-known namespace roots; a *custom* `paths.projectRoot` is
 * layered on at apply time via `safewordIgnoreDirectories(resolvedNamespaceDirectory(ctx))`
 * (issue #273), since this static list can't name an arbitrary root.
 *
 * `features/` and `steps/` are intentionally absent: the customer authors the
 * BDD feature files and step definitions there and wants them formatted. A drift
 * test asserts every entry here is a directory the schema actually manages.
 */
export const SAFEWORD_IGNORE_DIRS: readonly string[] = [
  '.safeword',
  '.claude',
  '.cursor',
  '.codex',
  '.agents',
  '.project',
  '.safeword-project',
];

/**
 * Safeword-owned dirs a formatter must skip, including a custom `paths.projectRoot`
 * (issue #273). `namespaceRootLabel` is the repo-relative resolved root from
 * `resolvedNamespaceDirectory`; undefined (default/legacy/repo-root) leaves the static
 * base list untouched.
 */
export function safewordIgnoreDirectories(namespaceRootLabel?: string): readonly string[] {
  return namespaceRootLabel !== undefined && !SAFEWORD_IGNORE_DIRS.includes(namespaceRootLabel)
    ? [...SAFEWORD_IGNORE_DIRS, namespaceRootLabel]
    : SAFEWORD_IGNORE_DIRS;
}

/**
 * The resolved namespace root as a repo-relative dir label, returned only when it
 * is a custom root the static lists don't already cover. Returns undefined for the
 * default `.project`/legacy `.safeword-project` roots, for `paths.projectRoot:'.'`
 * (the repo root — excluding or staging it would match the whole repo), and for any
 * root resolved OUTSIDE the repo ('../…' would leak nonsensical entries).
 */
export function resolvedNamespaceDirectory(ctx: ProjectContext): string | undefined {
  const label = resolvedNamespaceRootLabel(ctx);
  // Skip the repo root ('.'), the well-known roots (already in the static lists),
  // and any root resolved OUTSIDE the repo ('../…') — a traversal label would leak
  // nonsensical ignore/prefix entries that match nothing under the repo.
  if (
    label === '.' ||
    label === '..' ||
    label.startsWith('../') ||
    SAFEWORD_IGNORE_DIRS.includes(label)
  ) {
    return undefined;
  }
  return label;
}

/**
 * The repo-relative resolved namespace-root label — always concrete (`.project` by
 * default, the legacy or custom `paths.projectRoot` otherwise), unlike
 * {@link resolvedNamespaceDirectory} which suppresses the well-known roots. Used where a
 * managed file must name the actual root path (e.g. the `.gitattributes` ticket-index
 * entries, #566). Repo-root namespace (`.`) yields `.`, so callers prefix-join cleanly.
 */
export function resolvedNamespaceRootLabel(ctx: ProjectContext): string {
  const root = ctx.namespaceRoot ?? resolveNamespaceRoot(ctx.cwd);
  return (nodePath.relative(ctx.cwd, root) || '.').replaceAll(nodePath.sep, '/');
}

/**
 * The safeword-owned ignore directories for a context — the static base list plus
 * the resolved custom `paths.projectRoot` (issue #273). Composition used by the
 * formatter merges so the two-step resolution lives in one place.
 */
export function resolvedIgnoreDirectories(ctx: ProjectContext): readonly string[] {
  return safewordIgnoreDirectories(resolvedNamespaceDirectory(ctx));
}

/** Namespace directories whose authored contents survive Safeword uninstall. */
export function durableNamespaceDirectories(ctx: ProjectContext): readonly string[] {
  const custom = resolvedNamespaceDirectory(ctx);
  return custom === undefined
    ? ['.project', '.safeword-project']
    : ['.project', '.safeword-project', custom];
}

/**
 * Build a JSON-merge that adds safeword-owned dirs to a customer formatter's
 * string-array exclude/ignore field so the tool skips them (ticket EYRK34).
 * Resolved at apply time from `ctx`, so a custom `paths.projectRoot` is excluded
 * too (issue #273); `skipIfMissing` → only ever touches a config the customer has.
 *
 * `globForDir` controls the per-dir glob and defaults to the bare trailing-globstar
 * form used by dprint (`excludes`) and oxfmt (`ignorePatterns`). markdownlint-cli2
 * (`ignores`) overrides it with a leading-globstar form so the glob also matches
 * the absolute paths lint-staged passes (ticket #262).
 */
export function dirGlobExcludeMerge(
  field: string,
  globForDirectory: (dir: string) => string = dir => `${dir}/**`,
): JsonMergeDefinition {
  return {
    keys: [field],
    skipIfMissing: true,
    merge: (existing, ctx) => {
      const safewordGlobs = resolvedIgnoreDirectories(ctx).map(dir => globForDirectory(dir));
      const current = Array.isArray(existing[field]) ? (existing[field] as string[]) : [];
      const merged = [...current];
      for (const glob of safewordGlobs) {
        if (!merged.includes(glob)) merged.push(glob);
      }
      return { ...existing, [field]: merged };
    },
    unmerge: (existing, ctx) => {
      const safewordGlobs = new Set(
        resolvedIgnoreDirectories(ctx).map(dir => globForDirectory(dir)),
      );
      const durableGlobs = new Set(
        durableNamespaceDirectories(ctx).map(dir => globForDirectory(dir)),
      );
      const current = Array.isArray(existing[field]) ? (existing[field] as string[]) : [];
      const cleaned = current.filter(entry => !safewordGlobs.has(entry) || durableGlobs.has(entry));
      // Drop the field without a dynamic `delete` or unused binding, re-adding it
      // only when entries remain.
      const rest = Object.fromEntries(Object.entries(existing).filter(([key]) => key !== field));
      return cleaned.length > 0 ? { ...rest, [field]: cleaned } : rest;
    },
  };
}

export function computeSafewordPathPrefixes(schema: SafewordSchema): readonly string[] {
  const allPaths = [
    ...Object.keys(schema.ownedFiles),
    ...Object.keys(schema.managedFiles),
    ...Object.keys(schema.jsonMerges),
    ...Object.keys(schema.textPatches),
  ];

  const prefixes = new Set<string>();
  for (const path of allPaths) {
    const slashIndex = path.indexOf('/');
    prefixes.add(slashIndex === -1 ? path : path.slice(0, slashIndex + 1));
  }

  return [...prefixes].toSorted((a, b) => a.localeCompare(b));
}
