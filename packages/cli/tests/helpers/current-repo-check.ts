import { spawnSync } from 'node:child_process';
import path from 'node:path';

import hostReleases from '../../src/lifecycle/host-releases.json' with { type: 'json' };
import snapshot from '../fixtures/host-contract/targets.json' with { type: 'json' };

// Keep the controller's ordered identities independent of the production host registry.
export const expectedPropagationLanes = snapshot.targets.flatMap(target =>
  target.runtimes.flatMap(runtime =>
    (target.delivery_variants ?? ['native']).map(
      delivery => `${target.agent}@${target.version}/${runtime}/${delivery}`,
    ),
  ),
);

// Independent accepted runtime/delivery population, not selected by the caller
// or inferred from the implementation's coverage rows.
export const expectedDeliveryLanes = [
  `antigravity:${hostReleases.antigravity.version}:CLI:native`,
  'claude:2.1.319:CLI:native',
  'codex:0.167.0:CLI:native',
  'cursor:2.0.25:CLI:native',
  'cursor:3.35.11:IDE:native',
  'cursor:3.35.11:IDE:project-hooks',
  `opencode:${hostReleases.opencode.version}:CLI:native`,
  `opencode:${hostReleases.opencode.version}:TUI:native`,
].toSorted((left, right) => left.localeCompare(right));

export function checkCurrentRepo() {
  return spawnSync('bun', ['packages/cli/scripts/check-host-contract.ts', '--json'], {
    cwd: path.resolve(import.meta.dirname, '../../../..'),
    encoding: 'utf8',
    timeout: 120_000,
    maxBuffer: 16 * 1024 * 1024,
  });
}
