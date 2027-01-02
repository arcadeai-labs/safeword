/* eslint-disable unicorn/no-null -- Codex plugin observations use null for an unreported version */

import type * as ChildProcess from 'node:child_process';
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { publicHandler } from '../../src/cli-protocol/public-handlers.js';
import {
  installCodexPlugin,
  observeCodexMigration,
  uninstallCodexPlugin,
} from '../../src/codex-plugin/operations.js';
import { observeLifecycleStatus } from '../../src/lifecycle/status.js';
import { SAFEWORD_SCHEMA } from '../../src/schema.js';
import { createTemporaryDirectory, initGitRepo, removeTemporaryDirectory } from '../helpers';
import { installFakeCodexRuntime } from '../helpers/fake-codex-runtime.js';

const { codexCalls, codexLimits, hung } = vi.hoisted(() => ({
  codexCalls: [] as string[],
  codexLimits: new Map<string, number | undefined>(),
  hung: { matches: (_invocation: string): boolean => false },
}));

// Real processes, shorter waits: record the limit each Codex call asks for, and cut the hung call's
// to a second. Without a limit it stays unlimited, so the fake Codex's own lifetime shows the hang.
vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal<typeof ChildProcess>();
  return {
    ...actual,
    spawnSync: (
      command: string,
      arguments_: string[],
      options: ChildProcess.SpawnSyncOptions = {},
    ) => {
      if (command !== 'codex') return actual.spawnSync(command, arguments_, options);
      const invocation = arguments_.join(' ');
      codexCalls.push(invocation);
      codexLimits.set(invocation, options.timeout);
      return actual.spawnSync(command, arguments_, {
        ...options,
        ...(options.timeout !== undefined && hung.matches(invocation) && { timeout: 1000 }),
      });
    },
  };
});

const HANG_SECONDS = 10;
const LIST = 'plugin list --json';
const CHECK_AGAIN = { command: 'safeword codex status', mutates: false, requiresHuman: false };
const REQUIRED_REF = SAFEWORD_SCHEMA.version.includes('-')
  ? `v${SAFEWORD_SCHEMA.version}`
  : 'stable';
const PROFILE_UNCERTAIN = {
  kind: 'update',
  target: 'Safeword Codex profile',
  operation: 'mutation-incomplete',
};
const MISSING = 'codex is required. Install it, then re-run this command.';

