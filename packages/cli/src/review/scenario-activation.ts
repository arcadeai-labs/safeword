import { execFileSync } from 'node:child_process';

import { onlyRemovedWip } from '../utils/gherkin-feature.js';

// Git supplies candidate bytes, never authority. The caller still has to match
// the signed decision or the complete review fingerprint for this checkout.
export function beforeScenarioActivation(
  cwd: string,
  path: string,
  current: string,
): string | undefined {
  if (!path.endsWith('.feature')) return;
  const git = (...args: string[]) =>
    execFileSync('git', ['--no-optional-locks', '--literal-pathspecs', ...args], {
      cwd,
      encoding: 'utf8',
      stdio: 'pipe',
      timeout: 5000,
    });
  try {
    // The removal may still be in the working tree or already committed.
    const history = git('log', '-2', '--format=%H', '--', path).trim();
    if (!history) return;
    for (const revision of history.split('\n')) {
      const original = git('cat-file', 'blob', `${revision}:${path}`);
      if (onlyRemovedWip(original, current)) return original;
    }
  } catch {
    // Missing history or invalid Gherkin leaves the existing review stale.
  }
  return undefined;
}
