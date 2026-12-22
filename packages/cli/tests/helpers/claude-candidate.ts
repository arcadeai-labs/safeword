import path from 'node:path';

import { buildCandidate, candidateDirectory } from '../../scripts/lib/claude-candidate.js';

// Vitest shares one directory across its forks. Cucumber owns one per process.
export const candidatePlugin = buildCandidate(
  process.env.SAFEWORD_TEST_CANDIDATES ?? candidateDirectory(),
);

/** Resolve mixed lists of repository paths without reading the last release as PR evidence. */
export function testAsset(relative: string): string {
  return relative.startsWith('plugin/')
    ? path.join(candidatePlugin, relative.slice('plugin/'.length))
    : path.resolve(import.meta.dirname, '../../../..', relative);
}
