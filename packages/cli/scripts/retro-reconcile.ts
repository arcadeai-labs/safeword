/**
 * Maintainer-only daily GitHub issue reconcile sweep (G19QG7 / 4KP67A).
 *
 * Invoked by `.github/workflows/retro-reconcile.yml`
 * (`bun packages/cli/scripts/retro-reconcile.ts`). Reads open `retro`-labeled
 * issues on `arcadeai-labs/safeword`, normalizes their newest provenance to a
 * code-state date, and flags `possibly-resolved` issues without closing them.
 */

import process from 'node:process';

import { createReconcileTransport, resolveGitHubToken } from '../src/retro/github-rest.js';
import { reconcile, type ReconcileTracker } from '../src/retro/reconcile.js';
import { error, info, success } from '../src/utils/output.js';

export interface ReconcileCliDependencies {
  /** Injectable sweep transport; defaults to the REST reconcile transport. */
  tracker?: ReconcileTracker;
}

export type RetroReconcileExecution =
  | { readonly ok: true; readonly result: Awaited<ReturnType<typeof reconcile>> }
  | { readonly ok: false; readonly reason: string };

export async function executeRetroReconcile(
  dependencies: ReconcileCliDependencies = {},
): Promise<RetroReconcileExecution> {
  const tracker = dependencies.tracker ?? createReconcileTransport(resolveGitHubToken());
  if (!tracker) return { ok: false, reason: 'no GitHub access; nothing swept' };

  const result = await reconcile(tracker);
  const totalFailure =
    result.failed.length > 0 && result.flagged.length === 0 && result.skipped.length === 0;
  if (totalFailure) return { ok: false, reason: 'every evaluated issue failed; nothing swept' };
  return { ok: true, result };
}

export async function retroReconcileCommand(
  dependencies: ReconcileCliDependencies = {},
): Promise<void> {
  const execution = await executeRetroReconcile(dependencies);
  if (!execution.ok) {
    error(`retro-reconcile: ${execution.reason}.`);
    process.exitCode = 1;
    return;
  }

  const { result } = execution;
  info(
    `reconcile: ${result.flagged.length} flagged possibly-resolved, ${result.skipped.length} skipped, ${result.deferred.length} deferred to a later run, ${result.failed.length} failed`,
  );
  success('reconcile complete');
}

if (import.meta.main) {
  await retroReconcileCommand();
}
