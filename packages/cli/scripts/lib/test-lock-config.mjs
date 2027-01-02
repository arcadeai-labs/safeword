import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { totalmem } from 'node:os';
import nodePath from 'node:path';
import process from 'node:process';

/** Keep focused feedback prompt; callers can explicitly opt into a longer wait. */
export const defaultMaximumLockWaitMilliseconds = 60_000;

/**
 * Exit code for "lock busy, no test was started" (sysexits EX_TEMPFAIL), so
 * unattended callers can tell contention apart from a failing test (#5311).
 */
export const lockBusyExitCode = 75;

export function resolveSafeIntegerEnvironmentVariable(name, fallback, minimum, allowZero = true) {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }

  const parsed = Number(raw);
  const isValid = Number.isSafeInteger(parsed) && (allowZero ? parsed >= 0 : parsed > 0);
  return isValid ? Math.max(parsed, minimum) : fallback;
}

// One full suite peaks near 3 GB, so overlapping suites can exhaust a small machine. The threshold
// is 15 GiB because a 16 GB machine reports slightly less than 16 GiB.
const minimumParallelMemoryBytes = 15 * 1024 ** 3;

/**
 * Default package test lock path. Only runs in the same checkout share a `dist/` build and package
 * snapshot, so each checkout gets its own lock (#28). Machines under 16 GB keep one shared lock, at
 * the path older checkouts use, so suites cannot pile up in memory. SAFEWORD_TEST_LOCK_DIR
 * overrides either choice.
 *
 * The native realpath also returns the on-disk letter case; the JS one keeps the caller's casing,
 * which would split one checkout across two locks on case-insensitive volumes.
 */
export function defaultLockDirectory(temporaryRoot, checkoutRoot, totalMemoryBytes = totalmem()) {
  const lockParent = nodePath.join(temporaryRoot, 'safeword-test-locks');
  if (totalMemoryBytes < minimumParallelMemoryBytes) {
    return nodePath.join(lockParent, 'safeword-package-test.lock');
  }
  const checkoutKey = createHash('sha256')
    .update(realpathSync.native(checkoutRoot))
    .digest('hex')
    .slice(0, 16);
  return nodePath.join(lockParent, `safeword-package-test-${checkoutKey}.lock`);
}
