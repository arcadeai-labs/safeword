import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { recordCliCrash } from '../src/self-report-capture.js';
import { readRetroRecords } from '../templates/hooks/lib/self-report.js';

describe('self-report-capture (CLI crash sensor)', () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(nodePath.join(tmpdir(), 'sw-cli-sensor-'));
    mkdirSync(nodePath.join(directory, '.safeword'), { recursive: true });
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('captures sanitized CLI crashes in configured projects only', () => {
    recordCliCrash(
      new TypeError('sensitive /Users/alice/token'),
      ['node', 'safeword', 'doctor'],
      directory,
    );

    const records = readRetroRecords(directory);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      source: 'auto',
      type: 'bug',
      component: 'cli:doctor',
    });
    expect(JSON.stringify(records[0])).not.toContain('/Users/alice/token');
  });

  it('honors selfReport.capture = false', () => {
    writeFileSync(
      nodePath.join(directory, '.safeword', 'config.json'),
      JSON.stringify({ selfReport: { capture: false } }),
    );
    recordCliCrash(new Error('ignored'), ['node', 'safeword', 'status'], directory);
    expect(readRetroRecords(directory)).toEqual([]);
  });
});
