import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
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

/**
 * Default lock path for one checkout. Only runs in the same checkout share a `dist/` build and
 * package snapshot, so other checkouts and worktrees get their own lock (#9870). Point every
 * checkout at one SAFEWORD_TEST_LOCK_DIR to serialize them machine-wide instead.
 *
 * The native realpath also returns the on-disk letter case; the JS one keeps the caller's casing,
 * which would split one checkout across two locks on case-insensitive volumes.
 */
export function defaultLockDirectory(temporaryRoot, checkoutRoot) {
  const checkoutKey = createHash('sha256')
    .update(realpathSync.native(checkoutRoot))
    .digest('hex')
    .slice(0, 16);
  return nodePath.join(
    temporaryRoot,
    'safeword-test-locks',
    `safeword-package-test-${checkoutKey}.lock`,
  );
}
