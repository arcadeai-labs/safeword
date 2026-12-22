/**
 * How far behind the live npm registry test installs resolve. Multi-package
 * releases go out one package at a time (typescript-eslint 8.77.0 took seven
 * minutes), and registry metadata lags behind that; a day clears both.
 */
export const REGISTRY_COOLDOWN_SECONDS = 24 * 60 * 60;

/** ISO date for npm's `before` config: the registry as of the cooldown ago. */
export function npmRegistryCutoff(now = Date.now()): string {
  return new Date(now - REGISTRY_COOLDOWN_SECONDS * 1000).toISOString();
}

/**
 * Arguments for a test's `bun install`. Bun has no environment variable for its
 * release-age gate, so each direct call passes the flag.
 */
export const TEST_BUN_INSTALL_ARGS = [
  'install',
  `--minimum-release-age=${REGISTRY_COOLDOWN_SECONDS}`,
] as const;
