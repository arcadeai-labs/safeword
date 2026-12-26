import { existsSync } from 'node:fs';
import nodePath from 'node:path';

import { schemaForClaudeDelivery } from '../claude-plugin/delivery-schema.js';
import { schemaForCodexDelivery } from '../codex-plugin/delivery-schema.js';
import { legacyCodexEventIsViable } from '../codex-plugin/legacy-authority.js';
import { generateOwnedPathsModule, resolvedNamespaceDirectory } from '../owned-paths.js';
import {
  filterSchemaPaths,
  isCursorProjectPath,
  isSharedAgentRuntimePath,
  SAFEWORD_SCHEMA,
  type SafewordSchema,
  schemaForProjectSurfaces,
  schemaForSharedAgentRuntime,
} from '../schema.js';
import { REMOTE_WORKFLOW_PATH } from '../test-execution/remote-workflow-state.js';
import { PROJECT_HANDBOOK_PATH, PROJECT_VERSION_PATH } from '../utils/configured-paths.js';

function isLegacyClaudePath(path: string): boolean {
  return path === '.claude' || path.startsWith('.claude/');
}

function withSelectedOwnedPaths(schema: SafewordSchema): SafewordSchema {
  const path = '.safeword/hooks/lib/owned-paths.ts';
  if (schema.ownedFiles[path] === undefined) return schema;
  // Hooks must recognize every Safeword-owned project path, including a
  // previously selected Cursor delivery that the current plan is removing.
  const ownershipSchema = schemaForProjectSurfaces(SAFEWORD_SCHEMA, ['core', 'cursor']);
  return {
    ...schema,
    ownedFiles: {
      ...schema.ownedFiles,
      [path]: {
        generator: ctx =>
          generateOwnedPathsModule(ownershipSchema, resolvedNamespaceDirectory(ctx)),
      },
    },
  };
}

function hasLegacyClaudeDelivery(schema: SafewordSchema): boolean {
  return [...Object.keys(schema.ownedFiles), ...Object.keys(schema.jsonMerges)].some(path =>
    isLegacyClaudePath(path),
  );
}

function selectedDeliverySchema(
  schema: SafewordSchema,
  selected: ReadonlySet<string>,
): SafewordSchema {
  return selected.has('claude')
    ? schema
    : filterSchemaPaths(schema, path => !isLegacyClaudePath(path));
}

function selectedProjectSurfaces(selected: ReadonlySet<string>): ('core' | 'cursor')[] {
  return ['core', ...(selected.has('cursor') ? (['cursor'] as const) : [])];
}

function sharedRuntimeNeeded(selected: ReadonlySet<string>, legacyClaudeActive: boolean): boolean {
  return selected.has('cursor') || legacyClaudeActive;
}

function preserveSharedProjectSchema(
  schema: SafewordSchema,
  keepPath: (path: string) => boolean = () => false,
): SafewordSchema {
  return {
    ...filterSchemaPaths(schema, keepPath),
    deprecatedPackages: [],
    packages: { base: [], conditional: {} },
  };
}

function retainedHostUninstallSchema(
  schema: SafewordSchema,
  selected: ReadonlySet<string>,
  legacyClaudeInstalled: boolean,
  remainingNativeProfile: boolean,
): SafewordSchema | undefined {
  const remainingLegacyClaude = legacyClaudeInstalled && !selected.has('claude');
  if (!remainingNativeProfile && !remainingLegacyClaude) return undefined;
  // Retain shared enrollment, configuration, and dependencies. Only remove the
  // selected host's payload; native profiles do not need shared executables.
  return preserveSharedProjectSchema(schema, path => {
    if (isSharedAgentRuntimePath(path)) return selected.has('cursor') && !remainingLegacyClaude;
    return (
      (selected.has('cursor') && isCursorProjectPath(path)) ||
      (selected.has('claude') && isLegacyClaudePath(path))
    );
  });
}

/**
 * Only project-delivered hosts read the project's handbook copy and version file:
 * Cursor rules and hooks, and legacy Claude or Codex project hooks. Native plugins
 * ship their own handbook and version and never fall back to these.
 */
function projectDeliveryActive(
  cwd: string,
  selected: ReadonlySet<string>,
  legacyClaudeInstalled: boolean,
): boolean {
  return (
    selected.has('cursor') ||
    legacyClaudeInstalled ||
    legacyCodexEventIsViable(cwd, 'session-start')
  );
}

/** Retire the handbook copy and version file where nothing reads them, so neither goes stale. */
function withoutUnreadProjectFiles(cwd: string, schema: SafewordSchema): SafewordSchema {
  // An installed cloud test workflow reads the version file to pick its Safeword.
  const versionRead = existsSync(nodePath.join(cwd, REMOTE_WORKFLOW_PATH));
  const unread = [PROJECT_HANDBOOK_PATH, ...(versionRead ? [] : [PROJECT_VERSION_PATH])];
  return {
    ...schema,
    ownedFiles: Object.fromEntries(
      Object.entries(schema.ownedFiles).filter(([path]) => !unread.includes(path)),
    ),
    deprecatedFiles: [...schema.deprecatedFiles, ...unread],
  };
}

export function projectLifecycleSchema(
  cwd: string,
  agents: readonly string[],
  operation: 'check' | 'install' | 'uninstall' = 'check',
  remainingNativeProfile = false,
): SafewordSchema {
  if (operation === 'uninstall' && agents.length === 0) {
    // Project-only removal must not claim host files just because their names
    // match a former integration's templates.
    return withSelectedOwnedPaths(schemaForProjectSurfaces(SAFEWORD_SCHEMA, ['core']));
  }
  const claudeDeliverySchema = schemaForClaudeDelivery(cwd);
  const selected = new Set(agents);
  const legacyClaudeInstalled = hasLegacyClaudeDelivery(claudeDeliverySchema);
  const legacyClaudeActive = selected.has('claude') && legacyClaudeInstalled;
  const selectedSchema = selectedDeliverySchema(claudeDeliverySchema, selected);
  const deliverySchema = schemaForCodexDelivery(cwd, selectedSchema);
  const surfaceSchema = schemaForProjectSurfaces(deliverySchema, selectedProjectSurfaces(selected));
  if (operation === 'uninstall') {
    const retained = retainedHostUninstallSchema(
      surfaceSchema,
      selected,
      legacyClaudeInstalled,
      remainingNativeProfile,
    );
    if (retained !== undefined) return retained;
  }
  // Native Codex, Claude, and OpenCode distributions own their executable
  // workflow assets. Cursor is the only selected host whose declared authority
  // remains project-delivered; an observed legacy Claude install keeps its
  // runtime until the migration proves replacement.
  const lifecycleSchema = withSelectedOwnedPaths(
    schemaForSharedAgentRuntime(surfaceSchema, sharedRuntimeNeeded(selected, legacyClaudeActive)),
  );
  return operation === 'uninstall' || projectDeliveryActive(cwd, selected, legacyClaudeInstalled)
    ? lifecycleSchema
    : withoutUnreadProjectFiles(cwd, lifecycleSchema);
}
