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
  clearRetroLedger,
  detectAgent,
  finalizeSpawnedChildHookCapture,
  formatCrashCaptureAck,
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
      'grok',
    );
    expect(
      detectAgent({
        SAFEWORD_AGENT_RUNTIME: 'cursor',
        CURSOR_PLUGIN_ROOT: '/Users/dev/.grok/plugins/safeword-cursor',
      }),
    ).toBe('cursor');
    expect(detectAgent({ CURSOR_PLUGIN_ROOT: '/Users/dev/.grok/plugins/safeword-cursor' })).toBe(
      'grok',
    );
    // A configured Grok profile directory says nothing about the running host.
    expect(detectAgent({ GROK_HOME: '/Users/dev/.grok', CLAUDECODE: '1' })).toBe('claude');
    expect(detectAgent({ CLAUDE_SESSION_ID: 'claude-1' })).toBe('claude');
    expect(detectAgent({ CODEX_THREAD_ID: 'codex-1' })).toBe('codex');
    expect(detectAgent({ SAFEWORD_AGENT_RUNTIME: 'opencode' })).toBe('opencode');
    expect(detectAgent({}, { conversation_id: 'grok-1' })).toBe('grok');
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
      agent: 'grok',
      evidence: '1250 uncommitted lines',
    });

    const records = readRetroRecords(directory);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      occurrences: 2,
      type: 'rough-edge',
      component: 'quality-gate',
      agent: 'grok',
      evidence: '1250 uncommitted lines',
    });

    expect(clearRetroLedger(directory)).toBe('cleared');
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

    const passwordKey = ['pass', 'word'].join('');
    const rawSummaryA = `${passwordKey}: exampleSecret99\nFailed loading profile A`;
    const rawSummaryB = `${passwordKey}: exampleSecret99\nFailed loading profile B`;
    const profileA = recordRetroEntry(directory, {
      source: 'agent',
      type: 'bug',
      component: 'profile-loader',
      summary: rawSummaryA,
      evidence: 'Cookie: sid=firstCookie99; sid2=secondCookie99\nHost: service-a.internal',
    });
    const profileB = recordRetroEntry(directory, {
      source: 'agent',
      type: 'bug',
      component: 'profile-loader',
      summary: rawSummaryB,
      evidence: `Failed — ${passwordKey}:\n  wrappedNextLineSecret99\nHost: service-b.internal`,
    });
    if (!profileA || !profileB) throw new Error('expected multiline credential records');

    expect(profileA.summary).toBe('password: [REDACTED] Failed loading profile A');
    expect(profileB.summary).toBe('password: [REDACTED] Failed loading profile B');
    expect(profileA.id).not.toBe(profileB.id);
    expect(profileA.id).toBe(retroFingerprint('bug', 'profile-loader', rawSummaryA));
    expect(profileB.id).toBe(retroFingerprint('bug', 'profile-loader', rawSummaryB));
    expect(profileA.id).toBe(retroFingerprint('bug', profileA.component, profileA.summary));
    expect(profileA.evidence).toBe('Cookie: [REDACTED] Host: service-a.internal');
    expect(profileB.evidence).toBe('Failed — password: [REDACTED] Host: service-b.internal');

    const profileARepeat = recordRetroEntry(directory, {
      source: 'agent',
      type: 'bug',
      component: profileA.component,
      summary: profileA.summary,
      evidence: profileA.evidence,
    });
    expect(profileARepeat).toMatchObject({
      id: profileA.id,
      summary: 'password: [REDACTED] Failed loading profile A',
      evidence: 'Cookie: [REDACTED] Host: service-a.internal',
      occurrences: 2,
    });
    expect(readRetroRecords(directory)).toHaveLength(3);

    const quotedEnvironmentCommandSummary = 'PASSWORD="localSecret99" node failing.js';
    const quotedEnvironmentRecord = recordRetroEntry(directory, {
      source: 'agent',
      type: 'bug',
      component: 'env-runner',
      summary: quotedEnvironmentCommandSummary,
    });
    if (!quotedEnvironmentRecord) throw new Error('expected quotedEnvRecord');
    expect(quotedEnvironmentRecord.summary).toBe('PASSWORD=[REDACTED] node failing.js');
    expect(quotedEnvironmentRecord.id).toBe(
      retroFingerprint('bug', 'env-runner', quotedEnvironmentCommandSummary),
    );
    expect(quotedEnvironmentRecord.id).toBe(
      retroFingerprint('bug', 'env-runner', quotedEnvironmentRecord.summary),
    );
    expect(
      recordRetroEntry(directory, {
        source: 'agent',
        type: 'bug',
        component: quotedEnvironmentRecord.component,
        summary: quotedEnvironmentRecord.summary,
      }),
    ).toMatchObject({
      id: quotedEnvironmentRecord.id,
      summary: 'PASSWORD=[REDACTED] node failing.js',
      occurrences: 2,
    });

    const rawLedger = readFileSync(resolveRetrosPath(directory), 'utf8');
    expect(rawLedger).not.toContain('localSecret99');
    expect(rawLedger).not.toContain('exampleSecret99');
    expect(rawLedger).not.toContain('firstCookie99');
    expect(rawLedger).not.toContain('secondCookie99');
    expect(rawLedger).not.toContain('wrappedNextLineSecret99');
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

  it('acknowledges a child hook crash only once the ledger holds it', () => {
    const finalize = () =>
      finalizeSpawnedChildHookCapture({
        hookPath: '/hooks/pre-tool-quality.ts',
        projectDirectory: directory,
        childAckToken: 'child',
        outerAckToken: 'outer',
        agent: 'codex',
        rawStderr: 'TypeError: boom',
        status: 1,
        error: undefined,
      }).stderr;
    const ledger = resolveRetrosPath(directory);
    symlinkSync(nodePath.join(directory, 'elsewhere'), ledger);

    expect(finalize()).not.toContain(formatCrashCaptureAck('outer'));
    expect(readRetroRecords(directory)).toEqual([]);

    unlinkSync(ledger);
    expect(finalize()).toContain(formatCrashCaptureAck('outer'));
    expect(readRetroRecords(directory)).toHaveLength(1);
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
    expect(clearRetroLedger(symlinkProject)).toBe('failed');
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
        'secret="multilineFirst\nmultilineSecond", host="local"',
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

    const structuredFormatsRecord = recordRetroEntry(directory, {
      source: 'agent',
      type: 'rough-edge',
      component: 'config-parser',
      summary: 'Failed loading YAML, TOML, dotenv, and CLI credential formats',
      evidence: [
        'password: |\n  correct-horse-battery-staple\n  second-yaml-line\nuser: alice',
        'api_key: >-\n  folded-yaml-secret\nhost: local',
        'secret_key: first,SecondHalfYamlSecret999',
        'password: alpha,user=leakedYamlAssignSecret99\nrole: reader',
        'API_SECRET=v1,user=leakedDotenvAssignSecret99',
        'PASSWORD=dotenv#HashSecret777',
        'redis://:redisEmptyUserSecret555@localhost:6379/0',
        'api_token: [plainSecret123, backupSecret456]',
        'secret: { primary: flowMapSecret789, nested: [innerSecret321] }',
        "passwd: 'first''secondYamlSecret', pwd: '''leadingQuoteYamlSecret'",
        'auth_token:\n- listSecretOne\n- listSecretTwo\nrole: reader',
        'client_secret = """tomlTriple\nSecretValue"""',
        'safeword auth --password cliFlagSecret99 --user bob',
      ].join('\n'),
    });
    if (!structuredFormatsRecord) throw new Error('expected structuredFormatsRecord');
    expect(structuredFormatsRecord.evidence).not.toContain('correct-horse-battery-staple');
    expect(structuredFormatsRecord.evidence).not.toContain('second-yaml-line');
    expect(structuredFormatsRecord.evidence).not.toContain('folded-yaml-secret');
    expect(structuredFormatsRecord.evidence).not.toContain('SecondHalfYamlSecret999');
    expect(structuredFormatsRecord.evidence).not.toContain('leakedYamlAssignSecret99');
    expect(structuredFormatsRecord.evidence).not.toContain('user=leakedYamlAssignSecret99');
    expect(structuredFormatsRecord.evidence).not.toContain('leakedDotenvAssignSecret99');
    expect(structuredFormatsRecord.evidence).not.toContain('HashSecret777');
    expect(structuredFormatsRecord.evidence).not.toContain('redisEmptyUserSecret555');
    expect(structuredFormatsRecord.evidence).not.toContain('plainSecret123');
    expect(structuredFormatsRecord.evidence).not.toContain('backupSecret456');
    expect(structuredFormatsRecord.evidence).not.toContain('flowMapSecret789');
    expect(structuredFormatsRecord.evidence).not.toContain('innerSecret321');
    expect(structuredFormatsRecord.evidence).not.toContain('secondYamlSecret');
    expect(structuredFormatsRecord.evidence).not.toContain('leadingQuoteYamlSecret');
    expect(structuredFormatsRecord.evidence).not.toContain('listSecretOne');
    expect(structuredFormatsRecord.evidence).not.toContain('listSecretTwo');
    expect(structuredFormatsRecord.evidence).not.toContain('tomlTriple');
    expect(structuredFormatsRecord.evidence).not.toContain('SecretValue');
    expect(structuredFormatsRecord.evidence).not.toContain('cliFlagSecret99');
    expect(structuredFormatsRecord.evidence).toContain('user: alice');
    expect(structuredFormatsRecord.evidence).toContain('host: local');
    expect(structuredFormatsRecord.evidence).toContain('role: reader');
    expect(structuredFormatsRecord.evidence).toContain('--password [REDACTED] --user bob');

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

    const firstLedger = readFileSync(resolveRetrosPath(directory), 'utf8');
    expect(firstLedger).not.toContain(fakeGithub);
    expect(firstLedger).not.toContain(fakeSk);
    expect(firstLedger).not.toContain('myCustomSecret999');
    expect(firstLedger).not.toContain('superSecretPass');
    expect(firstLedger).not.toContain('querySecretToken99');

    const inlineCommaAndBracketRecord = recordRetroEntry(directory, {
      source: 'agent',
      type: 'bug',
      component: 'auth',
      summary: 'Failed — password: alphaSummary,betaSummarySecret99',
      evidence: [
        'https://admin:p[a]ssBracketSecret99@example.invalid/path',
        '[https://no-auth.test](mailto:alice@example.com)',
        'Failed — password: alphaComma,betaSecret99',
        'Retry — password: [REDACTED],gammaCommaTail99, host: local',
      ].join('\n'),
    });
    expect(inlineCommaAndBracketRecord).toMatchObject({
      summary: 'Failed — password: [REDACTED]',
      evidence: [
        'https://[REDACTED]@example.invalid/path',
        '[https://no-auth.test](mailto:alice@example.com)',
        'Failed — password: [REDACTED]',
        'Retry — password: [REDACTED], host: local',
      ].join(' '),
    });
    const inlineEqualsValueRecord = recordRetroEntry(directory, {
      source: 'agent',
      type: 'bug',
      component: 'auth-inline-eq',
      summary: 'Failed with password = opaque=plainSpacedEqSummary99',
      evidence: [
        'Failed — password: alpha,user=leakedInlineAssignSecret99',
        'Failed with password = opaque=plainSpacedEqSecret99',
        'Failed with secret= ABCD1234B64PAD==',
        'Failed — api_key=t=123,v1=leakedWebhookSig99 --retry',
      ].join('\n'),
    });
    expect(inlineEqualsValueRecord).toMatchObject({
      summary: 'Failed with password = [REDACTED]',
      evidence: [
        'Failed — password: [REDACTED]',
        'Failed with password = [REDACTED]',
        'Failed with secret= [REDACTED]',
        'Failed — api_key=[REDACTED] --retry',
      ].join(' '),
    });
    expect(retroFingerprint('bug', 'auth', 'Failed — password: alphaComma,betaSecret99')).toBe(
      retroFingerprint('bug', 'auth', 'Failed — password: otherComma,deltaSecret99'),
    );
    const ledgerAfterInline = readFileSync(resolveRetrosPath(directory), 'utf8');
    expect(ledgerAfterInline).not.toContain('p[a]ssBracketSecret99');
    expect(ledgerAfterInline).not.toContain('alphaComma');
    expect(ledgerAfterInline).not.toContain('betaSecret99');
    expect(ledgerAfterInline).not.toContain('leakedYamlAssignSecret99');
    expect(ledgerAfterInline).not.toContain('leakedDotenvAssignSecret99');
    expect(ledgerAfterInline).not.toContain('leakedInlineAssignSecret99');
    expect(ledgerAfterInline).not.toContain('plainSpacedEqSecret99');
    expect(ledgerAfterInline).not.toContain('opaque=plainSpacedEqSecret99');
    expect(ledgerAfterInline).not.toContain('ABCD1234B64PAD');
    expect(ledgerAfterInline).not.toContain('leakedWebhookSig99');
    expect(ledgerAfterInline).not.toContain('gammaCommaTail99');
    expect(ledgerAfterInline).not.toContain('alphaSummary');
    expect(ledgerAfterInline).not.toContain('betaSummarySecret99');
    expect(firstLedger).not.toContain('password=admin');
    expect(firstLedger).not.toContain('sixchr');
    expect(firstLedger).not.toContain('secret=x');
    expect(firstLedger).toContain('secret=[REDACTED] password=[REDACTED] pwd=[REDACTED]');
    expect(firstLedger).not.toContain('correct horse');
    expect(firstLedger).not.toContain('battery staple');
    expect(firstLedger).not.toContain('correcthorse');
    expect(firstLedger).not.toContain('multilineFirst');
    expect(firstLedger).not.toContain('multilineSecond');
    expect(secondRecord.evidence).toContain('secret=[REDACTED], host="local"');
    expect(firstLedger).not.toContain('longfirstword');
    expect(firstLedger).not.toContain('trailingphrase');
    expect(firstLedger).not.toContain('jsonSecretValue999');
    expect(firstLedger).not.toContain('escapedJsonSecret888');
    expect(firstLedger).not.toContain(terminatedPemBody);
    expect(firstLedger).not.toContain(unterminatedPemBody);
    expect(firstLedger).not.toContain('TerminatedKeyMaterial');
    expect(firstLedger).not.toContain('TruncatedKeyMaterial');
    expect(firstLedger).not.toContain('correct-horse-battery-staple');
    expect(firstLedger).not.toContain('folded-yaml-secret');
    expect(firstLedger).not.toContain('SecondHalfYamlSecret999');
    expect(firstLedger).not.toContain('HashSecret777');
    expect(firstLedger).not.toContain('redisEmptyUserSecret555');
    expect(firstLedger).not.toContain('plainSecret123');
    expect(firstLedger).not.toContain('backupSecret456');
    expect(firstLedger).not.toContain('flowMapSecret789');
    expect(firstLedger).not.toContain('innerSecret321');
    expect(firstLedger).not.toContain('secondYamlSecret');
    expect(firstLedger).not.toContain('leadingQuoteYamlSecret');
    expect(firstLedger).not.toContain('listSecretOne');
    expect(firstLedger).not.toContain('listSecretTwo');
    expect(firstLedger).not.toContain('tomlTriple');
    expect(firstLedger).not.toContain('cliFlagSecret99');
    expect(firstLedger).toContain('api_key=[REDACTED]');
    expect(firstLedger).toContain('password=[REDACTED]');
    expect(firstLedger).toContain('passwd=[REDACTED]');
    expect(firstLedger).toContain('client_secret: [REDACTED]');
    expect(firstLedger).toContain("user='alice'");
    expect(secondRecord.evidence).toContain('"password":[REDACTED],"user":"bob"');
    expect(secondRecord.evidence).toContain(String.raw`\"api_key\":[REDACTED],\"mode\":\"dev\"`);
    expect(firstLedger).toContain(String.raw`\"password\":[REDACTED],\"user\":\"bob\"`);
    expect(firstLedger).toContain(String.raw`\\\"api_key\\\":[REDACTED],\\\"mode\\\":\\\"dev\\\"`);
    expect(firstLedger).toContain('access_token=[REDACTED]&ok=1');
    expect(firstLedger).toContain('https://[REDACTED]@example.com/hook');
  });

  it('redacts compound shell arguments, expansions, prefixed env keys, and HTTP/CLI headers', () => {
    const posixQuotedCommand = String.raw`tool -password 'it'\''sPosixSecret99'`;
    const compoundCliRecord = recordRetroEntry(directory, {
      source: 'agent',
      type: 'rough-edge',
      component: 'shell-runner',
      summary: 'Failed executing compound shell and CLI credential arguments',
      evidence: [
        "tool --password 'first'actualSecretSuffix99 --user eve",
        String.raw`tool --api_key=prefix99"midSecret"'endSecret'\ tailSecret99 --mode fast`,
        "tool --secret ''emptyQuotePrefixSecret99 --with-token $'ansiLine1\nansiLine2Secret99' --password \"\" --user carol",
        `Command \`${posixQuotedCommand}\` failed`,
        'https://bareUserinfoToken99@github.com/org/repo.git',
        "config['password'] = 'indexedSecretValue99', java -Dapi_key=jvmPropSecret99",
      ].join('\n'),
    });
    if (!compoundCliRecord) throw new Error('expected compoundCliRecord');
    expect(compoundCliRecord.evidence).not.toContain('actualSecretSuffix99');
    expect(compoundCliRecord.evidence).not.toContain('prefix99');
    expect(compoundCliRecord.evidence).not.toContain('midSecret');
    expect(compoundCliRecord.evidence).not.toContain('endSecret');
    expect(compoundCliRecord.evidence).not.toContain('tailSecret99');
    expect(compoundCliRecord.evidence).not.toContain('emptyQuotePrefixSecret99');
    expect(compoundCliRecord.evidence).not.toContain('ansiLine1');
    expect(compoundCliRecord.evidence).not.toContain('ansiLine2Secret99');
    expect(compoundCliRecord.evidence).not.toContain('sPosixSecret99');
    expect(compoundCliRecord.evidence).not.toContain('bareUserinfoToken99');
    expect(compoundCliRecord.evidence).not.toContain('indexedSecretValue99');
    expect(compoundCliRecord.evidence).not.toContain('jvmPropSecret99');
    expect(compoundCliRecord.evidence).toContain('tool --password [REDACTED] --user eve');
    expect(compoundCliRecord.evidence).toContain('tool --api_key=[REDACTED] --mode fast');
    expect(compoundCliRecord.evidence).toContain('--password "" --user carol');
    expect(compoundCliRecord.evidence).toContain('Command `tool -password [REDACTED]` failed');
    expect(compoundCliRecord.evidence).toContain('https://[REDACTED]@github.com/org/repo.git');
    expect(compoundCliRecord.evidence).toContain(
      "config['password'] = [REDACTED], java -Dapi_key=[REDACTED]",
    );

    const awsSecretValue = `AbCdEfGh${'IjKlMnOp12'.repeat(3)}`;
    const prefixedCredentialsRecord = recordRetroEntry(directory, {
      source: 'agent',
      type: 'rough-edge',
      component: 'env-loader',
      summary: 'Failed loading prefixed cloud, database, and service credentials',
      evidence: [
        `AWS_SECRET_ACCESS_KEY=${awsSecretValue}`,
        'MY_API_KEY=customPrefixedApiKey999 DB_PASSWORD=postgresDbSecret999',
        'SLACK_BOT_TOKEN=customSlackToken999 AZURE_STORAGE_KEY=azureStorageSecret999',
        'deploy --aws-secret-access-key cliAwsSecret999 --db-password=cliDbPassword999',
        'https://auth-token.example.com:8443/v1?my_api_key=urlPrefixedSecret99&token_type=bearer&max_tokens=100',
      ].join('\n'),
    });
    if (!prefixedCredentialsRecord) throw new Error('expected prefixedCredentialsRecord');
    expect(prefixedCredentialsRecord.evidence).not.toContain(awsSecretValue);
    expect(prefixedCredentialsRecord.evidence).not.toContain('AbCdEfGh');
    expect(prefixedCredentialsRecord.evidence).not.toContain('customPrefixedApiKey999');
    expect(prefixedCredentialsRecord.evidence).not.toContain('postgresDbSecret999');
    expect(prefixedCredentialsRecord.evidence).not.toContain('customSlackToken999');
    expect(prefixedCredentialsRecord.evidence).not.toContain('azureStorageSecret999');
    expect(prefixedCredentialsRecord.evidence).not.toContain('cliAwsSecret999');
    expect(prefixedCredentialsRecord.evidence).not.toContain('cliDbPassword999');
    expect(prefixedCredentialsRecord.evidence).not.toContain('urlPrefixedSecret99');
    expect(prefixedCredentialsRecord.evidence).toContain('AWS_SECRET_ACCESS_KEY=[REDACTED]');
    expect(prefixedCredentialsRecord.evidence).toContain(
      'MY_API_KEY=[REDACTED] DB_PASSWORD=[REDACTED]',
    );
    expect(prefixedCredentialsRecord.evidence).toContain(
      'SLACK_BOT_TOKEN=[REDACTED] AZURE_STORAGE_KEY=[REDACTED]',
    );
    expect(prefixedCredentialsRecord.evidence).toContain(
      'deploy --aws-secret-access-key [REDACTED] --db-password=[REDACTED]',
    );
    expect(prefixedCredentialsRecord.evidence).toContain(
      'https://auth-token.example.com:8443/v1?my_api_key=[REDACTED]&token_type=bearer&max_tokens=100',
    );

    const passwordFlag = ['--pass', 'word'].join('');
    const passwordEnvironmentKey = ['PASS', 'WORD'].join('');
    const shellExpansionsRecord = recordRetroEntry(directory, {
      source: 'agent',
      type: 'rough-edge',
      component: 'subshell-runner',
      summary: 'Failed expanding shell command and parameter credential arguments',
      evidence: [
        `tool ${passwordFlag}=cmdSubPrefix99$(printf 'tailSecret99') --user bob`,
        'tool --api-key "outerSub99 $(printf "innerDoubleQuotedSecret99") endSub99" --mode ci',
        'tool --secret=paramPre99${FALLBACK_SECRET:-spaced fallbackSecret99}paramPost99',
        "tool --auth-token=btPre99`printf 'backtickSecret99'`btPost99 --private-key=<(printf 'procSubSecret99')",
        `${passwordEnvironmentKey}=$(\n  printf 'multiLineSubshellSecret99'\n)\nUSER=alice`,
      ].join('\n'),
    });
    if (!shellExpansionsRecord) throw new Error('expected shellExpansionsRecord');
    expect(shellExpansionsRecord.evidence).not.toContain('cmdSubPrefix99');
    expect(shellExpansionsRecord.evidence).not.toContain('tailSecret99');
    expect(shellExpansionsRecord.evidence).not.toContain('outerSub99');
    expect(shellExpansionsRecord.evidence).not.toContain('innerDoubleQuotedSecret99');
    expect(shellExpansionsRecord.evidence).not.toContain('endSub99');
    expect(shellExpansionsRecord.evidence).not.toContain('paramPre99');
    expect(shellExpansionsRecord.evidence).not.toContain('fallbackSecret99');
    expect(shellExpansionsRecord.evidence).not.toContain('paramPost99');
    expect(shellExpansionsRecord.evidence).not.toContain('btPre99');
    expect(shellExpansionsRecord.evidence).not.toContain('backtickSecret99');
    expect(shellExpansionsRecord.evidence).not.toContain('btPost99');
    expect(shellExpansionsRecord.evidence).not.toContain('procSubSecret99');
    expect(shellExpansionsRecord.evidence).not.toContain('multiLineSubshellSecret99');
    expect(shellExpansionsRecord.evidence).toContain('tool --password=[REDACTED] --user bob');
    expect(shellExpansionsRecord.evidence).toContain('tool --api-key [REDACTED] --mode ci');
    expect(shellExpansionsRecord.evidence).toContain('PASSWORD=[REDACTED] USER=alice');

    const ansiMultilineSecret = String.raw`$'ansiEsc1\'\nansiEsc2Secret99'`.replace(
      String.raw`\n`,
      '\n',
    );
    const trailingSlash = String.raw`\ `;
    const lineContinuation = `${trailingSlash.trim()}\n`;
    const nestedQuoteExpansionsRecord = recordRetroEntry(directory, {
      source: 'agent',
      type: 'rough-edge',
      component: 'nested-quote-runner',
      summary: 'Failed expanding backticks inside double quotes and continued flag lines',
      evidence: [
        `tool ${passwordFlag} "dqBtPre99\`printf "dqBtFirst99 dqBtSecond99"\`dqBtSuf99" --user bob`,
        `tool --secret ${ansiMultilineSecret} --api-key ${lineContinuation}  lineContinuedFlagSecret99 --mode prod`,
      ].join('\n'),
    });
    if (!nestedQuoteExpansionsRecord) throw new Error('expected nestedQuoteExpansionsRecord');
    expect(nestedQuoteExpansionsRecord.evidence).not.toContain('dqBtPre99');
    expect(nestedQuoteExpansionsRecord.evidence).not.toContain('dqBtFirst99');
    expect(nestedQuoteExpansionsRecord.evidence).not.toContain('dqBtSecond99');
    expect(nestedQuoteExpansionsRecord.evidence).not.toContain('dqBtSuf99');
    expect(nestedQuoteExpansionsRecord.evidence).not.toContain('ansiEsc1');
    expect(nestedQuoteExpansionsRecord.evidence).not.toContain('ansiEsc2Secret99');
    expect(nestedQuoteExpansionsRecord.evidence).not.toContain('lineContinuedFlagSecret99');
    expect(nestedQuoteExpansionsRecord.evidence).toContain('tool --password [REDACTED] --user bob');
    expect(nestedQuoteExpansionsRecord.evidence).toContain(
      String.raw`--api-key \ [REDACTED] --mode prod`,
    );

    const compositeHeadersRecord = recordRetroEntry(directory, {
      source: 'agent',
      type: 'rough-edge',
      component: 'http-client',
      summary: 'Failed sending composite Cookie, Digest Authorization, and connection headers',
      evidence: [
        "curl -H 'Cookie: sid=firstCookieSecret123; sid2=secondCookieSecret456' https://example.invalid",
        'curl -H"Authorization: Digest username=alice, response=digestHeaderSecret99" -b \'c1=cookieFlagOne99; c2=cookieFlagTwo99\' -u admin:curlBasicSecret99',
        'env AZURE_STORAGE_CONNECTION_STRING=AccountName=acct;AccountKey=connAccountSecret99;SharedAccessSignature=connSasSecret99 git checkout -b feat/keep-branch',
      ].join('\n'),
    });
    if (!compositeHeadersRecord) throw new Error('expected compositeHeadersRecord');
    expect(compositeHeadersRecord.evidence).not.toContain('firstCookieSecret123');
    expect(compositeHeadersRecord.evidence).not.toContain('secondCookieSecret456');
    expect(compositeHeadersRecord.evidence).not.toContain('digestHeaderSecret99');
    expect(compositeHeadersRecord.evidence).not.toContain('cookieFlagOne99');
    expect(compositeHeadersRecord.evidence).not.toContain('cookieFlagTwo99');
    expect(compositeHeadersRecord.evidence).not.toContain('curlBasicSecret99');
    expect(compositeHeadersRecord.evidence).not.toContain('connAccountSecret99');
    expect(compositeHeadersRecord.evidence).not.toContain('connSasSecret99');
    expect(compositeHeadersRecord.evidence).toContain(
      "curl -H 'Cookie: [REDACTED]' https://example.invalid",
    );
    expect(compositeHeadersRecord.evidence).toContain(
      'curl -H"Authorization: [REDACTED]" -b [REDACTED] -u [REDACTED]',
    );
    expect(compositeHeadersRecord.evidence).toContain(
      'AZURE_STORAGE_CONNECTION_STRING=[REDACTED] git checkout -b feat/keep-branch',
    );

    const attachedShortFlagsRecord = recordRetroEntry(directory, {
      source: 'agent',
      type: 'rough-edge',
      component: 'curl-short-flags',
      summary: 'Failed sending attached and bundled short CLI credential arguments',
      evidence: [
        'curl -ualice:localPass99 -bsid=localCookie99 https://example.invalid',
        "curl -sSualice:bundledPass99 -sSb'c1=bundledOne99; c2=bundledTwo99' https://example.invalid",
      ].join('\n'),
    });
    if (!attachedShortFlagsRecord) throw new Error('expected attachedShortFlagsRecord');
    expect(attachedShortFlagsRecord.evidence).not.toContain('alice:localPass99');
    expect(attachedShortFlagsRecord.evidence).not.toContain('localPass99');
    expect(attachedShortFlagsRecord.evidence).not.toContain('localCookie99');
    expect(attachedShortFlagsRecord.evidence).not.toContain('bundledPass99');
    expect(attachedShortFlagsRecord.evidence).not.toContain('bundledOne99');
    expect(attachedShortFlagsRecord.evidence).not.toContain('bundledTwo99');
    expect(attachedShortFlagsRecord.evidence).toContain(
      'curl -u[REDACTED] -b[REDACTED] https://example.invalid',
    );
    expect(attachedShortFlagsRecord.evidence).toContain(
      'curl -sSu[REDACTED] -sSb[REDACTED] https://example.invalid',
    );

    const rawLedger = readFileSync(resolveRetrosPath(directory), 'utf8');
    expect(rawLedger).not.toContain('alice:localPass99');
    expect(rawLedger).not.toContain('localPass99');
    expect(rawLedger).not.toContain('localCookie99');
    expect(rawLedger).not.toContain('bundledPass99');
    expect(rawLedger).not.toContain('bundledOne99');
    expect(rawLedger).not.toContain('bundledTwo99');
    expect(rawLedger).not.toContain('firstCookieSecret123');
    expect(rawLedger).not.toContain('secondCookieSecret456');
    expect(rawLedger).not.toContain('digestHeaderSecret99');
    expect(rawLedger).not.toContain('cookieFlagOne99');
    expect(rawLedger).not.toContain('cookieFlagTwo99');
    expect(rawLedger).not.toContain('curlBasicSecret99');
    expect(rawLedger).not.toContain('connAccountSecret99');
    expect(rawLedger).not.toContain('connSasSecret99');
    expect(rawLedger).not.toContain('dqBtPre99');
    expect(rawLedger).not.toContain('dqBtFirst99');
    expect(rawLedger).not.toContain('dqBtSecond99');
    expect(rawLedger).not.toContain('dqBtSuf99');
    expect(rawLedger).not.toContain('ansiEsc1');
    expect(rawLedger).not.toContain('ansiEsc2Secret99');
    expect(rawLedger).not.toContain('lineContinuedFlagSecret99');
    expect(rawLedger).not.toContain('cmdSubPrefix99');
    expect(rawLedger).not.toContain('tailSecret99');
    expect(rawLedger).not.toContain('outerSub99');
    expect(rawLedger).not.toContain('innerDoubleQuotedSecret99');
    expect(rawLedger).not.toContain('endSub99');
    expect(rawLedger).not.toContain('paramPre99');
    expect(rawLedger).not.toContain('fallbackSecret99');
    expect(rawLedger).not.toContain('paramPost99');
    expect(rawLedger).not.toContain('btPre99');
    expect(rawLedger).not.toContain('backtickSecret99');
    expect(rawLedger).not.toContain('btPost99');
    expect(rawLedger).not.toContain('procSubSecret99');
    expect(rawLedger).not.toContain('multiLineSubshellSecret99');
    expect(rawLedger).not.toContain(awsSecretValue);
    expect(rawLedger).not.toContain('AbCdEfGh');
    expect(rawLedger).not.toContain('customPrefixedApiKey999');
    expect(rawLedger).not.toContain('postgresDbSecret999');
    expect(rawLedger).not.toContain('customSlackToken999');
    expect(rawLedger).not.toContain('azureStorageSecret999');
    expect(rawLedger).not.toContain('cliAwsSecret999');
    expect(rawLedger).not.toContain('cliDbPassword999');
    expect(rawLedger).not.toContain('urlPrefixedSecret99');
    expect(rawLedger).not.toContain('actualSecretSuffix99');
    expect(rawLedger).not.toContain('prefix99');
    expect(rawLedger).not.toContain('midSecret');
    expect(rawLedger).not.toContain('endSecret');
    expect(rawLedger).not.toContain('tailSecret99');
    expect(rawLedger).not.toContain('emptyQuotePrefixSecret99');
    expect(rawLedger).not.toContain('ansiLine2Secret99');
    expect(rawLedger).not.toContain('sPosixSecret99');
    expect(rawLedger).not.toContain('bareUserinfoToken99');
    expect(rawLedger).not.toContain('indexedSecretValue99');
    expect(rawLedger).not.toContain('jvmPropSecret99');
  });

  it('redacts doubly and triply escaped JSON payloads containing embedded quotes and trailing backslashes', () => {
    const keyName = ['pass', 'word'].join('');
    const doubleStringified = JSON.stringify(
      JSON.stringify({
        [keyName]: 'first"secondSecret999',
        secret: String.raw`trailingSlashSecret888\ `.trimEnd(),
        user: 'bob',
      }),
    );
    const tripleStringified = JSON.stringify(
      JSON.stringify(
        JSON.stringify({
          api_key: String.raw`triple"Escaped\Secret777`,
          mode: 'dev',
        }),
      ),
    );

    const escapedRecord = recordRetroEntry(directory, {
      source: 'agent',
      type: 'rough-edge',
      component: 'escaped-json-logger',
      summary: 'Failed parsing nested escaped JSON log payloads and semicolon URL query secrets',
      evidence: [
        doubleStringified,
        tripleStringified,
        'GET https://example.invalid/?password=alpha;betaSecret99,gamma(deltaSecret99)&ok=1#frag',
        '(https://example.invalid/callback#access_token=fragAlpha;fragBetaSecret99)',
      ].join(' '),
    });
    if (!escapedRecord) throw new Error('expected escapedRecord');
    expect(escapedRecord.evidence).not.toContain('first');
    expect(escapedRecord.evidence).not.toContain('secondSecret999');
    expect(escapedRecord.evidence).not.toContain('trailingSlashSecret888');
    expect(escapedRecord.evidence).not.toContain('triple');
    expect(escapedRecord.evidence).not.toContain('Escaped');
    expect(escapedRecord.evidence).not.toContain('Secret777');
    expect(escapedRecord.evidence).not.toContain('alpha');
    expect(escapedRecord.evidence).not.toContain('betaSecret99');
    expect(escapedRecord.evidence).not.toContain('deltaSecret99');
    expect(escapedRecord.evidence).not.toContain('fragAlpha');
    expect(escapedRecord.evidence).not.toContain('fragBetaSecret99');
    expect(escapedRecord.evidence).toContain(String.raw`\"user\":\"bob\"`);
    expect(escapedRecord.evidence).toContain(String.raw`\\\"mode\\\":\\\"dev\\\"`);
    expect(escapedRecord.evidence).toContain(
      'GET https://example.invalid/?password=[REDACTED]&ok=1#frag',
    );
    expect(escapedRecord.evidence).toContain(
      '(https://example.invalid/callback#access_token=[REDACTED])',
    );

    const rawLedger = readFileSync(resolveRetrosPath(directory), 'utf8');
    expect(rawLedger).not.toContain('secondSecret999');
    expect(rawLedger).not.toContain('trailingSlashSecret888');
    expect(rawLedger).not.toContain('Secret777');
    expect(rawLedger).not.toContain('betaSecret99');
    expect(rawLedger).not.toContain('deltaSecret99');
    expect(rawLedger).not.toContain('fragBetaSecret99');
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

  it('compacts repeats at the cap so a new finding is still recorded', () => {
    const repeated = {
      source: 'auto',
      type: 'bug',
      component: 'crashing-hook',
      summary: 'Uncaught TypeError in crashing-hook',
    } as const;
    recordRetroEntry(directory, repeated);
    const ledgerPath = resolveRetrosPath(directory);
    const row = readFileSync(ledgerPath, 'utf8');
    const repeats = Math.floor(MAX_RETRO_LEDGER_BYTES / Buffer.byteLength(row)) - 1;
    writeFileSync(ledgerPath, `${row.repeat(repeats)}unreadable future row\n`, { mode: 0o600 });
    while (statSync(ledgerPath).size + Buffer.byteLength(row) <= MAX_RETRO_LEDGER_BYTES) {
      fs.appendFileSync(ledgerPath, row);
    }
    const before = readRetroRecords(directory)[0]?.occurrences ?? 0;

    const added = recordRetroEntry(directory, {
      source: 'agent',
      type: 'gap',
      component: 'another-hook',
      summary: 'A different finding recorded once the ledger is full',
    });

    expect(added?.occurrences).toBe(1);
    expect(recordRetroEntry(directory, repeated)?.occurrences).toBe(before + 1);
    expect(readRetroRecords(directory)).toHaveLength(2);
    expect(statSync(ledgerPath).size).toBeLessThan(4096);
    expect(statSync(ledgerPath).mode & 0o777).toBe(0o600);
    expect(readFileSync(ledgerPath, 'utf8')).toContain('unreadable future row');
    expect(
      readdirSync(nodePath.dirname(ledgerPath)).filter(name => name !== 'config.json'),
    ).toEqual(['retros.jsonl']);
  });

  it.each([
    ['hyphenated', 'ab-'.repeat(20_000)],
    ['dotted', 'ab.'.repeat(20_000)],
    ['credential-word', 'token-'.repeat(5000)],
    ['spaced', `${'ab-'.repeat(1000)} `.repeat(20)],
  ])('redacts long %s evidence without stalling the hook', (_name, evidence) => {
    const startedAt = performance.now();
    const record = recordRetroEntry(directory, {
      source: 'agent',
      type: 'bug',
      component: 'slow-redaction',
      summary: 'Long evidence',
      evidence: `token=firstSecret99 ${evidence}`,
    });
    expect(performance.now() - startedAt).toBeLessThan(2000);
    expect(record?.evidence).toMatch(/^token=\[REDACTED\]/u);
  });

  it('never keeps a credential fragment cut off by the input bound', () => {
    const record = recordRetroEntry(directory, {
      source: 'agent',
      type: 'bug',
      component: 'bounded-input',
      summary: 'Credential at the boundary',
      evidence: `password="${'a'.repeat(4000)}" ${'z'.repeat(40)} ${['ghp', 'SplitSecret'.repeat(10)].join('_')}`,
    });
    expect(record?.evidence).toContain('password=[REDACTED]');
    expect(record?.evidence).not.toContain('SplitSecret');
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
    // Throw at the host boundary after project selection. Damaged pending lists now block normally.
    const fault = nodePath.join(directory, 'broken-host.ts');
    writeFileSync(
      fault,
      `
      const stdin = Bun.stdin;
      const decode = stdin.json.bind(stdin);
      stdin.json = async () => Object.defineProperty(await decode(), 'turn_id', {
        get() { throw new TypeError('Host turn unavailable'); },
      });
    `,
    );
    const codexStopHook = nodePath.resolve(
      import.meta.dirname,
      '../../templates/hooks/codex/stop.ts',
    );
    const env = { ...process.env };
    delete env.CLAUDE_PROJECT_DIR;

    const result = spawnSync('bun', ['--preload', fault, codexStopHook], {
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

  it('attributes cursor/stop.ts crashes to grok when GROK_PLUGIN_ROOT is active', () => {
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
      '../../templates/hooks/grok/stop.ts',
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
      agent: 'grok',
      component: 'cursor-stop',
    });
  });

  it('redacts compound escaped-quote shell arguments and commands embedded in JSON or escaped JSON', () => {
    const pwdFlag = ['--pass', 'word'].join('');
    const first = recordRetroEntry(directory, {
      source: 'agent',
      type: 'rough-edge',
      component: 'auth-cli',
      summary: String.raw`tool ${pwdFlag}=\"first\"tailSecret99 --mode fast`,
      evidence: [
        String.raw`tool ${pwdFlag}=\"\"emptyPrefixTail99 --token=head\"mid space\"midTailSecret99 --api-key=mid\"singleQuoteSecret99 --mode fast`,
        String.raw`curl -u \"alice\":\"first\"curlTailSecret99 https://example.com`,
        `{"cmd":"tool ${pwdFlag}=jsonEmbeddedSecret99","user":"alice"}`,
        String.raw`{\"cmd\":\"tool ${pwdFlag}=\\\"first\\\"nestedTailSecret99\",\"user\":\"bob\"}`,
        '[info] Cookie: sid=prefix]tailSecret99; sid2=otherSecret99',
        'headers: { Cookie: sid=flow]Secret99; sid2=flow2Secret99 }',
        "api_key: first'part\n  secondYamlPlainSecret99\nuser: alice",
        'https://admin:first@secondUrlSecret99@example.invalid/path',
      ].join('\n'),
    });
    if (!first) throw new Error('expected first');

    expect(first.summary).toBe(`tool ${pwdFlag}=[REDACTED] --mode fast`);
    expect(first.evidence).toContain(
      `tool ${pwdFlag}=[REDACTED] --token=[REDACTED] --api-key=[REDACTED] --mode fast`,
    );
    expect(first.evidence).toContain('curl -u [REDACTED] https://example.com');
    expect(first.evidence).toContain(`{"cmd":"tool ${pwdFlag}=[REDACTED]","user":"alice"}`);
    expect(first.evidence).toContain(
      String.raw`{\"cmd\":\"tool ${pwdFlag}=[REDACTED]\",\"user\":\"bob\"}`,
    );
    expect(first.evidence).toContain('[info] Cookie: [REDACTED]');
    expect(first.evidence).toContain('headers: { Cookie: [REDACTED] }');
    expect(first.evidence).toContain('api_key: [REDACTED] user: alice');
    expect(first.evidence).toContain('https://[REDACTED]@example.invalid/path');

    const dotenvRecord = recordRetroEntry(directory, {
      source: 'agent',
      type: 'rough-edge',
      component: 'dotenv-cli',
      summary: 'PASSWORD=correct horse --battery stapleSummary99',
      evidence: [
        'PASSWORD=correct horse --battery stapleDotenv99',
        'PASSWORD=Bearer tokSecret99 remainingDotenvSecret99',
        'PASSWORD=[REDACTED]gluedDotenvSecret99',
        "export API_KEY=multi word it's $(subSecret99) extra=dotenvTailSecret99",
        'SECRET_KEY=continued dotenv \\\n  --flag continuedDotenvSecret99',
        "password: plain yaml it's --yaml-flag plainYamlSingleLineSecret99",
        'Authorization: Digest username="alice", response="digestResponseSecret99"',
        'Authorization: [REDACTED]"alice", response="preRedactedDigestSecret99"',
      ].join('\n'),
    });
    if (!dotenvRecord) throw new Error('expected dotenvRecord');
    expect(dotenvRecord.summary).toBe('PASSWORD=[REDACTED]');
    expect(dotenvRecord.evidence).toBe(
      'PASSWORD=[REDACTED] PASSWORD=[REDACTED] PASSWORD=[REDACTED] export API_KEY=[REDACTED] SECRET_KEY=[REDACTED] password: [REDACTED] Authorization: [REDACTED] Authorization: [REDACTED]',
    );
    expect(
      recordRetroEntry(directory, {
        source: 'agent',
        type: 'rough-edge',
        component: dotenvRecord.component,
        summary: dotenvRecord.summary,
        evidence: dotenvRecord.evidence,
      }),
    ).toMatchObject({
      id: dotenvRecord.id,
      summary: dotenvRecord.summary,
      evidence: dotenvRecord.evidence,
      occurrences: 2,
    });

    const versionMetadataRecord = recordRetroEntry(directory, {
      source: 'agent',
      type: 'bug',
      component: 'version-guard',
      summary: 'Rejects secret-bearing version metadata',
      version: 'password=versionSecret99',
      agent: 'password=agentSecret99' as unknown as 'codex',
    });
    if (!versionMetadataRecord) throw new Error('expected versionMetadataRecord');
    expect(versionMetadataRecord.version ?? '').not.toContain('versionSecret99');
    expect(versionMetadataRecord.agent).not.toContain('agentSecret99');

    const second = recordRetroEntry(directory, {
      source: 'agent',
      type: 'rough-edge',
      component: first.component,
      summary: first.summary,
      evidence: first.evidence,
    });
    expect(second).toMatchObject({
      id: first.id,
      summary: first.summary,
      evidence: first.evidence,
      occurrences: 2,
    });

    const rawLedger = readFileSync(resolveRetrosPath(directory), 'utf8');
    for (const leaked of [
      'tailSecret99',
      'emptyPrefixTail99',
      'mid space',
      'midTailSecret99',
      'singleQuoteSecret99',
      'curlTailSecret99',
      'jsonEmbeddedSecret99',
      'nestedTailSecret99',
      'otherSecret99',
      'flow]Secret99',
      'flow2Secret99',
      'secondYamlPlainSecret99',
      'secondUrlSecret99',
      'horse',
      '--battery',
      'stapleSummary99',
      'stapleDotenv99',
      'subSecret99',
      'dotenvTailSecret99',
      'continuedDotenvSecret99',
      'plainYamlSingleLineSecret99',
      'remainingDotenvSecret99',
      'digestResponseSecret99',
      'preRedactedDigestSecret99',
      'versionSecret99',
      'agentSecret99',
    ]) {
      expect(rawLedger).not.toContain(leaked);
    }
  });

  it('captures real subprocess hook crashes across Claude, Cursor, Antigravity, and OpenCode entry points', async () => {
    const strippedKeys = new Set([
      'SAFEWORD_AGENT_RUNTIME',
      'CLAUDE_PROJECT_DIR',
      'CLAUDECODE',
      'CLAUDE_CODE_ENTRYPOINT',
      'CODEX_THREAD_ID',
      'CODEX_CI',
      'CURSOR_PLUGIN_ROOT',
      'CURSOR_TRACE_ID',
      'GROK_PLUGIN_ROOT',
      'GROK_HOME',
      'OPENCODE',
      'OPENCODE_CONFIG_DIR',
      'ANTIGRAVITY_AGENT',
      'ANTIGRAVITY_CLI_ALIAS',
      'ANTIGRAVITY_CONVERSATION_ID',
    ]);
    const cleanEnvironment = (): NodeJS.ProcessEnv =>
      Object.fromEntries(Object.entries(process.env).filter(([key]) => !strippedKeys.has(key)));

    // 1. Claude (`stop-quality.ts`)
    const claudeProject = nodePath.join(directory, 'host-claude');
    mkdirSync(nodePath.join(claudeProject, '.safeword'), { recursive: true });
    mkdirSync(nodePath.join(claudeProject, '.project'), { recursive: true });
    writeFileSync(nodePath.join(claudeProject, '.safeword', 'enrolled'), '1\n');
    const stopQualityHook = nodePath.resolve(
      import.meta.dirname,
      '../../templates/hooks/stop-quality.ts',
    );
    const claudeResult = spawnSync('bun', [stopQualityHook], {
      cwd: claudeProject,
      env: { ...cleanEnvironment(), CLAUDECODE: '1', CLAUDE_PROJECT_DIR: claudeProject },
      input: JSON.stringify({
        session_id: 'c1',
        cwd: claudeProject,
        stop_hook_active: false,
        transcript_path: {},
      }),
      encoding: 'utf8',
    });
    expect(claudeResult.status).toBe(0);
    expect(readRetroRecords(claudeProject)).toMatchObject([
      { source: 'auto', type: 'bug', agent: 'claude', component: 'stop-quality' },
    ]);

    // 2. Cursor (`cursor/stop.ts` without Grok markers)
    const cursorProject = nodePath.join(directory, 'host-cursor');
    mkdirSync(nodePath.join(cursorProject, '.safeword'), { recursive: true });
    writeFileSync(
      nodePath.join(cursorProject, '.safeword', 'config.json'),
      JSON.stringify({ architectureReviewGate: true }),
    );
    const cursorTicket = nodePath.join(cursorProject, '.project', 'tickets', 'CUR1-crash');
    mkdirSync(nodePath.join(cursorTicket, 'impl-plan.md'), { recursive: true });
    writeFileSync(
      nodePath.join(cursorTicket, 'ticket.md'),
      '---\nid: CUR1\ntype: feature\nstatus: in_progress\nphase: verify\n---\n',
    );
    writeFileSync(nodePath.join(cursorTicket, 'spec.md'), '# Spec\n');
    writeFileSync(
      nodePath.join(cursorProject, '.project', 'quality-state-cursor-cur1.json'),
      JSON.stringify({ activeTicket: 'CUR1' }),
    );
    const cursorStopHook = nodePath.resolve(
      import.meta.dirname,
      '../../templates/hooks/grok/stop.ts',
    );
    const cursorResult = spawnSync('bun', [cursorStopHook], {
      cwd: tmpdir(),
      env: cleanEnvironment(),
      input: JSON.stringify({
        workspace_roots: [cursorProject],
        status: 'completed',
        conversation_id: 'cur1',
      }),
      encoding: 'utf8',
    });
    expect(cursorResult.status).toBe(0);
    expect(readRetroRecords(cursorProject)).toMatchObject([
      { source: 'auto', type: 'bug', agent: 'grok', component: 'cursor-stop' },
    ]);

    // 3. Antigravity (`safeword hook portable quality.stop-continuation` invoked from tmpdir())
    const antigravityProject = nodePath.join(directory, 'host-antigravity');
    mkdirSync(nodePath.join(antigravityProject, '.safeword'), { recursive: true });
    mkdirSync(nodePath.join(antigravityProject, '.project'), { recursive: true });
    writeFileSync(nodePath.join(antigravityProject, '.safeword', 'enrolled'), '1\n');
    writeFileSync(
      nodePath.join(antigravityProject, '.safeword', 'config.json'),
      JSON.stringify({ installAgents: 'antigravity' }),
    );
    const cliEntrypoint = nodePath.resolve(import.meta.dirname, '../../src/cli.ts');
    const antigravityResult = spawnSync(
      'bun',
      [cliEntrypoint, 'hook', 'portable', 'quality.stop-continuation'],
      {
        cwd: tmpdir(),
        env: cleanEnvironment(),
        input: JSON.stringify({
          cwd: antigravityProject,
          session_id: 'agy1',
          transcript_path: {},
          hook_event_name: 'Stop',
          continuation_active: false,
        }),
        encoding: 'utf8',
      },
    );
    expect(antigravityResult.status).toBe(0);
    expect(readRetroRecords(antigravityProject)).toMatchObject([
      { source: 'auto', type: 'bug', agent: 'antigravity', component: 'stop-quality' },
    ]);

    // 3b. Antigravity child hook startup failure before installCrashCapture executes
    // (e.g. broken module import during loading) must still be recorded by parent
    // while confirmed child crashes on PreToolUse remain deduplicated to 1 entry.
    const antigravityStartupProject = nodePath.join(directory, 'host-antigravity-startup');
    mkdirSync(nodePath.join(antigravityStartupProject, '.safeword'), { recursive: true });
    writeFileSync(nodePath.join(antigravityStartupProject, '.safeword', 'SAFEWORD.md'), '# ok\n');
    writeFileSync(
      nodePath.join(antigravityStartupProject, '.safeword', 'config.json'),
      JSON.stringify({ installAgents: 'antigravity' }),
    );
    const brokenPluginRoot = nodePath.join(directory, 'broken-antigravity-plugin');
    mkdirSync(nodePath.join(brokenPluginRoot, 'templates', 'hooks'), { recursive: true });
    writeFileSync(
      nodePath.join(brokenPluginRoot, 'templates', 'hooks', 'stop-quality.ts'),
      "import './missing-module-that-does-not-exist.ts';\n",
    );
    const { dispatchPortableHook } = await import('../../src/antigravity/hooks.js');
    expect(() =>
      dispatchPortableHook(
        'quality.stop-continuation',
        {
          cwd: antigravityStartupProject,
          session_id: 'agy-startup',
          hook_event_name: 'Stop',
          continuation_active: false,
        },
        brokenPluginRoot,
      ),
    ).toThrow();
    expect(readRetroRecords(antigravityStartupProject)).toMatchObject([
      {
        source: 'auto',
        type: 'bug',
        agent: 'antigravity',
        component: 'stop-quality',
        summary: 'Uncaught startup failure in stop-quality',
      },
    ]);

    const antigravityPreCrashProject = nodePath.join(directory, 'host-antigravity-pre-dedup');
    mkdirSync(nodePath.join(antigravityPreCrashProject, '.safeword'), { recursive: true });
    writeFileSync(nodePath.join(antigravityPreCrashProject, '.safeword', 'SAFEWORD.md'), '# ok\n');
    writeFileSync(
      nodePath.join(antigravityPreCrashProject, '.safeword', 'config.json'),
      JSON.stringify({ installAgents: 'antigravity' }),
    );
    const antigravityTicketDirectory = nodePath.join(
      antigravityPreCrashProject,
      '.project',
      'tickets',
      'AGY1-crash',
      'ticket.md',
    );
    mkdirSync(antigravityTicketDirectory, { recursive: true });
    const antigravityPreResult = spawnSync(
      'bun',
      [cliEntrypoint, 'hook', 'portable', 'quality.pre-tool'],
      {
        cwd: tmpdir(),
        env: cleanEnvironment(),
        input: JSON.stringify({
          cwd: antigravityPreCrashProject,
          session_id: 'agy-pre',
          hook_event_name: 'PreToolUse',
          tool_name: 'edit_file',
          tool_input: {
            Path: antigravityTicketDirectory,
            Target: 'status: in_progress',
            Replacement: 'status: done',
          },
        }),
        encoding: 'utf8',
      },
    );
    expect(antigravityPreResult.status).toBe(0);
    expect(JSON.parse(antigravityPreResult.stdout)).toMatchObject({ decision: 'deny' });
    expect(readRetroRecords(antigravityPreCrashProject)).toEqual([
      expect.objectContaining({
        source: 'auto',
        type: 'bug',
        agent: 'antigravity',
        component: 'pre-tool-quality',
        occurrences: 1,
      }),
    ]);

    // 4. OpenCode (`dist/opencode/dispatcher.js` both `--observe-ticket` and `pre-tool-use`)
    const openCodeProject = nodePath.join(directory, 'host-opencode');
    mkdirSync(nodePath.join(openCodeProject, '.safeword'), { recursive: true });
    writeFileSync(nodePath.join(openCodeProject, '.safeword', 'enrolled'), '1\n');
    const openCodeTicketDirectory = nodePath.join(
      openCodeProject,
      '.project',
      'tickets',
      'OC1-crash',
      'ticket.md',
    );
    mkdirSync(openCodeTicketDirectory, { recursive: true });
    const openCodeDispatcher = nodePath.resolve(
      import.meta.dirname,
      '../../dist/opencode/dispatcher.js',
    );
    const observeCrash = spawnSync('bun', [openCodeDispatcher, '--observe-ticket'], {
      cwd: openCodeProject,
      env: cleanEnvironment(),
      input: '{malformed-json',
      encoding: 'utf8',
    });
    expect(observeCrash.status).toBe(0);
    const preToolCrash = spawnSync('bun', [openCodeDispatcher], {
      cwd: openCodeProject,
      env: cleanEnvironment(),
      input: JSON.stringify({
        cwd: openCodeProject,
        session_id: 'oc1',
        tool_name: 'Edit',
        tool_input: {
          file_path: openCodeTicketDirectory,
          old_string: 'phase: intake',
          new_string: 'phase: implement',
        },
      }),
      encoding: 'utf8',
    });
    expect(preToolCrash.status).toBe(2);
    expect(readRetroRecords(openCodeProject)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: 'auto',
          type: 'bug',
          agent: 'opencode',
          component: 'opencode-dispatcher',
        }),
        expect.objectContaining({
          source: 'auto',
          type: 'bug',
          agent: 'opencode',
          component: 'pre-tool-quality',
        }),
      ]),
    );
  });
});
