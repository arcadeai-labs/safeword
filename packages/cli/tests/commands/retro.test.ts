import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { findCommandDefinition } from '../../src/cli-protocol/catalog.js';
import { runCli as runInProcessCli } from '../../src/cli-protocol/program.js';
import * as syncConfigModule from '../../src/commands/sync-config.js';
import { readRetroRecords, resolveRetrosPath } from '../../templates/hooks/lib/self-report.js';
import { testCliPath, TIMEOUT_SYNC } from '../helpers.js';

/** This process's environment without the agent session the tests may be running inside. */
function hostlessEnvironment(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/^(?:CLAUDE|CODEX|CURSOR|GROK|ANTIGRAVITY|OPENCODE|SAFEWORD_AGENT)/u.test(key),
    ),
  );
}

describe('safeword retro local CLI commands', () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(nodePath.join(tmpdir(), 'sw-retro-cmd-'));
    mkdirSync(nodePath.join(directory, '.safeword'), { recursive: true });
    spawnSync('git', ['init', '-q'], { cwd: directory });
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  function runCli(args: string[], extraEnvironment: Record<string, string> = {}) {
    return spawnSync('node', [testCliPath, ...args], {
      cwd: directory,
      env: { ...hostlessEnvironment(), CLAUDE_PROJECT_DIR: directory, ...extraEnvironment },
      encoding: 'utf8',
      timeout: TIMEOUT_SYNC,
    });
  }

  it('records, deduplicates, lists, and clears local findings with zero network effects', () => {
    const record1 = runCli(
      [
        'retro',
        'record',
        '--json',
        '--type',
        'rough-edge',
        '--component',
        'pre-tool-quality',
        '--summary',
        'Scenario gate blocked a typo fix',
        '--evidence',
        'User asked to fix README typo directly',
      ],
      { ANTIGRAVITY_CONVERSATION_ID: 'agy-123' },
    );
    expect(record1.status, record1.stderr).toBe(0);
    const parsed1 = JSON.parse(record1.stdout);
    expect(parsed1.state).toBe('changed');
    expect(parsed1.effects.network).toEqual([]);
    expect(parsed1.data.record).toMatchObject({
      occurrences: 1,
      type: 'rough-edge',
      source: 'agent',
      agent: 'antigravity',
      component: 'pre-tool-quality',
    });

    const record2 = runCli(
      [
        'retro',
        'record',
        '--json',
        '--type',
        'rough-edge',
        '--component',
        'pre-tool-quality',
        '--summary',
        'Scenario gate blocked a typo fix',
      ],
      { GROK_PLUGIN_ROOT: '/tmp/.grok/plugins/safeword-cursor' },
    );
    expect(record2.status, record2.stderr).toBe(0);
    expect(JSON.parse(record2.stdout).data.record.occurrences).toBe(2);
    expect(JSON.parse(record2.stdout).data.record.agent).toBe('grok');

    const listed = runCli(['retro', 'list']);
    expect(listed.status).toBe(0);
    expect(listed.stdout).toContain('2x pre-tool-quality: Scenario gate blocked a typo fix');

    const cleared = runCli(['retro', 'clear', '--json']);
    expect(cleared.status).toBe(0);
    expect(JSON.parse(cleared.stdout).data.cleared).toBe(true);
    expect(readRetroRecords(directory)).toEqual([]);

    const alreadyAbsent = runCli(['retro', 'clear', '--json']);
    expect(alreadyAbsent.status).toBe(0);
    expect(JSON.parse(alreadyAbsent.stdout)).toMatchObject({
      ok: true,
      state: 'healthy',
      changed: false,
      data: { cleared: false },
    });
  });

  it('returns a retryable failure instead of healthy when clearing an existing ledger is blocked by contention', () => {
    const seeded = runCli([
      'retro',
      'record',
      '--json',
      '--type',
      'bug',
      '--component',
      'stop-quality',
      '--summary',
      'Still present under lock contention',
    ]);
    expect(seeded.status).toBe(0);

    const ledgerPath = resolveRetrosPath(directory);
    const lockPath = `${ledgerPath}.lock`;
    mkdirSync(lockPath, { mode: 0o700 });
    writeFileSync(
      nodePath.join(lockPath, `owner-${String(process.pid)}-held`),
      `${String(process.pid)}\n`,
      { mode: 0o600 },
    );
    try {
      const blocked = runCli(['retro', 'clear', '--json']);
      expect(blocked.status).toBe(1);
      expect(JSON.parse(blocked.stdout)).toMatchObject({
        ok: false,
        state: 'failed',
        changed: false,
        errors: [{ code: 'RETRO_CLEAR_FAILED', retryable: true }],
        data: { cleared: false },
      });
      expect(readRetroRecords(directory)).toHaveLength(1);
    } finally {
      rmSync(lockPath, { recursive: true, force: true });
    }
  });

  it('rejects invalid finding types without mutating the local ledger', () => {
    const badType = runCli([
      'retro',
      'record',
      '--json',
      '--type',
      'not-a-type',
      '--component',
      'retro',
      '--summary',
      'Invalid type',
    ]);
    expect(badType.status).toBe(1);
    expect(readRetroRecords(directory)).toEqual([]);
  });

  it('automatically records sanitized cli_gap findings for unknown commands and options while preserving CLI failure outputs', () => {
    const unknownTop = runCli(['definitely-not-a-command'], {
      ANTIGRAVITY_CONVERSATION_ID: 'agy-gap-1',
    });
    expect(unknownTop.status).toBe(1);
    expect(unknownTop.stderr).toContain('definitely-not-a-command');

    const unknownSubcommand = runCli(['retro', 'missing-subcommand', '--json'], {
      CODEX_THREAD_ID: 'codex-gap-1',
    });
    expect(unknownSubcommand.status).toBe(1);
    expect(JSON.parse(unknownSubcommand.stdout)).toMatchObject({
      ok: false,
      state: 'failed',
      changed: false,
      errors: [{ code: 'CLI_ARGUMENT_INVALID', retryable: false }],
    });

    const unknownOption = runCli([
      'retro',
      'list',
      '--json',
      '--unrecognized-flag=attachedFlagSecret999',
    ]);
    expect(unknownOption.status).toBe(1);
    expect(JSON.parse(unknownOption.stdout)).toMatchObject({
      ok: false,
      state: 'failed',
      errors: [{ code: 'CLI_ARGUMENT_INVALID', retryable: false }],
    });

    const unknownUrlCommand = runCli(['https://admin:cliGapUrlSecret999@example.invalid']);
    expect(unknownUrlCommand.status).toBe(1);

    const attachedPositionalWithUnknownOption = runCli([
      'opaque=privatePositionalSecret999',
      '--unrecognized-flag=attachedFlagSecret999',
    ]);
    expect(attachedPositionalWithUnknownOption.status).toBe(1);

    const records = readRetroRecords(directory);
    expect(records).toHaveLength(5);
    expect(records).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: 'auto',
          type: 'gap',
          agent: 'antigravity',
          component: 'cli',
          summary: "Unknown CLI command 'definitely-not-a-command'",
          occurrences: 1,
        }),
        expect.objectContaining({
          source: 'auto',
          type: 'gap',
          agent: 'codex',
          component: 'cli:retro',
          summary: "Unknown CLI command 'missing-subcommand' in safeword retro",
          occurrences: 1,
        }),
        expect.objectContaining({
          source: 'auto',
          type: 'gap',
          component: 'cli:retro',
          summary: "Unknown CLI option '--unrecognized-flag' in safeword retro",
          occurrences: 1,
        }),
        expect.objectContaining({
          source: 'auto',
          type: 'gap',
          component: 'cli',
          summary: "Unknown CLI command 'https://[REDACTED]@example.invalid'",
          occurrences: 1,
        }),
        expect.objectContaining({
          source: 'auto',
          type: 'gap',
          component: 'cli:opaque=[REDACTED]',
          summary: "Unknown CLI option '--unrecognized-flag' in safeword opaque=[REDACTED]",
          occurrences: 1,
        }),
      ]),
    );

    const rawLedger = readFileSync(resolveRetrosPath(directory), 'utf8');
    expect(rawLedger).not.toContain('attachedFlagSecret999');
    expect(rawLedger).not.toContain('cliGapUrlSecret999');
    expect(rawLedger).not.toContain('privatePositionalSecret999');
  });

  it('captures unexpected exceptions thrown inside runCli for both internal and catalog commands and tolerates partial ledger timestamps', async () => {
    // 1. Real subprocess crash in an internal command registered on program (`runCli` catch branch).
    const crashedHook = spawnSync('node', [testCliPath, 'hook', 'scenario-handoff'], {
      cwd: directory,
      env: {
        ...hostlessEnvironment(),
        CLAUDE_PROJECT_DIR: directory,
        ANTIGRAVITY_CONVERSATION_ID: 'agy-crash-1',
      },
      input: '{malformed-json',
      encoding: 'utf8',
      timeout: TIMEOUT_SYNC,
    });
    expect(crashedHook.status).toBe(1);

    // 2. Unexpected exception thrown by a public catalog command handler (`executeDefinition` catch branch).
    const definition = findCommandDefinition('capabilities');
    const originalHandler = Object.getOwnPropertyDescriptor(definition, 'handler');
    Object.defineProperty(definition, 'handler', {
      configurable: true,
      value: () => Promise.reject(new TypeError('unexpected capabilities crash')),
    });
    const stdoutChunks: string[] = [];
    const stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(chunk => {
      stdoutChunks.push(String(chunk));
      return true;
    });
    const previousExitCode = process.exitCode;
    try {
      await runInProcessCli(['node', 'safeword', 'capabilities', '--json', '--cwd', directory]);
      expect(process.exitCode).toBe(1);
      expect(JSON.parse(stdoutChunks.join(''))).toMatchObject({
        ok: false,
        state: 'failed',
        errors: [{ code: 'COMMAND_EXECUTION_FAILED', retryable: false }],
      });
    } finally {
      stdoutSpy.mockRestore();
      process.exitCode = previousExitCode;
      if (originalHandler) Object.defineProperty(definition, 'handler', originalHandler);
    }

    const records = readRetroRecords(directory);
    expect(records).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: 'auto',
          type: 'bug',
          agent: 'antigravity',
          component: 'cli:hook',
          summary: 'Uncaught SyntaxError in safeword hook',
        }),
        expect.objectContaining({
          source: 'auto',
          type: 'bug',
          component: 'cli:capabilities',
          summary: 'Uncaught TypeError in safeword capabilities',
        }),
      ]),
    );

    // 3. Partial ledger rows missing timestamps must still fold and list cleanly without crashing.
    const ledgerPath = resolveRetrosPath(directory);
    const partialRows = [
      JSON.stringify({ id: 'partial-a', type: 'gap', component: 'cli', summary: 'Partial row A' }),
      JSON.stringify({ id: 'partial-b', type: 'gap', component: 'cli', summary: 'Partial row B' }),
    ].join('\n');
    writeFileSync(ledgerPath, `${readFileSync(ledgerPath, 'utf8')}${partialRows}\n`, 'utf8');
    const listed = runCli(['retro', 'list', '--json']);
    expect(listed.status, listed.stderr).toBe(0);
    expect(JSON.parse(listed.stdout).data.total).toBe(4);
  });

  it('captures unexpected runtime defects caught by the safeword install setup failure boundary while preserving partial-effect reporting', async () => {
    const installDirectory = mkdtempSync(nodePath.join(tmpdir(), 'sw-install-crash-'));
    try {
      spawnSync('git', ['init', '-q'], { cwd: installDirectory });
      mkdirSync(nodePath.join(installDirectory, 'src'), { recursive: true });
      writeFileSync(
        nodePath.join(installDirectory, 'package.json'),
        JSON.stringify({ name: 'install-crash-fixture', version: '0.1.0', private: true }),
      );
      writeFileSync(nodePath.join(installDirectory, 'src', 'index.ts'), 'export const ok = 1;\n');

      const architectureSpy = vi
        .spyOn(syncConfigModule, 'buildArchitecture')
        .mockImplementation(() => {
          throw new TypeError('unexpected configureArchitecture defect');
        });
      const stdoutChunks: string[] = [];
      const stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(chunk => {
        stdoutChunks.push(String(chunk));
        return true;
      });
      const previousExitCode = process.exitCode;
      try {
        await runInProcessCli([
          'node',
          'safeword',
          'install',
          '--agents=none',
          '--offline',
          '--json',
          '--cwd',
          installDirectory,
        ]);
        expect(process.exitCode).toBe(1);
        const installResult = JSON.parse(stdoutChunks.join(''));
        expect(installResult).toMatchObject({
          ok: false,
          state: 'failed',
          changed: true,
          errors: [
            {
              code: 'SETUP_FAILED',
              message: 'unexpected configureArchitecture defect',
              retryable: true,
            },
          ],
        });
        expect(installResult.effects.files.length).toBeGreaterThan(0);
      } finally {
        architectureSpy.mockRestore();
        stdoutSpy.mockRestore();
        process.exitCode = previousExitCode;
      }

      expect(readRetroRecords(installDirectory)).toEqual([
        expect.objectContaining({
          source: 'auto',
          type: 'bug',
          component: 'cli:install',
          summary: 'Uncaught TypeError in safeword install',
          occurrences: 1,
        }),
      ]);
    } finally {
      rmSync(installDirectory, { recursive: true, force: true });
    }
  });
});
