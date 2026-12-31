import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { describe, expect, it } from 'vitest';

import { createTemporaryDirectory, runCli } from '../helpers.js';

describe('configured public-command wiring', () => {
  it('records, lists, and clears local retro findings with zero network effects', async () => {
    const directory = createTemporaryDirectory();
    mkdirSync(nodePath.join(directory, '.safeword'), { recursive: true });

    const recorded = await runCli(
      [
        'retro',
        'record',
        '--type',
        'rough-edge',
        '--component',
        'hooks/stop-quality.ts',
        '--summary',
        'Coverage gate message omits file and number',
        '--evidence',
        'safeword project verify after an edit that drops coverage',
        '--json',
        '--no-input',
        '--cwd',
        directory,
      ],
      { cwd: directory },
    );

    expect(recorded.exitCode, recorded.stdout).toBe(0);
    expect(recorded.stderr).toBe('');
    expect(JSON.parse(recorded.stdout)).toMatchObject({
      state: 'changed',
      changed: true,
      effects: {
        files: [{ kind: 'create', target: '.safeword/retros.jsonl' }],
        network: [],
      },
      data: {
        command: 'retro record',
        record: {
          type: 'rough-edge',
          component: 'hooks/stop-quality.ts',
          occurrences: 1,
        },
      },
    });
    const ledger = nodePath.join(directory, '.safeword/retros.jsonl');
    expect(existsSync(ledger)).toBe(true);
    expect(readFileSync(ledger, 'utf8')).toContain('Coverage gate message omits file and number');

    const listed = await runCli(['retro', 'list', '--json', '--no-input', '--cwd', directory], {
      cwd: directory,
    });
    expect(listed.exitCode).toBe(0);
    expect(JSON.parse(listed.stdout)).toMatchObject({
      state: 'healthy',
      changed: false,
      effects: { network: [] },
      data: { command: 'retro list', total: 1 },
    });

    const cleared = await runCli(['retro', 'clear', '--json', '--no-input', '--cwd', directory], {
      cwd: directory,
    });
    expect(cleared.exitCode).toBe(0);
    expect(JSON.parse(cleared.stdout)).toMatchObject({
      state: 'changed',
      changed: true,
      data: { command: 'retro clear', cleared: true },
    });
    expect(existsSync(ledger)).toBe(false);
  });
});
