/**
 * In-session 2x+ gate-bounce local retro capture vs cross-session persistent counters.
 * `recordFailure` captures a local `rough-edge` entry when the same gate pattern blocks
 * 2x+ within one session (once per session/pattern episode), while single blocks across
 * separate sessions increment only `failure-counts.json` without emitting a false
 * "Repeated gate block in one session" retro entry.
 */

import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  ESCALATION_THRESHOLD,
  readCounters,
  readSessionState,
  recordFailure,
} from '../../templates/hooks/lib/quality-state.js';
import { readReports } from '../../templates/hooks/lib/self-report.js';

describe('gate-bounce local retro capture (recordFailure)', () => {
  let projectDirectory: string;

  beforeEach(() => {
    projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'sw-gate-esc-'));
    mkdirSync(nodePath.join(projectDirectory, '.project'), { recursive: true });
    mkdirSync(nodePath.join(projectDirectory, '.safeword'), { recursive: true });
  });

  afterEach(() => {
    rmSync(projectDirectory, { recursive: true, force: true });
  });

  it('captures a rough-edge on the 2nd block in the same session and bounds 3x+ in that session to one episode', () => {
    recordFailure(projectDirectory, 's1', 'loc');
    expect(readReports(projectDirectory)).toHaveLength(0);

    recordFailure(projectDirectory, 's1', 'loc');
    const afterSecondBounce = readReports(projectDirectory);
    expect(afterSecondBounce).toHaveLength(1);
    expect(afterSecondBounce[0]).toMatchObject({
      source: 'auto',
      type: 'rough-edge',
      component: 'quality-gate',
      summary: 'Repeated gate block in one session: loc',
      occurrences: 1,
    });

    // Additional bounces of the same pattern in s1 do not spam extra occurrences.
    recordFailure(projectDirectory, 's1', 'loc');
    expect(readReports(projectDirectory)[0]?.occurrences).toBe(1);

    // A second session also bouncing 2x+ increments occurrences to 2.
    recordFailure(projectDirectory, 's2', 'loc');
    expect(readReports(projectDirectory)[0]?.occurrences).toBe(1);
    recordFailure(projectDirectory, 's2', 'loc');
    expect(readReports(projectDirectory)[0]?.occurrences).toBe(2);
  });

  it('does not emit an in-session gate-bounce retro record for single blocks across separate sessions', () => {
    for (let i = 1; i <= ESCALATION_THRESHOLD + 1; i++) {
      recordFailure(projectDirectory, `separate-${i}`, 'loc');
    }

    expect(readReports(projectDirectory)).toHaveLength(0);
    expect(readCounters(projectDirectory).loc?.count).toBe(ESCALATION_THRESHOLD + 1);
  });

  it('coordinates simultaneous multiprocess same-session and cross-session recordFailure calls', async () => {
    const moduleUrl = new URL('../../templates/hooks/lib/quality-state.ts', import.meta.url).href;
    const runConcurrentFailure = (sessionId: string) =>
      new Promise<void>((resolve, reject) => {
        const child = spawn(
          'bun',
          [
            '-e',
            `const { recordFailure } = await import(${JSON.stringify(moduleUrl)});
             recordFailure(process.env.TARGET_DIR, process.env.SESSION_ID, 'loc');`,
          ],
          {
            env: {
              ...process.env,
              TARGET_DIR: projectDirectory,
              SESSION_ID: sessionId,
            },
            stdio: 'ignore',
          },
        );
        child.on('error', reject);
        child.on('exit', code => {
          if (code === 0) resolve();
          else reject(new Error(`exit ${String(code)}`));
        });
      });

    // Two simultaneous blocks in s-pair must capture exactly 1 rough-edge and 1 counter increment.
    await Promise.all([runConcurrentFailure('s-pair'), runConcurrentFailure('s-pair')]);
    expect(readReports(projectDirectory)).toMatchObject([
      {
        type: 'rough-edge',
        component: 'quality-gate',
        summary: 'Repeated gate block in one session: loc',
        occurrences: 1,
      },
    ]);
    expect(readCounters(projectDirectory).loc?.count).toBe(1);
    expect(readSessionState(projectDirectory, 's-pair')).toMatchObject({
      incrementedPatterns: ['loc'],
      escalatedPatterns: ['loc'],
    });

    // Eight simultaneous blocks in s-burst must still emit only 1 episode and 1 counter increment.
    await Promise.all(Array.from({ length: 8 }, () => runConcurrentFailure('s-burst')));
    expect(readReports(projectDirectory)[0]?.occurrences).toBe(2);
    expect(readCounters(projectDirectory).loc?.count).toBe(2);

    // Six simultaneous single blocks across distinct sessions increment counters without escalating.
    await Promise.all(
      Array.from({ length: 6 }, (_, index) => runConcurrentFailure(`s-distinct-${String(index)}`)),
    );
    expect(readReports(projectDirectory)[0]?.occurrences).toBe(2);
    expect(readCounters(projectDirectory).loc?.count).toBe(8);
  });
});
