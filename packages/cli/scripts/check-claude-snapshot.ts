import { execFileSync } from 'node:child_process';
import path from 'node:path';

import { candidateEnvironment } from './lib/plugin-candidate.js';
import { snapshotMode } from './lib/plugin-snapshot.js';

const root = path.resolve(import.meta.dirname, '../../..');
const mode = snapshotMode(root, process.env.SAFEWORD_SNAPSHOT_BASE || 'HEAD');
const args = mode === 'candidate' ? ['--candidate'] : [];
console.log(`Checking Claude ${mode} against current sources.`);
execFileSync('bun', ['scripts/check-claude-plugin-release.ts', ...args], {
  cwd: path.join(root, 'packages/cli'),
  env: { ...process.env, ...candidateEnvironment(path.join(root, 'plugin')) },
  stdio: 'inherit',
});
