import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readRetroRecords, resolveRetrosPath } from '../../templates/hooks/lib/self-report.js';
import { testCliPath, TIMEOUT_SYNC } from '../helpers.js';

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
      env: { ...process.env, CLAUDE_PROJECT_DIR: directory, ...extraEnvironment },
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
    expect(JSON.parse(record2.stdout).data.record.agent).toBe('grok-build');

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
});
