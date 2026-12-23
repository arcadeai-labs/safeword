import type { SpawnSyncReturns } from 'node:child_process';

/**
 * The error that should count against a finished `spawnSync` child.
 *
 * A child may exit before reading its stdin. Node then reports EPIPE from writing the input
 * (Bun does not), even though the child ran to completion. Once the child has an exit status,
 * that status is the verdict, so the pipe error is dropped. A child killed by a signal has no
 * status and keeps its error.
 */
export function spawnFailureError(
  result: Pick<SpawnSyncReturns<unknown>, 'error' | 'status'>,
): Error | undefined {
  const code = (result.error as NodeJS.ErrnoException | undefined)?.code;
  return code === 'EPIPE' && result.status !== null ? undefined : result.error;
}
