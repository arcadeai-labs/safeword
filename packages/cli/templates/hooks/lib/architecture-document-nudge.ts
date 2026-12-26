// Safeword: non-blocking ARCHITECTURE.md staleness nudge at the done-gate (AXRC4D,
// GitHub #559). When a ticket moved the project's top-level architecture shape —
// top-level workspace packages or top-level source modules (`src/<unit>`, `cmd/<unit>`,
// `internal/<unit>`, `pkg/<unit>`) were added or removed relative to the branch base —
// and the human-authored `ARCHITECTURE.md` (or configured `paths.architecture`) exists
// and was not already updated on the branch, surface a one-line advisory to check
// `ARCHITECTURE.md` via `/audit`. Never blocks.

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import nodePath from 'node:path';

import { readConfiguredPathValue } from './namespace-root.js';

/** The default human-authored architecture narrative at the project root. */
const ARCHITECTURE_MD = 'ARCHITECTURE.md';

const WORKSPACE_CONTAINER_DIRS = new Set(['packages', 'apps', 'services', 'crates']);
const TOP_LEVEL_MODULE_ROOTS = new Set(['src', 'cmd', 'internal', 'pkg']);
const WORKSPACE_MANIFESTS = new Set(['package.json', 'Cargo.toml', 'pyproject.toml', 'go.mod']);

/**
 * The resolved architecture narrative location (ticket BY7RNR, GitHub #848).
 * Standalone copy of the CLI's `resolveArchitectureNarrative` in
 * `src/utils/configured-paths.ts`.
 */
export interface HookArchitectureNarrative {
  /** Absolute path of the narrative target. Existence is NOT guaranteed. */
  absolutePath: string;
  /** Human-facing name: the as-written config value, or `ARCHITECTURE.md`. */
  displayPath: string;
}

export function resolveArchitectureNarrative(projectDir: string): HookArchitectureNarrative {
  const configured = readConfiguredPathValue(projectDir, 'architecture');
  if (configured !== undefined) {
    return {
      absolutePath: nodePath.isAbsolute(configured)
        ? configured
        : nodePath.join(projectDir, configured),
      displayPath: configured,
    };
  }
  return {
    absolutePath: nodePath.join(projectDir, ARCHITECTURE_MD),
    displayPath: ARCHITECTURE_MD,
  };
}

/** The one-line, non-blocking advisory surfaced at the done-gate when top-level structure moved. */
export function architectureDocumentNudgeText(narrativeDisplayPath: string): string {
  return (
    `Architecture narrative (${narrativeDisplayPath}) may be stale: this branch added or removed ` +
    'top-level packages or source modules. ' +
    `${narrativeDisplayPath} is human-owned and was not touched — run \`/audit\` to ` +
    'verify its boundaries, invariants, and referenced paths. ' +
    'Advisory only; nothing is blocked.'
  );
}

/**
 * Extract sorted unique top-level structural unit identifiers from repo-relative file paths:
 * - Workspace packages: `packages/<name>`, `apps/<name>`, `services/<name>`, `crates/<name>`
 *   when carrying a manifest or nested source
 * - Top-level modules: `src/<unit>`, `cmd/<unit>`, `internal/<unit>`, `pkg/<unit>`, or
 *   `packages/<pkg>/src/<unit>`
 */
