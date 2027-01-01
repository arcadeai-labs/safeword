import { spawn, spawnSync } from 'node:child_process';
import fs, {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { recordFailure } from '../../templates/hooks/lib/quality-state.js';
import {
  buildRetroFrictionNudge,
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

  it('shares one ledger across linked git worktrees via git-common-dir and preserves unterminated final lines', () => {
    expect(spawnSync('git', ['init', '-q'], { cwd: directory }).status).toBe(0);
    expect(
      spawnSync(
        'git',
        [
          '-c',
          'user.name=Test',
          '-c',
          'user.email=test@example.invalid',
          '-c',
          'commit.gpgSign=false',
          'commit',
          '--allow-empty',
          '-q',
          '-m',
          'init',
        ],
        { cwd: directory },
      ).status,
    ).toBe(0);
    const linked = mkdtempSync(nodePath.join(tmpdir(), 'sw-local-retro-wt-'));
    rmSync(linked, { recursive: true, force: true });
    try {
      expect(
        spawnSync('git', ['worktree', 'add', '-q', '--detach', linked], { cwd: directory }).status,
      ).toBe(0);
      mkdirSync(nodePath.join(linked, '.safeword'), { recursive: true });
      const primaryLedger = resolveRetrosPath(directory);
      expect(primaryLedger).toBe(nodePath.join(directory, '.git', 'safeword', 'retros.jsonl'));

      recordFailure(directory, 'session-1', 'tdd-red');
      expect(readRetroRecords(directory)).toEqual([]);
      recordFailure(directory, 'session-1', 'tdd-red');
      expect(realpathSync(resolveRetrosPath(linked))).toBe(realpathSync(primaryLedger));
      // Strip trailing newline to simulate an unterminated trailing record before linked-worktree append.
      writeFileSync(primaryLedger, readFileSync(primaryLedger, 'utf8').trimEnd(), { mode: 0o600 });
      captureSkipOverride(linked, 'dimensions.md', 'single boolean flag');

      const primaryRecords = readRetroRecords(directory);
      const linkedRecords = readRetroRecords(linked);
      expect(primaryRecords).toHaveLength(2);
      expect(linkedRecords).toEqual(primaryRecords);
      expect(primaryRecords.map(row => row.component)).toEqual(['quality-gate', 'dimensions.md']);
    } finally {
      rmSync(linked, { recursive: true, force: true });
    }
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

  it('refuses symlinked ledger targets and preserves native runtime frames', () => {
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
  });

  it('redacts structured and unstructured secrets idempotently without leaking quoted or JSON values', () => {
    const fakeGithub = `ghp_${'A1b2C3d4'.repeat(5)}`;
    const fakeSk = `sk-live-${'9z8y7x6w'.repeat(4)}`;
    const pemFence = '-'.repeat(5);
    const pemKind = ['PRIVATE', 'KEY'].join(' ');
    const terminatedPemBody = `TerminatedKeyMaterial${'AbCd1234'.repeat(5)}`;
    const firstRecord = recordRetroEntry(directory, {
      source: 'agent',
      type: 'rough-edge',
      component: 'review',
      summary: `Key ${fakeSk}, api_key=myCustomSecret999, and password="correct horse battery staple" failed`,
      evidence: [
        `Bearer ${fakeGithub}`,
        'https://admin:superSecretPass@example.com/hook?access_token=querySecretToken99&ok=1',
        'secret=x password=admin pwd=sixchr',
        'passwd="correcthorse battery staple"',
        "client_secret: 'longfirstword trailingphrase', user='alice'",
        '{"password":"jsonSecretValue999","user":"bob"}',
        String.raw`{\"api_key\":\"escapedJsonSecret888\",\"mode\":\"dev\"}`,
        `${pemFence}BEGIN RSA ${pemKind}${pemFence}\n${terminatedPemBody}\n${pemFence}END RSA ${pemKind}${pemFence}`,
      ].join(' '),
    });
    if (!firstRecord) throw new Error('expected firstRecord');
    const unterminatedPemBody = `TruncatedKeyMaterial${'EfGh5678'.repeat(5)}`;
    const unterminatedPemRecord = recordRetroEntry(directory, {
      source: 'agent',
      type: 'bug',
      component: 'tls-loader',
      summary: 'Failed parsing truncated private key snippet',
      evidence: `Loaded key: ${pemFence}BEGIN ${pemKind}${pemFence}\n${unterminatedPemBody}`,
    });
    if (!unterminatedPemRecord) throw new Error('expected unterminatedPemRecord');
    expect(unterminatedPemRecord.evidence).toBe('Loaded key: [REDACTED]');
    // Re-recording the already-normalized summary/evidence must stay idempotent and never leak.
    const secondRecord = recordRetroEntry(directory, {
      source: 'agent',
      type: 'rough-edge',
      component: firstRecord.component,
      summary: firstRecord.summary,
      evidence: firstRecord.evidence,
    });
    if (!secondRecord) throw new Error('expected secondRecord');
    expect(secondRecord.id).toBe(firstRecord.id);
    expect(secondRecord.occurrences).toBe(2);

    const rawLedger = readFileSync(resolveRetrosPath(directory), 'utf8');
    expect(rawLedger).not.toContain(fakeGithub);
    expect(rawLedger).not.toContain(fakeSk);
    expect(rawLedger).not.toContain('myCustomSecret999');
    expect(rawLedger).not.toContain('superSecretPass');
    expect(rawLedger).not.toContain('querySecretToken99');
    expect(rawLedger).not.toContain('password=admin');
    expect(rawLedger).not.toContain('sixchr');
    expect(rawLedger).not.toContain('secret=x');
    expect(rawLedger).toContain('secret=[REDACTED] password=[REDACTED] pwd=[REDACTED]');
    expect(rawLedger).not.toContain('correct horse');
    expect(rawLedger).not.toContain('battery staple');
    expect(rawLedger).not.toContain('correcthorse');
    expect(rawLedger).not.toContain('longfirstword');
    expect(rawLedger).not.toContain('trailingphrase');
    expect(rawLedger).not.toContain('jsonSecretValue999');
    expect(rawLedger).not.toContain('escapedJsonSecret888');
    expect(rawLedger).not.toContain(terminatedPemBody);
    expect(rawLedger).not.toContain(unterminatedPemBody);
    expect(rawLedger).not.toContain('TerminatedKeyMaterial');
    expect(rawLedger).not.toContain('TruncatedKeyMaterial');
    expect(rawLedger).toContain('api_key=[REDACTED]');
    expect(rawLedger).toContain('password=[REDACTED]');
    expect(rawLedger).toContain('passwd=[REDACTED]');
    expect(rawLedger).toContain('client_secret: [REDACTED]');
    expect(rawLedger).toContain("user='alice'");
    expect(secondRecord.evidence).toContain('"password":[REDACTED],"user":"bob"');
    expect(secondRecord.evidence).toContain(String.raw`\"api_key\":[REDACTED],\"mode\":\"dev\"`);
    expect(rawLedger).toContain(String.raw`\"password\":[REDACTED],\"user\":\"bob\"`);
    expect(rawLedger).toContain(String.raw`\\\"api_key\\\":[REDACTED],\\\"mode\\\":\\\"dev\\\"`);
    expect(rawLedger).toContain('access_token=[REDACTED]&ok=1');
    expect(rawLedger).toContain('https://[REDACTED]@example.com/hook');
  });

  it('enforces the 2 MiB ledger size cap including boundary overshoot and concurrent writers', async () => {
    const ledgerPath = resolveRetrosPath(directory);
    writeFileSync(ledgerPath, `${'x'.repeat(MAX_RETRO_LEDGER_BYTES - 12)}\n`, { mode: 0o600 });

    expect(
      recordRetroEntry(directory, {
        source: 'auto',
        type: 'bug',
        component: 'runaway-hook',
        summary: 'Blocked when serialized payload would overshoot 2 MiB cap',
      }),
    ).toBeUndefined();
    expect(statSync(ledgerPath).size).toBe(MAX_RETRO_LEDGER_BYTES - 11);

    writeFileSync(ledgerPath, `${'x'.repeat(MAX_RETRO_LEDGER_BYTES - 900)}\n`, { mode: 0o600 });
    const moduleUrl = new URL('../../templates/hooks/lib/self-report.ts', import.meta.url).href;
    const workerScript = `
      const { recordRetroEntry } = await import(${JSON.stringify(moduleUrl)});
      const id = process.env.WORKER_ID;
      let accepted = 0;
      for (let i = 0; i < 4; i++) {
        if (recordRetroEntry(process.env.TARGET_DIR, {
          source: 'agent',
          type: 'rough-edge',
          component: 'cap-worker-' + id,
          summary: 'Near-cap concurrent event ' + id + '-' + i + ' ' + 'y'.repeat(120),
        })) accepted++;
      }
      process.stdout.write(String(accepted));
    `;
    const acceptedCounts = await Promise.all(
      Array.from(
        { length: 8 },
        (_, index) =>
          new Promise<number>((resolve, reject) => {
            let stdout = '';
            const child = spawn('bun', ['-e', workerScript], {
              env: {
                ...process.env,
                TARGET_DIR: directory,
                WORKER_ID: String(index),
              },
              stdio: ['ignore', 'pipe', 'inherit'],
            });
            child.stdout.on('data', chunk => {
              stdout += String(chunk);
            });
            child.on('error', reject);
            child.on('exit', code => {
              if (code === 0) resolve(Number(stdout) || 0);
              else reject(new Error(`exit ${String(code)}`));
            });
          }),
      ),
    );

    const totalAccepted = acceptedCounts.reduce((sum, count) => sum + count, 0);
    expect(totalAccepted).toBeGreaterThan(0);
    expect(statSync(ledgerPath).size).toBeLessThanOrEqual(MAX_RETRO_LEDGER_BYTES);
    expect(readRetroRecords(directory)).toHaveLength(totalAccepted);
  });

  it('rolls back partial short appends and refuses to return an existing record as a new capture', () => {
    const first = recordRetroEntry(directory, {
      source: 'agent',
      type: 'bug',
      component: 'short-write-check',
      summary: 'Duplicate finding under partial write',
    });
    expect(first?.occurrences).toBe(1);

    const ledgerPath = resolveRetrosPath(directory);
    const initialContent = readFileSync(ledgerPath, 'utf8');
    const realWriteSync = fs.writeSync.bind(fs);
    let ledgerWriteCall = 0;
    const spy = vi.spyOn(fs, 'writeSync').mockImplementation(((
      fd: number,
      buffer: NodeJS.ArrayBufferView | string,
      offset?: number | null,
      length?: number | null,
      position?: number | null,
    ) => {
      const text = Buffer.isBuffer(buffer) ? buffer.toString('utf8') : '';
      if (text.includes('"short-write-check"')) {
        ledgerWriteCall += 1;
        if (ledgerWriteCall === 1) {
          return realWriteSync(fd, Buffer.from(text.slice(0, 12), 'utf8'), 0, 12);
        }
        return 0;
      }
      return realWriteSync(
        fd,
        buffer as NodeJS.ArrayBufferView,
        offset ?? undefined,
        length ?? undefined,
        position ?? undefined,
      );
    }) as typeof fs.writeSync);

    try {
      const failedDuplicate = recordRetroEntry(directory, {
        source: 'agent',
        type: 'bug',
        component: 'short-write-check',
        summary: 'Duplicate finding under partial write',
      });
      expect(failedDuplicate).toBeUndefined();
      expect(readFileSync(ledgerPath, 'utf8')).toBe(initialContent);
      expect(readRetroRecords(directory)).toMatchObject([
        { component: 'short-write-check', occurrences: 1 },
      ]);
    } finally {
      spy.mockRestore();
    }
  });

  it('preserves exclusive lock ownership while a live owner PID holds an aged lock', async () => {
    const ledgerPath = resolveRetrosPath(directory);
    const lockPath = `${ledgerPath}.lock`;
    const holder = spawn('bun', ['-e', 'setInterval(() => {}, 1000);'], { stdio: 'ignore' });
    try {
      expect(holder.pid).toBeDefined();
      mkdirSync(lockPath, { mode: 0o700 });
      const tokenPath = nodePath.join(lockPath, `owner-${String(holder.pid)}-aged`);
      writeFileSync(tokenPath, `${String(holder.pid)}\n`, { mode: 0o600 });
      const agedSeconds = (Date.now() - 60_000) / 1000;
      utimesSync(tokenPath, agedSeconds, agedSeconds);
      utimesSync(lockPath, agedSeconds, agedSeconds);

      const moduleUrl = new URL('../../templates/hooks/lib/self-report.ts', import.meta.url).href;
      const contender = await new Promise<string>((resolve, reject) => {
        let stdout = '';
        const child = spawn(
          'bun',
          [
            '-e',
            `const { recordRetroEntry } = await import(${JSON.stringify(moduleUrl)});
             const res = recordRetroEntry(${JSON.stringify(directory)}, {
               source: 'agent',
               type: 'gap',
               component: 'contender',
               summary: 'Must not steal live lock ' + 'z'.repeat(120),
             });
             process.stdout.write(res ? 'stole' : 'blocked');`,
          ],
          { stdio: ['ignore', 'pipe', 'inherit'] },
        );
        child.stdout.on('data', chunk => {
          stdout += String(chunk);
        });
        child.on('error', reject);
        child.on('exit', code => {
          if (code === 0) resolve(stdout);
          else reject(new Error(`exit ${String(code)}`));
        });
      });

      expect(contender).toBe('blocked');
      expect(existsSync(lockPath)).toBe(true);
    } finally {
      holder.kill('SIGKILL');
    }

    await new Promise<void>(resolve => {
      if (holder.exitCode !== null || holder.signalCode !== null) {
        resolve();
        return;
      }
      holder.once('exit', () => {
        resolve();
      });
    });

    const recovered = recordRetroEntry(directory, {
      source: 'agent',
      type: 'gap',
      component: 'after-exit',
      summary: 'Reclaims lock once dead owner exits',
    });
    expect(recovered?.component).toBe('after-exit');
  });

  it('preserves exclusive lock ownership across competing stale-lock reclaimers', async () => {
    const ledgerPath = resolveRetrosPath(directory);
    const lockPath = `${ledgerPath}.lock`;
    mkdirSync(lockPath, { mode: 0o700 });
    const deadTokenPath = nodePath.join(lockPath, 'owner-999999-dead');
    writeFileSync(deadTokenPath, '999999\n', { mode: 0o600 });
    const agedSeconds = (Date.now() - 60_000) / 1000;
    utimesSync(deadTokenPath, agedSeconds, agedSeconds);
    utimesSync(lockPath, agedSeconds, agedSeconds);

    // Deterministic pause-interleaving check: Reclaimer A has inspected deadTokenPath and paused
    // right before unlinkSync + rmdirSync; Writer B reclaims, acquires, and enters openSync(ledgerPath);
    // Reclaimer A then resumes its unlinkSync + rmdirSync + replacement renameSync while B is active.
    const realOpenSync = fs.openSync.bind(fs);
    let interleavedDuringCriticalSection = false;
    const openSpy = vi
      .spyOn(fs, 'openSync')
      .mockImplementation((targetPath: fs.PathLike, flags: fs.OpenMode, mode?: fs.Mode | null) => {
        if (String(targetPath) === ledgerPath && !interleavedDuringCriticalSection) {
          interleavedDuringCriticalSection = true;
          expect(() => {
            unlinkSync(deadTokenPath);
          }).toThrow();
          expect(() => {
            rmdirSync(lockPath);
          }).toThrow();
          const lockEntries = readdirSync(lockPath);
          expect(lockEntries).toHaveLength(1);
          expect(lockEntries[0]?.startsWith(`owner-${String(process.pid)}-`)).toBe(true);

          const competingStage = nodePath.join(directory, '.safeword', '.competing-stage');
          mkdirSync(competingStage, { mode: 0o700 });
          writeFileSync(nodePath.join(competingStage, 'owner-888888-competing'), '888888\n');
          try {
            expect(() => {
              renameSync(competingStage, lockPath);
            }).toThrow();
          } finally {
            rmSync(competingStage, { recursive: true, force: true });
          }
        }
        return realOpenSync(targetPath, flags, mode ?? undefined);
      });

    try {
      const written = recordRetroEntry(directory, {
        source: 'agent',
        type: 'bug',
        component: 'reclaimer-b',
        summary: 'Holds exclusive lock despite paused competing reclaimer',
      });
      expect(interleavedDuringCriticalSection).toBe(true);
      expect(written?.component).toBe('reclaimer-b');
      expect(existsSync(lockPath)).toBe(false);
    } finally {
      openSpy.mockRestore();
    }

    // Multi-process competing stale-lock reclamation at the 2 MiB boundary:
    // room for strictly 1 new record; 8 simultaneous reclaimers must never double-enter.
    writeFileSync(ledgerPath, `${'x'.repeat(MAX_RETRO_LEDGER_BYTES - 420)}\n`, { mode: 0o600 });
    mkdirSync(lockPath, { mode: 0o700 });
    const herdDeadToken = nodePath.join(lockPath, 'owner-999998-dead');
    writeFileSync(herdDeadToken, '999998\n', { mode: 0o600 });
    utimesSync(herdDeadToken, agedSeconds, agedSeconds);
    utimesSync(lockPath, agedSeconds, agedSeconds);

    const moduleUrl = new URL('../../templates/hooks/lib/self-report.ts', import.meta.url).href;
    const accepted = await Promise.all(
      Array.from(
        { length: 8 },
        (_, index) =>
          new Promise<number>((resolve, reject) => {
            let stdout = '';
            const child = spawn(
              'bun',
              [
                '-e',
                `const { recordRetroEntry } = await import(${JSON.stringify(moduleUrl)});
                 const ok = recordRetroEntry(${JSON.stringify(directory)}, {
                   source: 'agent',
                   type: 'rough-edge',
                   component: 'herd-' + ${String(index)},
                   summary: 'Competing stale reclaimer ' + ${String(index)} + ' ' + 'w'.repeat(140),
                 });
                 process.stdout.write(ok ? '1' : '0');`,
              ],
              { stdio: ['ignore', 'pipe', 'inherit'] },
            );
            child.stdout.on('data', chunk => {
              stdout += String(chunk);
            });
            child.on('error', reject);
            child.on('exit', code => {
              if (code === 0) resolve(Number(stdout) || 0);
              else reject(new Error(`exit ${String(code)}`));
            });
          }),
      ),
    );

    expect(accepted.reduce((sum, count) => sum + count, 0)).toBe(1);
    expect(statSync(ledgerPath).size).toBeLessThanOrEqual(MAX_RETRO_LEDGER_BYTES);
  });

  it('captures uncaught failures inside codex/stop.ts while preserving fail-open {} stdout', () => {
    mkdirSync(nodePath.join(directory, '.project'), { recursive: true });
    writeFileSync(
      nodePath.join(directory, '.project', 'quality-state-codex-s1.json'),
      JSON.stringify({ doneGateOwedTickets: 123 }),
      'utf8',
    );
    const codexStopHook = nodePath.resolve(
      import.meta.dirname,
      '../../templates/hooks/codex/stop.ts',
    );
    const env = { ...process.env };
    delete env.CLAUDE_PROJECT_DIR;

    const result = spawnSync('bun', [codexStopHook], {
      cwd: tmpdir(),
      env,
      input: JSON.stringify({ cwd: directory, session_id: 's1' }),
      encoding: 'utf8',
    });

    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('{}');
    const records = readRetroRecords(directory);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      source: 'auto',
      type: 'bug',
      agent: 'codex',
      component: 'codex-stop',
      summary: 'Uncaught TypeError in codex-stop',
    });
  });

  it('attributes cursor/stop.ts crashes to grok-build when GROK_PLUGIN_ROOT is active', () => {
    writeFileSync(
      nodePath.join(directory, '.safeword', 'config.json'),
      JSON.stringify({ architectureReviewGate: true }),
      'utf8',
    );
    const ticketFolder = nodePath.join(directory, '.project', 'tickets', 'C1-crash');
    mkdirSync(nodePath.join(ticketFolder, 'impl-plan.md'), { recursive: true });
    writeFileSync(
      nodePath.join(ticketFolder, 'ticket.md'),
      '---\nid: C1\ntype: feature\nstatus: in_progress\nphase: verify\n---\n',
      'utf8',
    );
    writeFileSync(nodePath.join(ticketFolder, 'spec.md'), '# Spec\n', 'utf8');
    writeFileSync(
      nodePath.join(directory, '.project', 'quality-state-cursor-c1.json'),
      JSON.stringify({ activeTicket: 'C1' }),
      'utf8',
    );
    const cursorStopHook = nodePath.resolve(
      import.meta.dirname,
      '../../templates/hooks/cursor/stop.ts',
    );
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      GROK_PLUGIN_ROOT: '/Users/dev/.grok/plugins/safeword-cursor',
    };
    delete env.CLAUDE_PROJECT_DIR;

    const result = spawnSync('bun', [cursorStopHook], {
      cwd: tmpdir(),
      env,
      input: JSON.stringify({
        workspace_roots: [directory],
        status: 'completed',
        conversation_id: 'c1',
      }),
      encoding: 'utf8',
    });

    expect(result.status).toBe(0);
    const records = readRetroRecords(directory);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      source: 'auto',
      type: 'bug',
      agent: 'grok-build',
      component: 'cursor-stop',
    });
  });
});