describe('when Codex does not respond', () => {
  let directory: string;
  let bin: string;
  let codexHome: string;

  beforeEach(() => {
    codexCalls.length = 0;
    codexLimits.clear();
    hung.matches = () => false;
    directory = createTemporaryDirectory();
    initGitRepo(directory);
    ({ bin, codexHome } = installFakeCodexRuntime(directory, {
      pluginEnabled: true,
      pluginInitiallyInstalled: true,
    }));
    vi.stubEnv('PATH', `${bin}${nodePath.delimiter}/usr/bin${nodePath.delimiter}/bin`);
    vi.stubEnv('CODEX_HOME', codexHome);
    vi.stubEnv('SAFEWORD_CODEX_LOG', nodePath.join(directory, 'codex.log'));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    removeTemporaryDirectory(directory);
  });

  /**
   * Hang on one Codex command, ignoring polite termination, and answer the others normally.
   * `answersFirst` lets the first call to that command through.
   */
  function hangOn(hungCommand: string, { answersFirst = false } = {}): void {
    const codex = nodePath.join(bin, 'codex');
    const working = nodePath.join(bin, 'working-codex');
    const answered = nodePath.join(directory, 'answered');
    if (!answersFirst) writeFileSync(answered, '');
    hung.matches = invocation => invocation === hungCommand && existsSync(answered);
    writeFileSync(working, readFileSync(codex));
    chmodSync(working, 0o755);
    writeFileSync(
      codex,
      `#!/bin/sh
if [ "$*" = '${hungCommand}' ] && [ ! -e '${answered}' ]; then
  : > '${answered}'
elif [ "$*" = '${hungCommand}' ]; then
  trap '' TERM
  sleep ${HANG_SECONDS}
  exit 0
fi
exec '${working}' "$@"
`,
    );
  }

  it('finishes status, says Codex did not respond, and still reports the project', async () => {
    hangOn(LIST);

    const started = Date.now();
    const result = await observeLifecycleStatus(directory, ['codex'], process.env, true);

    expect(Date.now() - started).toBeLessThan(HANG_SECONDS * 1000);
    expect(result.errors).toEqual([
      expect.objectContaining({
        code: 'PLUGIN_OBSERVATION_FAILED',
        message: expect.stringMatching(
          /Codex did not respond within \d+ seconds.*codex plugin list --json/u,
        ),
        retryable: true,
      }),
    ]);
    expect(result.errors[0]?.message).not.toMatch(/is required|Install it/u);
    expect(result.nextActions).toEqual([CHECK_AGAIN]);
    expect(result.data).toMatchObject({
      configured: false,
      surfaces: [{ name: 'project' }, { name: 'codex', state: 'failed' }],
    });
  });

  it('waits long enough for Codex to give up on its own 30-second network lookup', () => {
    observeCodexMigration(directory);

    expect(codexLimits.get(LIST)).toBeGreaterThan(30_000);
  });

  it('warns that a profile change may have happened, after a longer wait', () => {
    hangOn('plugin remove safeword@safeword --json');

    const plugin = { installed: true, enabled: true, version: null, observation: 'observed' };
    const result = uninstallCodexPlugin({ plugin });

    expect(result).toMatchObject({
      state: 'failed',
      changed: true,
      effects: { configuration: [PROFILE_UNCERTAIN] },
    });
    expect(result.errors[0]?.message).toMatch(
      /Codex did not respond within \d+ seconds.*may have changed/u,
    );
    expect(codexLimits.get('plugin remove safeword@safeword --json')).toBeGreaterThan(
      codexLimits.get(LIST) ?? Infinity,
    );
  });

  it('gives every installation change the longer wait and the lookups the shorter one', () => {
    installCodexPlugin({ cwd: directory, json: true });

    const readLimit = codexLimits.get(LIST);
    const changeLimit = codexLimits.get('plugin add safeword@safeword --json');
    expect(changeLimit).toBeGreaterThan(readLimit ?? Infinity);
    for (const [command, limit] of codexLimits) {
      const changes = / (?:add|remove|upgrade) /u.test(command);
      expect(limit, command).toBe(changes ? changeLimit : readLimit);
    }
  });

  it.each([
    ['refreshing', 'stable', 'plugin marketplace upgrade safeword --json'],
    ['removing', 'main', 'plugin marketplace remove safeword --json'],
    [
      'enrolling',
      'main',
      `plugin marketplace add arcadeai-labs/safeword --ref ${REQUIRED_REF} --sparse .agents/plugins --sparse packages/cli/codex-plugin --json`,
    ],
    [
      'restoring',
      'main',
      'plugin marketplace add https://github.com/arcadeai-labs/safeword.git --ref main --sparse .agents/plugins --sparse packages/cli/codex-plugin --json',
    ],
  ])(
    'reports a possible profile change when %s the marketplace stalls',
    async (action, ref, command) => {
      // Safeword restores the previous marketplace only after enrolling the new one fails.
      if (action === 'restoring') vi.stubEnv('SAFEWORD_FAIL_FIRST_MARKETPLACE_ADD', '1');
      writeFileSync(nodePath.join(codexHome, 'plugin-version'), '0.68.0');
      writeFileSync(
        nodePath.join(codexHome, 'config.toml'),
        `[marketplaces.safeword]\nsource = "https://github.com/arcadeai-labs/safeword.git"\nref = "${ref === 'stable' ? REQUIRED_REF : ref}"\n`,
      );
      hangOn(command);

      const result = await publicHandler('codex install')({
        cwd: directory,
        noInput: true,
        offline: false,
        options: {},
        operands: [],
      });

      expect(result).toMatchObject({
        state: 'failed',
        changed: true,
        effects: { configuration: [PROFILE_UNCERTAIN] },
        recovery: [{ command: 'safeword codex install' }],
        errors: [
          {
            code: 'PLUGIN_MARKETPLACE_UNKNOWN',
            message: expect.stringContaining('may have changed'),
          },
        ],
      });
      expect(codexCalls.at(-1)).toBe(command);
    },
  );

  it('explains the failure in the human migration report', () => {
    hangOn(LIST, { answersFirst: true });
    const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const exitCode = process.exitCode;
    let report: string;
    try {
      installCodexPlugin({ cwd: directory, reportMigrationState: true });
      report = output.mock.calls.map(([chunk]) => String(chunk)).join('');
    } finally {
      output.mockRestore();
      process.exitCode = exitCode;
    }

    expect(report).toMatch(/Codex did not respond within \d+ seconds/u);
    expect(report).toContain('Next: safeword codex status');
  });

  it('still says Codex is required when it is not installed', () => {
    rmSync(nodePath.join(bin, 'codex'));

    const result = observeCodexMigration(directory);

    expect(result.errors).toEqual([
      expect.objectContaining({ code: 'PLUGIN_OBSERVATION_FAILED', message: MISSING }),
    ]);
    expect(result.nextActions).toEqual([CHECK_AGAIN]);
  });

  it('still suggests migrating when Codex answers that the plugin is not installed', () => {
    writeFileSync(nodePath.join(codexHome, 'plugin-state'), 'absent');

    expect(observeCodexMigration(directory).nextActions).toEqual([
      { command: 'safeword codex migrate', mutates: true, requiresHuman: true },
    ]);
  });

  it('does not call Codex missing when it exists but cannot be run', () => {
    chmodSync(nodePath.join(bin, 'codex'), 0o644);

    const [error] = observeCodexMigration(directory).errors;

    expect(error?.message).toMatch(/codex could not be run/u);
    expect(error?.message).not.toContain(MISSING);
  });
});
