import path from 'node:path';

import { buildCodexCandidate, candidateDirectory } from '../../scripts/lib/plugin-candidate.js';

const directory = process.env.SAFEWORD_TEST_CANDIDATES ?? candidateDirectory();

/** Share a complete source build across Vitest forks, or for the lifetime of a BDD process. */
export function codexAsset(...segments: string[]): string {
  return path.join(buildCodexCandidate(directory), ...segments);
}
