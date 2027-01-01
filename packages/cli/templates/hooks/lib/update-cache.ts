/** Registry metadata shared across projects in the user cache. */
export interface UpdateCache {
  latestVersion?: string;
  /** Unix ms timestamp of when `latestVersion` was published to npm (from registry `time[version]`). */
  publishedAt?: number;
  /** Unix ms timestamp of the most recent successful registry poll. */
  checkedAt?: number;
}

/** Default release-age cooldown — mirrors pnpm v11's `minimumReleaseAge` default of 1 day. */
export const RELEASE_AGE_COOLDOWN_MS = 24 * 60 * 60 * 1000;

// Only announce patch and minor releases after the cooldown has elapsed.
export type ReleaseAgeStatus =
  { state: 'unknown' } | { state: 'cooling'; remainingHours: number } | { state: 'ready' };

/**
 * Decide whether `publishedAt` is past the cooldown window.
 *
 * Pure function — takes `now` explicitly so tests don't need to mock Date.
 *
 * @param publishedAt Unix ms when the version was published. `undefined` → `unknown`.
 * @param now Unix ms current time.
 * @param cooldownMs Window in ms during which a fresh version is held back.
 *                   Defaults to {@link RELEASE_AGE_COOLDOWN_MS}.
 */
export function releaseAgeStatus(
  publishedAt: number | undefined,
  now: number,
  cooldownMs: number = RELEASE_AGE_COOLDOWN_MS,
): ReleaseAgeStatus {
  if (publishedAt === undefined) return { state: 'unknown' };
  const ageMs = now - publishedAt;
  if (ageMs >= cooldownMs) return { state: 'ready' };
  const remainingMs = cooldownMs - ageMs;
  const remainingHours = Math.ceil(remainingMs / (60 * 60 * 1000));
  return { state: 'cooling', remainingHours };
}
