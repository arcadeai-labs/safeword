import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { buildCandidate, candidateDirectory } from '../../scripts/lib/plugin-candidate.js';
import { rememberProjectInstallAgents } from '../../src/packs/config.js';
import {
  SAFEWORD_ENROLLMENT_MARKER,
  SAFEWORD_ENROLLMENT_MARKER_CONTENT,
} from '../../src/utils/configured-paths.js';
import { codexAsset } from './codex-candidate.js';

// Vitest shares one directory across its forks. Cucumber owns one per process.
export const candidatePlugin = buildCandidate(
  process.env.SAFEWORD_TEST_CANDIDATES ?? candidateDirectory(),
);

/** A native hook only runs for a project that selected the profile plugin. */
export function prepareClaudeCandidate(project: string, plugin: string) {
  mkdirSync(path.join(project, '.safeword'), { recursive: true });
  writeFileSync(path.join(project, SAFEWORD_ENROLLMENT_MARKER), SAFEWORD_ENROLLMENT_MARKER_CONTENT);
  rememberProjectInstallAgents(project, 'claude');
  cpSync(candidatePlugin, plugin, { recursive: true });
}

/** Resolve mixed lists of repository paths without reading the last release as PR evidence. */
export function testAsset(relative: string): string {
  if (relative.startsWith('packages/cli/codex-plugin/'))
    return codexAsset(relative.slice('packages/cli/codex-plugin/'.length));
  return relative.startsWith('plugin/')
    ? path.join(candidatePlugin, relative.slice('plugin/'.length))
    : path.resolve(import.meta.dirname, '../../../..', relative);
}
