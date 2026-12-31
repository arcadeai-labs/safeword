import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  buildRetroFrictionNudge,
  captureGateEscalation,
  captureSkipOverride,
  clearRetroRecords,
  detectAgent,
  MAX_RETRO_LEDGER_BYTES,
  readRetroConfig,
  readRetroRecords,
  recordRetroEntry,
  resolveRetrosPath,
  retroFingerprint,
  sanitizeInternalStack,
} from '../../templates/hooks/lib/self-report.js';

describe('unified local retro ledger (hooks/lib/self-report.ts)', () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(nodePath.join(tmpdir(), 'sw-local-retro-'));
    mkdirSync(nodePath.join(directory, '.safeword'), { recursive: true });
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('detects all 6 supported agent hosts including Antigravity and Grok Build', () => {
    expect(detectAgent({ ANTIGRAVITY_CONVERSATION_ID: 'conv-1' })).toBe('antigravity');
    expect(detectAgent({ SAFEWORD_AGENT_RUNTIME: 'antigravity' })).toBe('antigravity');
    expect(detectAgent({ GROK_PLUGIN_ROOT: '/Users/dev/.grok/plugins/safeword-cursor' })).toBe(
      'grok-build',
    );
    expect(
      detectAgent({
        SAFEWORD_AGENT_RUNTIME: 'cursor',
        CURSOR_PLUGIN_ROOT: '/Users/dev/.grok/plugins/safeword-cursor',
      }),
    ).toBe('grok-build');
    expect(detectAgent({ CLAUDE_SESSION_ID: 'claude-1' })).toBe('claude');
    expect(detectAgent({ CODEX_THREAD_ID: 'codex-1' })).toBe('codex');
    expect(detectAgent({ SAFEWORD_AGENT_RUNTIME: 'opencode' })).toBe('opencode');
    expect(detectAgent({}, { conversation_id: 'cursor-1' })).toBe('cursor');
    expect(detectAgent({})).toBe('unknown');
  });

  it('defaults qualitative retro nudges off (opt-in) while keeping auto capture on', () => {
    expect(readRetroConfig(directory)).toEqual({ capture: true, retro: false });
    expect(buildRetroFrictionNudge(directory)).toBeUndefined();

    writeFileSync(
      nodePath.join(directory, '.safeword', 'config.json'),
      JSON.stringify({ retro: true }),
    );
    expect(readRetroConfig(directory)).toEqual({ capture: true, retro: true });
    expect(buildRetroFrictionNudge(directory)).toContain('safeword retro record');
  });

  it('deduplicates repeated findings by fingerprint and increments occurrences', () => {
    recordRetroEntry(directory, {
      source: 'auto',
      type: 'rough-edge',
      component: 'quality-gate',
      summary: 'Repeated gate block in one session: loc',
      agent: 'antigravity',
    });
    recordRetroEntry(directory, {
      source: 'auto',
      type: 'rough-edge',
      component: 'quality-gate',
      summary: 'Repeated gate block in one session:   LOC ',
      agent: 'grok-build',
      evidence: '1250 uncommitted lines',
    });

    const records = readRetroRecords(directory);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      occurrences: 2,
      type: 'rough-edge',
      component: 'quality-gate',
      agent: 'grok-build',
      evidence: '1250 uncommitted lines',
    });

    expect(clearRetroRecords(directory)).toBe(true);
    expect(readRetroRecords(directory)).toEqual([]);
  });

  it('shares one ledger across linked git worktrees via git-common-dir', () => {
    expect(spawnSync('git', ['init', '-q'], { cwd: directory }).status).toBe(0);
    expect(resolveRetrosPath(directory)).toBe(
      nodePath.join(directory, '.git', 'safeword', 'retros.jsonl'),
    );

    captureGateEscalation(directory, 'session-1', 'tdd-red');
    captureSkipOverride(directory, 'dimensions.md', 'single boolean flag');

    const records = readRetroRecords(directory);
    expect(records).toHaveLength(2);
    expect(records.map(row => row.component)).toEqual(['quality-gate', 'dimensions.md']);
  });

  it('isolates nested non-git Safeword projects from an unconfigured ancestor git repository', () => {
    expect(spawnSync('git', ['init', '-q'], { cwd: directory }).status).toBe(0);
    rmSync(nodePath.join(directory, '.safeword'), { recursive: true, force: true });

    const childA = nodePath.join(directory, 'sandbox', 'app-a');
    const childB = nodePath.join(directory, 'sandbox', 'app-b');
    mkdirSync(nodePath.join(childA, '.safeword'), { recursive: true });
    mkdirSync(nodePath.join(childB, '.safeword'), { recursive: true });

    expect(resolveRetrosPath(childA)).toBe(nodePath.join(childA, '.safeword', 'retros.jsonl'));
    expect(resolveRetrosPath(childB)).toBe(nodePath.join(childB, '.safeword', 'retros.jsonl'));
  });

  it('keeps normalization idempotent at slice boundaries and matches retroFingerprint to record.id', () => {
    const boundaryComponent = `${'a'.repeat(79)} b`;
    const boundarySummary = `${'x'.repeat(239)} tail`;

    const first = recordRetroEntry(directory, {
      source: 'agent',
      type: 'bug',
      component: boundaryComponent,
      summary: boundarySummary,
    });
    expect(first).toBeDefined();
    if (!first) throw new Error('expected first record');
    expect(first.id).toBe(retroFingerprint('bug', boundaryComponent, boundarySummary));
    expect(first.component.endsWith(' ')).toBe(false);
    expect(first.summary.endsWith(' ')).toBe(false);

    const second = recordRetroEntry(directory, {
      source: 'agent',
      type: 'bug',
      component: first.component,
      summary: first.summary,
    });
    expect(second).toMatchObject({ id: first.id, occurrences: 2 });
  });

  it('preserves every write and occurrence count across concurrent processes', async () => {
    expect(spawnSync('git', ['init', '-q'], { cwd: directory }).status).toBe(0);
    const workerScript = nodePath.join(directory, 'concurrent-writer.ts');
    const modulePath = nodePath.resolve(
      import.meta.dirname,
      '../../templates/hooks/lib/self-report.ts',
    );
    writeFileSync(
      workerScript,
      `import { recordRetroEntry } from ${JSON.stringify(modulePath)};
const [target, worker] = process.argv.slice(2);
for (let index = 0; index < 10; index += 1) {
  recordRetroEntry(target, {
    source: 'auto',
    type: 'rough-edge',
    component: 'shared-gate',
    summary: 'Concurrent escalation',
  });
  recordRetroEntry(target, {
    source: 'agent',
    type: 'gap',
    component: \`worker-\${worker}\`,
    summary: \`Distinct-\${worker}-\${index}\`,
  });
}
`,
      'utf8',
    );

    const workers = 6;
    await Promise.all(
      Array.from(
        { length: workers },
        (_, index) =>
          new Promise<void>((resolve, reject) => {
            const child = spawn('bun', [workerScript, directory, String(index)], {
              stdio: 'ignore',
            });
            child.on('error', reject);
            child.on('exit', code => {
              if (code === 0) resolve();
              else reject(new Error(`exit ${String(code)}`));
            });
          }),
      ),
    );

    const records = readRetroRecords(directory);
    expect(records.find(row => row.component === 'shared-gate')?.occurrences).toBe(workers * 10);
    expect(records.filter(row => row.component.startsWith('worker-'))).toHaveLength(workers * 10);
  });

  it('refuses symlinked ledger targets, preserves native runtime frames, and redacts secrets', () => {
    const outsideVictim = nodePath.join(directory, 'victim.txt');
    writeFileSync(outsideVictim, 'UNTOUCHED\n', 'utf8');
    const symlinkProject = nodePath.join(directory, 'symlink-project');
    mkdirSync(nodePath.join(symlinkProject, '.safeword'), { recursive: true });
    symlinkSync(outsideVictim, nodePath.join(symlinkProject, '.safeword', 'retros.jsonl'));

    expect(
      recordRetroEntry(symlinkProject, {
        source: 'agent',
        type: 'bug',
        component: 'cli',
        summary: 'Must refuse symlink',
      }),
    ).toBeUndefined();
    expect(readRetroRecords(symlinkProject)).toEqual([]);
    expect(clearRetroRecords(symlinkProject)).toBe(false);
    expect(readFileSync(outsideVictim, 'utf8')).toBe('UNTOUCHED\n');

    const nativeStack = [
      'Error: boom at /Users/alice/.secret',
      '    at gate (/Users/alice/.claude/plugins/cache/safeword/0.82.0/runtime/hooks/pre-tool-quality.ts:10:3)',
    ].join('\n');
    expect(sanitizeInternalStack(nativeStack)).toBe('runtime/hooks/pre-tool-quality.ts:10:3)');

    const fakeGithub = `ghp_${'A1b2C3d4'.repeat(5)}`;
    const fakeSk = `sk-live-${'9z8y7x6w'.repeat(4)}`;
    recordRetroEntry(directory, {
      source: 'agent',
      type: 'rough-edge',
      component: 'review',
      summary: `Key ${fakeSk} and api_key=myCustomSecret999 failed`,
      evidence: `Bearer ${fakeGithub} https://admin:superSecretPass@example.com/hook`,
    });
    const rawLedger = readFileSync(resolveRetrosPath(directory), 'utf8');
    expect(rawLedger).not.toContain(fakeGithub);
    expect(rawLedger).not.toContain(fakeSk);
    expect(rawLedger).not.toContain('myCustomSecret999');
    expect(rawLedger).not.toContain('superSecretPass');
    expect(rawLedger).toContain('api_key=[REDACTED]');
    expect(rawLedger).toContain('https://[REDACTED]@example.com/hook');
  });

  it('enforces the 2 MiB ledger size cap so runaway crashes never exhaust disk', () => {
    const ledgerPath = resolveRetrosPath(directory);
    writeFileSync(ledgerPath, 'x'.repeat(MAX_RETRO_LEDGER_BYTES), { mode: 0o600 });

    expect(
      recordRetroEntry(directory, {
        source: 'auto',
        type: 'bug',
        component: 'runaway-hook',
        summary: 'Blocked once ledger reaches cap',
      }),
    ).toBeUndefined();
  });
});
