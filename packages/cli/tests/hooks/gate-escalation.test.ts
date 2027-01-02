/**
 * In-session 2x+ gate-bounce local retro capture vs cross-session persistent counters.
 * `recordFailure` captures a local `rough-edge` entry when the same gate pattern blocks
 * 2x+ within one session (once per session/pattern episode), while single blocks across
 * separate sessions increment only `failure-counts.json` without emitting a false
 * "Repeated gate block in one session" retro entry.
 */

import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  ESCALATION_THRESHOLD,
  featurePausePath,
  getCounterFilePath,
  pausedFeatures,
  readCounters,
  readSessionState,
  recordFailure,
  sessionStatePathForKey,
  writeCounters,
} from '../../templates/hooks/lib/quality-state.js';
import { resolveRunIdentity } from '../../templates/hooks/lib/run-identity.js';
import {
  readRetroRecords,
  recordRetroEntry,
  resolveRetrosPath,
} from '../../templates/hooks/lib/self-report.js';

const POST_TOOL_HOOK = nodePath.resolve(
  import.meta.dirname,
  '../../templates/hooks/post-tool-quality.ts',
);
const PRE_TOOL_HOOK = nodePath.resolve(
  import.meta.dirname,
  '../../templates/hooks/pre-tool-quality.ts',
);
const PROMPT_QUESTIONS_HOOK = nodePath.resolve(
  import.meta.dirname,
  '../../templates/hooks/prompt-questions.ts',
);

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
    expect(readRetroRecords(projectDirectory)).toHaveLength(0);

    recordFailure(projectDirectory, 's1', 'loc');
    const afterSecondBounce = readRetroRecords(projectDirectory);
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
    expect(readRetroRecords(projectDirectory)[0]?.occurrences).toBe(1);

    // A second session also bouncing 2x+ increments occurrences to 2.
    recordFailure(projectDirectory, 's2', 'loc');
    expect(readRetroRecords(projectDirectory)[0]?.occurrences).toBe(1);
    recordFailure(projectDirectory, 's2', 'loc');
    expect(readRetroRecords(projectDirectory)[0]?.occurrences).toBe(2);
  });

  it('does not emit an in-session gate-bounce retro record for single blocks across separate sessions', () => {
    for (let i = 1; i <= ESCALATION_THRESHOLD + 1; i++) {
      recordFailure(projectDirectory, `separate-${i}`, 'loc');
    }

    expect(readRetroRecords(projectDirectory)).toHaveLength(0);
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
    expect(readRetroRecords(projectDirectory)).toMatchObject([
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
    expect(readRetroRecords(projectDirectory)[0]?.occurrences).toBe(2);
    expect(readCounters(projectDirectory).loc?.count).toBe(2);

    // Six simultaneous single blocks across distinct sessions increment counters without escalating.
    await Promise.all(
      Array.from({ length: 6 }, (_, index) => runConcurrentFailure(`s-distinct-${String(index)}`)),
    );
    expect(readRetroRecords(projectDirectory)[0]?.occurrences).toBe(2);
    expect(readCounters(projectDirectory).loc?.count).toBe(8);
  });

  it('keeps claude-scoped state unshadowed across PostToolUse and UserPromptSubmit while ignoring narrative skip prose', () => {
    expect(spawnSync('git', ['init', '-q'], { cwd: projectDirectory }).status).toBe(0);
    writeFileSync(nodePath.join(projectDirectory, '.safeword', 'enrolled'), '1\n');
    writeFileSync(nodePath.join(projectDirectory, 'README.md'), '# test\n');
    expect(spawnSync('git', ['add', 'README.md'], { cwd: projectDirectory }).status).toBe(0);
    expect(
      spawnSync(
        'git',
        ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'init'],
        { cwd: projectDirectory, env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' } },
      ).status,
    ).toBe(0);

    const ticketDirectory = nodePath.join(projectDirectory, '.project', 'tickets', 'T1-demo');
    mkdirSync(ticketDirectory, { recursive: true });
    const ticketFile = nodePath.join(ticketDirectory, 'ticket.md');
    writeFileSync(
      ticketFile,
      '---\nid: T1\nslug: demo\ntype: feature\nstatus: in_progress\nphase: define-behavior\n---\n',
    );
    const specFile = nodePath.join(ticketDirectory, 'spec.md');
    const dimensionsFile = nodePath.join(ticketDirectory, 'dimensions.md');

    const scopedPath = sessionStatePathForKey(projectDirectory, 'claude-sid1');
    const rawPath = sessionStatePathForKey(projectDirectory, 'sid1');
    writeFileSync(
      scopedPath,
      JSON.stringify({
        locSinceCommit: 0,
        lastCommitHash: '',
        activeTicket: 'T1',
        recentFailures: [{ pattern: 'loc', timestamp: '2026-01-01T00:00:00.000Z' }],
        incrementedPatterns: ['loc'],
        escalatedPatterns: ['loc'],
      }),
    );

    const hookEnvironment: NodeJS.ProcessEnv = {
      ...process.env,
      CLAUDE_PROJECT_DIR: projectDirectory,
    };
    delete hookEnvironment.SAFEWORD_AGENT_RUNTIME;

    // 1. Narrative prose mentioning `skip:` in spec.md must not record a skip override or shadow claude-sid1.
    const proseNote =
      'Either enumerate dimensions or write `skip: <reason>`; avoid casual skip: shortcuts.';
    writeFileSync(specFile, proseNote);
    const prosePost = spawnSync('bun', [POST_TOOL_HOOK], {
      cwd: projectDirectory,
      env: hookEnvironment,
      input: JSON.stringify({
        session_id: 'sid1',
        cwd: projectDirectory,
        tool_name: 'Write',
        tool_input: { file_path: specFile, content: proseNote },
      }),
      encoding: 'utf8',
    });
    expect(prosePost.status).toBe(0);
    expect(existsSync(rawPath)).toBe(false);
    expect(readRetroRecords(projectDirectory)).toHaveLength(0);

    // 2. UserPromptSubmit (`prompt-questions.ts`) also updates claude-sid1 without shadowing or dropping failure state.
    const promptRun = spawnSync('bun', [PROMPT_QUESTIONS_HOOK], {
      cwd: projectDirectory,
      env: hookEnvironment,
      input: JSON.stringify({ session_id: 'sid1', cwd: projectDirectory, prompt: 'continue' }),
      encoding: 'utf8',
    });
    expect(promptRun.status).toBe(0);
    expect(existsSync(rawPath)).toBe(false);
    expect(readSessionState(projectDirectory, 'sid1')).toMatchObject({
      activeTicket: 'T1',
      incrementedPatterns: ['loc'],
      escalatedPatterns: ['loc'],
      lastPromptReminderKey: expect.any(String),
    });

    // 3. Real structured `skip: <reason>` declaration in dimensions.md records a skip override.
    const realSkip = 'skip: single boolean flag with no combinatorial interaction';
    writeFileSync(dimensionsFile, `${realSkip}\n`);
    const skipPost = spawnSync('bun', [POST_TOOL_HOOK], {
      cwd: projectDirectory,
      env: hookEnvironment,
      input: JSON.stringify({
        session_id: 'sid1',
        cwd: projectDirectory,
        tool_name: 'Write',
        tool_input: { file_path: dimensionsFile, content: `${realSkip}\n` },
      }),
      encoding: 'utf8',
    });
    expect(skipPost.status).toBe(0);
    expect(readRetroRecords(projectDirectory)).toMatchObject([
      {
        source: 'auto',
        type: 'rough-edge',
        component: 'dimensions.md',
        summary: 'Used skip override on dimensions.md',
      },
    ]);
  });

  it('recovers a freshly orphaned dead-PID lock within the acquire window and skips unlocked counter overwrites', () => {
    // 1. Fresh (un-aged) dead-PID lock on retros.jsonl recovers within LOCK_ACQUIRE_TIMEOUT_MS.
    const ledgerPath = resolveRetrosPath(projectDirectory);
    mkdirSync(nodePath.dirname(ledgerPath), { recursive: true });
    const ledgerLock = `${ledgerPath}.lock`;
    mkdirSync(ledgerLock, { mode: 0o700 });
    writeFileSync(nodePath.join(ledgerLock, 'owner-999999-fresh-crash'), '999999\n', {
      mode: 0o600,
    });

    const recorded = recordRetroEntry(projectDirectory, {
      source: 'agent',
      type: 'bug',
      component: 'lock-recovery',
      summary: 'Reclaimed fresh dead-PID lock without waiting 5s',
    });
    expect(recorded?.component).toBe('lock-recovery');

    // 2. When a live PID holds the counter lock, writeCounters refuses an unlocked clobber.
    recordFailure(projectDirectory, 'c1', 'loc');
    expect(readCounters(projectDirectory).loc?.count).toBe(1);
    const counterPath = getCounterFilePath(projectDirectory);
    const canonicalCounterLock = `${nodePath.join(
      realpathSync(nodePath.dirname(counterPath)),
      nodePath.basename(counterPath),
    )}.lock`;
    mkdirSync(canonicalCounterLock, { mode: 0o700 });
    writeFileSync(
      nodePath.join(canonicalCounterLock, `owner-${String(process.pid)}-held`),
      `${String(process.pid)}\n`,
      { mode: 0o600 },
    );
    try {
      writeCounters(projectDirectory, {});
      expect(readCounters(projectDirectory).loc?.count).toBe(1);
    } finally {
      rmSync(canonicalCounterLock, { recursive: true, force: true });
    }
  });

  it('preserves every owed done gate across concurrent PostToolUse closing edits in one session', async () => {
    expect(spawnSync('git', ['init', '-q'], { cwd: projectDirectory }).status).toBe(0);
    writeFileSync(nodePath.join(projectDirectory, '.safeword', 'enrolled'), '1\n');
    writeFileSync(nodePath.join(projectDirectory, 'README.md'), '# test\n');
    expect(spawnSync('git', ['add', 'README.md'], { cwd: projectDirectory }).status).toBe(0);
    expect(
      spawnSync(
        'git',
        ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'init'],
        { cwd: projectDirectory, env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' } },
      ).status,
    ).toBe(0);

    const closeTickets = ['T10', 'T11', 'T12', 'T13'];
    const ticketFiles = closeTickets.map(ticketId => {
      const folder = nodePath.join(
        projectDirectory,
        '.project',
        'tickets',
        `${ticketId}-concurrent`,
      );
      mkdirSync(folder, { recursive: true });
      const file = nodePath.join(folder, 'ticket.md');
      writeFileSync(
        file,
        `---\nid: ${ticketId}\nslug: concurrent\ntype: task\nstatus: done\nphase: done\n---\n`,
      );
      return { ticketId, file };
    });

    const hookEnvironment: NodeJS.ProcessEnv = {
      ...process.env,
      CLAUDE_PROJECT_DIR: projectDirectory,
    };
    delete hookEnvironment.SAFEWORD_AGENT_RUNTIME;

    await Promise.all(
      ticketFiles.map(
        ({ file }) =>
          new Promise<void>((resolve, reject) => {
            const child = spawn('bun', [POST_TOOL_HOOK], {
              cwd: projectDirectory,
              env: hookEnvironment,
              stdio: ['pipe', 'ignore', 'inherit'],
            });
            child.on('error', reject);
            child.on('exit', code => {
              if (code === 0) resolve();
              else reject(new Error(`exit ${String(code)}`));
            });
            child.stdin.end(
              JSON.stringify({
                session_id: 's-concurrent-close',
                cwd: projectDirectory,
                tool_name: 'Edit',
                tool_input: {
                  file_path: file,
                  old_string: 'status: in_progress',
                  new_string: 'status: done',
                },
              }),
            );
          }),
      ),
    );

    const finalState = readSessionState(projectDirectory, 's-concurrent-close');
    expect(new Set(finalState?.doneGateOwedTickets)).toEqual(new Set(closeTickets));
    expect(finalState?.doneGateOwedTickets).toHaveLength(closeTickets.length);
  });

  it('captures 2x+ PreToolUse gate bounces under Codex Desktop CODEX_THREAD_ID when session_id is omitted', () => {
    writeFileSync(nodePath.join(projectDirectory, '.safeword', 'enrolled'), '1\n');
    const featureFolder = nodePath.join(projectDirectory, '.project', 'tickets', 'F1-codex');
    mkdirSync(featureFolder, { recursive: true });
    writeFileSync(
      nodePath.join(featureFolder, 'ticket.md'),
      '---\nid: F1\nslug: codex\ntype: feature\nstatus: in_progress\nphase: implement\n---\n',
    );
    writeFileSync(
      sessionStatePathForKey(projectDirectory, 'codex-thread-99'),
      JSON.stringify({
        locSinceCommit: 0,
        lastCommitHash: '',
        activeTicket: 'F1',
        recentFailures: [],
        incrementedPatterns: [],
      }),
    );

    const codexEnvironment: NodeJS.ProcessEnv = {
      ...process.env,
      CLAUDE_PROJECT_DIR: projectDirectory,
      SAFEWORD_AGENT_RUNTIME: 'codex',
      CODEX_THREAD_ID: 'thread-99',
    };
    const appTarget = nodePath.join(projectDirectory, 'src', 'app.ts');
    const runPreTool = () =>
      spawnSync('bun', [PRE_TOOL_HOOK], {
        cwd: projectDirectory,
        env: codexEnvironment,
        input: JSON.stringify({
          cwd: projectDirectory,
          tool_name: 'Write',
          tool_input: { file_path: appTarget, content: 'export const x = 1;\n' },
        }),
        encoding: 'utf8',
      });

    const firstAttempt = runPreTool();
    expect(firstAttempt.status).toBe(0);
    expect(firstAttempt.stdout).toContain('"permissionDecision":"deny"');
    expect(readRetroRecords(projectDirectory)).toHaveLength(0);

    const secondAttempt = runPreTool();
    expect(secondAttempt.status).toBe(0);
    expect(secondAttempt.stdout).toContain('"permissionDecision":"deny"');
    expect(readRetroRecords(projectDirectory)).toMatchObject([
      {
        source: 'auto',
        type: 'rough-edge',
        agent: 'codex',
        component: 'quality-gate',
        summary: 'Repeated gate block in one session: implement-without-test-definitions',
        occurrences: 1,
      },
    ]);
    expect(readCounters(projectDirectory)['implement-without-test-definitions']?.count).toBe(1);
  });

  it('converges concurrent fresh-session writes from raw Claude session ids and Claude RunIdentity onto one lock and state file', async () => {
    const qualityStateModule = nodePath.resolve(
      import.meta.dirname,
      '../../templates/hooks/lib/quality-state.ts',
    );
    const runIdentityModule = nodePath.resolve(
      import.meta.dirname,
      '../../templates/hooks/lib/run-identity.ts',
    );
    const rawWorkerScript = [
      `import { updateSessionState } from ${JSON.stringify(qualityStateModule)};`,
      `updateSessionState(${JSON.stringify(projectDirectory)}, 'fresh-s1', state => {`,
      `  state.doneGateOwedTickets = ['T-RAW'];`,
      `});`,
    ].join('\n');
    const scopedWorkerScript = [
      `import { recordFailure } from ${JSON.stringify(qualityStateModule)};`,
      `import { resolveRunIdentity } from ${JSON.stringify(runIdentityModule)};`,
      `const identity = resolveRunIdentity({ session_id: 'fresh-s1' }, { runtime: 'claude' });`,
      `recordFailure(${JSON.stringify(projectDirectory)}, identity, 'loc-exceeded');`,
    ].join('\n');

    const env = { ...process.env };
    delete env.SAFEWORD_AGENT_RUNTIME;

    await Promise.all(
      [rawWorkerScript, scopedWorkerScript].map(
        script =>
          new Promise<void>((resolve, reject) => {
            const child = spawn('bun', ['-e', script], {
              cwd: projectDirectory,
              env,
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

    const rawPath = sessionStatePathForKey(projectDirectory, 'fresh-s1');
    const scopedPath = sessionStatePathForKey(projectDirectory, 'claude-fresh-s1');
    expect(existsSync(rawPath)).toBe(true);
    expect(existsSync(scopedPath)).toBe(false);

    const claudeIdentity = resolveRunIdentity({ session_id: 'fresh-s1' }, { runtime: 'claude' });
    expect(readSessionState(projectDirectory, 'fresh-s1')).toMatchObject({
      doneGateOwedTickets: ['T-RAW'],
      incrementedPatterns: ['loc-exceeded'],
    });
    expect(readSessionState(projectDirectory, claudeIdentity)).toMatchObject({
      doneGateOwedTickets: ['T-RAW'],
      incrementedPatterns: ['loc-exceeded'],
    });
  });

  it('records 2x+ intake gate bounces across direct Write and Bash shell-write attempts in one session', () => {
    expect(spawnSync('git', ['init', '-q'], { cwd: projectDirectory }).status).toBe(0);
    writeFileSync(nodePath.join(projectDirectory, '.safeword', 'SAFEWORD.md'), '# enrolled\n');
    const ticketDirectory = nodePath.join(projectDirectory, '.project', 'tickets', 'INTK1-freeze');
    mkdirSync(ticketDirectory, { recursive: true });
    writeFileSync(
      nodePath.join(ticketDirectory, 'ticket.md'),
      '---\nid: INTK1\ntype: feature\nstatus: in_progress\nphase: intake\n---\n',
    );
    writeFileSync(
      sessionStatePathForKey(projectDirectory, 'intake-session'),
      JSON.stringify({
        locSinceCommit: 0,
        lastCommitHash: '',
        activeTicket: 'INTK1',
        recentFailures: [],
        incrementedPatterns: [],
      }),
    );

    const hookEnvironment: NodeJS.ProcessEnv = {
      ...process.env,
      CLAUDE_PROJECT_DIR: projectDirectory,
    };
    delete hookEnvironment.SAFEWORD_AGENT_RUNTIME;

    const appFile = nodePath.join(projectDirectory, 'src', 'feature.ts');
    const firstWrite = spawnSync('bun', [PRE_TOOL_HOOK], {
      cwd: projectDirectory,
      env: hookEnvironment,
      input: JSON.stringify({
        session_id: 'intake-session',
        cwd: projectDirectory,
        tool_name: 'Write',
        tool_input: { file_path: appFile, content: 'export const ready = true;\n' },
      }),
      encoding: 'utf8',
    });
    expect(firstWrite.status).toBe(0);
    expect(firstWrite.stdout).toContain('"permissionDecision":"deny"');
    expect(readSessionState(projectDirectory, 'intake-session')).toMatchObject({
      incrementedPatterns: ['intake-code-freeze'],
      recentFailures: [expect.objectContaining({ pattern: 'intake-code-freeze' })],
    });
    expect(readRetroRecords(projectDirectory)).toHaveLength(0);

    const secondShellWrite = spawnSync('bun', [PRE_TOOL_HOOK], {
      cwd: projectDirectory,
      env: hookEnvironment,
      input: JSON.stringify({
        session_id: 'intake-session',
        cwd: projectDirectory,
        tool_name: 'Bash',
        tool_input: { command: 'cp /tmp/source.ts src/feature.ts' },
      }),
      encoding: 'utf8',
    });
    expect(secondShellWrite.status).toBe(0);
    expect(secondShellWrite.stdout).toContain('"permissionDecision":"deny"');
    expect(readRetroRecords(projectDirectory)).toMatchObject([
      {
        source: 'auto',
        type: 'rough-edge',
        component: 'quality-gate',
        summary: 'Repeated gate block in one session: intake-code-freeze',
        occurrences: 1,
      },
    ]);
    expect(readCounters(projectDirectory)['intake-code-freeze']?.count).toBe(1);
  });

  it('prefers a newer legacy Claude session state file over an older claude-scoped file and keeps distinct ticket gates separate', () => {
    const scopedPath = sessionStatePathForKey(projectDirectory, 'claude-retained-s1');
    const legacyPath = sessionStatePathForKey(projectDirectory, 'retained-s1');
    writeFileSync(
      scopedPath,
      JSON.stringify({
        locSinceCommit: 0,
        lastCommitHash: '',
        recentCompletedTicket: 'OLD1',
        recentFailures: [],
        incrementedPatterns: [],
      }),
    );
    const olderDate = new Date('2026-01-01T00:00:00.000Z');
    const newerDate = new Date('2026-01-01T00:00:05.000Z');
    utimesSync(scopedPath, olderDate, olderDate);

    writeFileSync(
      legacyPath,
      JSON.stringify({
        locSinceCommit: 0,
        lastCommitHash: '',
        activeTicket: 'NEW2',
        recentFailures: [],
        incrementedPatterns: [],
      }),
    );
    utimesSync(legacyPath, newerDate, newerDate);

    const claudeIdentity = resolveRunIdentity({ session_id: 'retained-s1' }, { runtime: 'claude' });
    expect(readSessionState(projectDirectory, 'retained-s1')?.activeTicket).toBe('NEW2');
    expect(readSessionState(projectDirectory, claudeIdentity)?.activeTicket).toBe('NEW2');

    // Distinct ticket prerequisite blocks in one session must NOT collide into a false 2x bounce.
    writeFileSync(nodePath.join(projectDirectory, '.safeword', 'enrolled'), '1\n');
    const ticketFolder = nodePath.join(projectDirectory, '.project', 'tickets', 'NEW2-distinct');
    mkdirSync(ticketFolder, { recursive: true });
    const ticketFile = nodePath.join(ticketFolder, 'ticket.md');
    const testDefinitionsFile = nodePath.join(ticketFolder, 'test-definitions.md');
    writeFileSync(ticketFile, '# Missing YAML frontmatter\n');

    const hookEnvironment: NodeJS.ProcessEnv = {
      ...process.env,
      CLAUDE_PROJECT_DIR: projectDirectory,
    };
    delete hookEnvironment.SAFEWORD_AGENT_RUNTIME;

    const firstBlock = spawnSync('bun', [PRE_TOOL_HOOK], {
      cwd: projectDirectory,
      env: hookEnvironment,
      input: JSON.stringify({
        session_id: 'retained-s1',
        cwd: projectDirectory,
        tool_name: 'Write',
        tool_input: { file_path: testDefinitionsFile, content: '## Scenario 1\n' },
      }),
      encoding: 'utf8',
    });
    expect(firstBlock.status).toBe(0);
    expect(firstBlock.stdout).toContain('Ticket spec has no YAML frontmatter');

    writeFileSync(
      ticketFile,
      [
        '---',
        'id: NEW2',
        'type: feature',
        'status: in_progress',
        'phase: define-behavior',
        'scope: test',
        'out_of_scope: none',
        'done_when: tests pass',
        '---',
        '',
      ].join('\n'),
    );
    const secondDifferentBlock = spawnSync('bun', [PRE_TOOL_HOOK], {
      cwd: projectDirectory,
      env: hookEnvironment,
      input: JSON.stringify({
        session_id: 'retained-s1',
        cwd: projectDirectory,
        tool_name: 'Write',
        tool_input: { file_path: testDefinitionsFile, content: '## Scenario 1\n' },
      }),
      encoding: 'utf8',
    });
    expect(secondDifferentBlock.status).toBe(0);
    expect(secondDifferentBlock.stdout).toContain(
      'Features require dimensions.md before test-definitions.md',
    );
    expect(readRetroRecords(projectDirectory)).toHaveLength(0);

    // Repeating that second gate block in the same session DOES record a 2x+ bounce.
    const repeatSameBlock = spawnSync('bun', [PRE_TOOL_HOOK], {
      cwd: projectDirectory,
      env: hookEnvironment,
      input: JSON.stringify({
        session_id: 'retained-s1',
        cwd: projectDirectory,
        tool_name: 'Write',
        tool_input: { file_path: testDefinitionsFile, content: '## Scenario 1\n' },
      }),
      encoding: 'utf8',
    });
    expect(repeatSameBlock.status).toBe(0);
    expect(readRetroRecords(projectDirectory)).toMatchObject([
      {
        source: 'auto',
        type: 'rough-edge',
        component: 'quality-gate',
        summary: expect.stringContaining(
          'Repeated gate block in one session: features-require-dimensions-md',
        ),
        occurrences: 1,
      },
    ]);
    // Locked writes consolidate onto the active state file and remove the stale sibling.
    expect(existsSync(scopedPath)).toBe(false);

    // If a newer legacy file is corrupt while a claude-scoped file is valid, reads and writes
    // preserve the valid session instead of resetting to an empty root.
    const corruptLegacyPath = sessionStatePathForKey(projectDirectory, 'corrupt-s2');
    const validScopedPath = sessionStatePathForKey(projectDirectory, 'claude-corrupt-s2');
    writeFileSync(
      validScopedPath,
      JSON.stringify({
        locSinceCommit: 12,
        lastCommitHash: 'abc1234',
        activeTicket: 'KEEP2',
        recentFailures: [],
        incrementedPatterns: [],
      }),
    );
    utimesSync(validScopedPath, olderDate, olderDate);
    writeFileSync(corruptLegacyPath, '{corrupt-json');
    utimesSync(corruptLegacyPath, newerDate, newerDate);

    expect(readSessionState(projectDirectory, 'corrupt-s2')?.activeTicket).toBe('KEEP2');
    recordFailure(projectDirectory, 'corrupt-s2', 'loc-exceeded');
    expect(readSessionState(projectDirectory, 'corrupt-s2')).toMatchObject({
      activeTicket: 'KEEP2',
      locSinceCommit: 12,
      incrementedPatterns: ['loc-exceeded'],
    });
    // The unreadable file may still contain a pending close. Keep it for recovery.
    expect(readFileSync(corruptLegacyPath, 'utf8')).toBe('{corrupt-json');

    // Consolidating a legacy session file into a newer claude-scoped file migrates its feature pause marker.
    const pausedLegacyPath = sessionStatePathForKey(projectDirectory, 'paused-s3');
    const pausedScopedPath = sessionStatePathForKey(projectDirectory, 'claude-paused-s3');
    writeFileSync(
      pausedLegacyPath,
      JSON.stringify({
        locSinceCommit: 0,
        lastCommitHash: '',
        activeTicket: 'NEW2',
        recentFailures: [],
        incrementedPatterns: [],
      }),
    );
    utimesSync(pausedLegacyPath, olderDate, olderDate);
    writeFileSync(featurePausePath(pausedLegacyPath), JSON.stringify('NEW2'));
    writeFileSync(featurePausePath(pausedScopedPath), JSON.stringify('STALE0'));
    writeFileSync(
      pausedScopedPath,
      JSON.stringify({
        locSinceCommit: 0,
        lastCommitHash: '',
        activeTicket: 'NEW2',
        recentFailures: [],
        incrementedPatterns: [],
      }),
    );
    utimesSync(pausedScopedPath, newerDate, newerDate);

    expect(readSessionState(projectDirectory, 'paused-s3')?.activeTicket).toBeNull();
    recordFailure(projectDirectory, 'paused-s3', 'loc-exceeded');
    expect(existsSync(pausedLegacyPath)).toBe(false);
    expect(existsSync(featurePausePath(pausedLegacyPath))).toBe(false);
    expect(pausedFeatures([pausedScopedPath])).toEqual(['STALE0', 'NEW2']);
    expect(readSessionState(projectDirectory, 'paused-s3')?.activeTicket).toBeNull();
  });
});