export function extractStructuralUnits(filePaths: readonly string[]): string[] {
  const units = new Set<string>();
  for (const rawPath of filePaths) {
    const normalized = rawPath.replaceAll('\\', '/').replace(/^\.\//u, '').trim();
    if (normalized === '') continue;
    const segments = normalized.split('/').filter(Boolean);
    const [first, second, third, fourth] = segments;
    if (!first || !second) continue;

    if (WORKSPACE_CONTAINER_DIRS.has(first)) {
      if (
        third !== undefined &&
        (WORKSPACE_MANIFESTS.has(third) || TOP_LEVEL_MODULE_ROOTS.has(third))
      ) {
        units.add(`${first}/${second}`);
      }
      if (third !== undefined && TOP_LEVEL_MODULE_ROOTS.has(third) && fourth !== undefined) {
        units.add(`${first}/${second}/${third}/${stripExtension(fourth)}`);
      }
      continue;
    }

    if (TOP_LEVEL_MODULE_ROOTS.has(first)) {
      units.add(`${first}/${stripExtension(second)}`);
    }
  }
  return [...units].toSorted();
}

function stripExtension(segment: string): string {
  const dot = segment.indexOf('.');
  return dot > 0 ? segment.slice(0, dot) : segment;
}

export interface ArchitectureDocumentNudgeInputs {
  /** Whether the resolved narrative (configured or root fallback) exists on disk. */
  narrativeExists: boolean;
  /** Human-facing name of the resolved narrative, for the advisory text. */
  narrativeDisplayPath: string;
  /** Whether the narrative itself was already modified on this branch. */
  narrativeTouchedInDiff?: boolean;
  /** Sorted structural units at the branch base. */
  baseUnits: readonly string[];
  /** Sorted structural units in the current working tree. */
  currentUnits: readonly string[];
}

export function architectureDocumentNudge(inputs: ArchitectureDocumentNudgeInputs): string | null {
  if (!inputs.narrativeExists) return null;
  if (inputs.narrativeTouchedInDiff) return null;
  if (
    inputs.baseUnits.length === inputs.currentUnits.length &&
    inputs.baseUnits.every((unit, index) => unit === inputs.currentUnits[index])
  ) {
    return null;
  }
  return architectureDocumentNudgeText(inputs.narrativeDisplayPath);
}

function runGit(cwd: string, args: string[]): string | undefined {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return undefined;
  }
}

export function architectureDocumentNudgeForProject(projectDir: string): string | null {
  const narrative = resolveArchitectureNarrative(projectDir);
  if (!existsSync(narrative.absolutePath)) return null;

  const baseRef = resolveBaseRef(projectDir);
  if (baseRef === undefined) return null;

  const baseTree = runGit(projectDir, ['ls-tree', '-r', '--name-only', baseRef]);
  const currentFiles = runGit(projectDir, [
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
  ]);
  if (baseTree === undefined || currentFiles === undefined) return null;

  // Exclude deleted tracked files that still sit in the index before staging `git rm`.
  const deleted = new Set(
    (runGit(projectDir, ['ls-files', '--deleted']) ?? '')
      .split(/\r?\n/u)
      .map(line => line.trim())
      .filter(Boolean),
  );
  const liveCurrentFiles = currentFiles
    .split(/\r?\n/u)
    .map(line => line.trim())
    .filter(line => line !== '' && !deleted.has(line));

  const relativeNarrative = nodePath
    .relative(projectDir, narrative.absolutePath)
    .replaceAll('\\', '/');
  const diffFiles = (runGit(projectDir, ['diff', '--name-only', baseRef]) ?? '')
    .split(/\r?\n/u)
    .map(line => line.trim())
    .filter(Boolean);
  const narrativeTouchedInDiff =
    !relativeNarrative.startsWith('..') &&
    diffFiles.some(
      changed => changed === relativeNarrative || changed.startsWith(`${relativeNarrative}/`),
    );

  return architectureDocumentNudge({
    narrativeExists: true,
    narrativeDisplayPath: narrative.displayPath,
    narrativeTouchedInDiff,
    baseUnits: extractStructuralUnits(baseTree.split(/\r?\n/u)),
    currentUnits: extractStructuralUnits(liveCurrentFiles),
  });
}

function resolveBaseRef(cwd: string): string | undefined {
  const upstream = runGit(cwd, [
    'rev-parse',
    '--abbrev-ref',
    '--symbolic-full-name',
    '@{u}',
  ])?.trim();
  const candidate =
    upstream && upstream !== ''
      ? upstream
      : runGit(cwd, ['rev-parse', '--verify', '--quiet', 'origin/main'])?.trim()
        ? 'origin/main'
        : runGit(cwd, ['rev-parse', '--verify', '--quiet', 'main'])?.trim()
          ? 'main'
          : undefined;
  if (candidate === undefined) return undefined;
  const mergeBase = runGit(cwd, ['merge-base', 'HEAD', candidate])?.trim();
  return mergeBase === '' ? undefined : mergeBase;
}
