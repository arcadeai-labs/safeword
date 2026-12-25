import { cpSync } from 'node:fs';
import path from 'node:path';

import { buildCandidate, candidateDirectory } from '../../scripts/lib/plugin-candidate.js';
import { codexAsset } from './codex-candidate.js';
import { enrollProject } from './project-enrollment.js';

// Vitest shares one directory across its forks. Cucumber owns one per process.
export const candidatePlugin = buildCandidate(
  process.env.SAFEWORD_TEST_CANDIDATES ?? candidateDirectory(),
);

/** A native hook only runs for a project that selected the profile plugin. */
export function prepareClaudeCandidate(project: string, plugin: string) {
  enrollProject(project, 'claude');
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
