import path from 'node:path';

import { buildCandidate, candidateDirectory } from '../../scripts/lib/plugin-candidate.js';
import { codexAsset } from './codex-candidate.js';

// Vitest shares one directory across its forks. Cucumber owns one per process.
export const candidatePlugin = buildCandidate(
  process.env.SAFEWORD_TEST_CANDIDATES ?? candidateDirectory(),
);

/** Resolve mixed lists of repository paths without reading the last release as PR evidence. */
export function testAsset(relative: string): string {
  if (relative.startsWith('packages/cli/codex-plugin/'))
    return codexAsset(relative.slice('packages/cli/codex-plugin/'.length));
  return relative.startsWith('plugin/')
    ? path.join(candidatePlugin, relative.slice('plugin/'.length))
    : path.resolve(import.meta.dirname, '../../../..', relative);
}
