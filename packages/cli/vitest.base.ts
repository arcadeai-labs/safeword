import path from 'node:path';

import { defineConfig } from 'vitest/config';

import { candidateDirectory } from './scripts/lib/claude-candidate.ts';
import { codexHomeSandbox, hostProfileSandbox } from './tests/helpers/host-profile-sandbox.ts';
import { npmRegistryCutoff } from './tests/helpers/registry-cooldown.ts';

/**
 * Shared vitest settings for all test configs.
 * Import and merge via: mergeConfig(baseConfig, defineConfig({ ... }))
 */
export const baseConfig = defineConfig({
  test: {
    globals: true,
    environment: 'node',
    // Ensure the runtime binary directory is in PATH for child processes
    // (e.g. bunx, bun) so execSync calls in tests can find them.
    // Also force commit.gpgsign=false for every git invocation: tests create
    // throwaway repos in /tmp and must be hermetic — they must not inherit a
    // host that enforces commit signing (e.g. a managed env that signs via a
    // server), which otherwise fails every test `git commit` with a signing error.
    // CLAUDE_CONFIG_DIR: suites that run the real CLI end in
    // `claude plugin install`, which records the throwaway $TMPDIR project in
    // the developer's real ~/.claude plugin store and never removes it
    // (#4776). Sandboxing it here makes the leak impossible for every lane
    // instead of relying on each suite to remember.
    env: {
      SAFEWORD_TEST_CANDIDATES: candidateDirectory(),
      CLAUDE_CONFIG_DIR: hostProfileSandbox(),
      // CODEX_HOME for the same reason: `codex status` reads proof records whose
      // recorded_at a live Codex hook rewrites, which made machine-contract's
      // run-it-twice determinism check fail on the developer's own machine.
      CODEX_HOME: codexHomeSandbox(),
      PATH: `${path.dirname(process.execPath)}:${process.env.PATH}`,
      // Hooks spawned by tests resolve their test plan through this repo's CLI,
      // never by downloading a published safeword from npm mid-test (8VG20K).
      SAFEWORD_CLI: path.join(import.meta.dirname, 'src', 'cli.ts'),
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'commit.gpgsign',
      GIT_CONFIG_VALUE_0: 'false',
      // Every npm/npx a test spawns resolves the registry as it stood a day ago, so
      // a dependency published mid-run cannot fail resolution. `before` rather than
      // `min-release-age`: CI's Node 22 bundles npm 10, which predates the latter.
      npm_config_before: npmRegistryCutoff(),
    },
    // Hook timeout must contain the slowest *legitimate* hook: a `safeword setup`
    // spawned in a `beforeAll` via setupOrThrow, which does real work (git init,
    // scaffolding, tool detection, optional skills pull) and retries ONCE on a
    // wall-clock timeout under machine contention (issue #419). Worst case is
    // 2 × the 120s per-attempt setup timeout; 300s adds slack (= TIMEOUT_SETUP_HOOK).
    // Raising the DEFAULT — rather than a budget per beforeAll — means every
    // setup-in-beforeAll inherits the headroom with no per-hook override to forget
    // or mis-size. Suites doing MULTIPLE setups in one hook (bdd-lane) still set a
    // larger explicit budget. Was 30_000 — itself raised from 10s for afterEach
    // rmSync-with-retries cleanup, which still fits comfortably.
    hookTimeout: 300_000,
    pool: 'forks',
    // Leave CPU for plugin builds on Actions without overriding other packages' serial suites.
    maxWorkers: process.env.GITHUB_ACTIONS === 'true' ? 2 : 3,
  },
});
