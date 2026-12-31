import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { rememberCloseoutBinding } from '../templates/hooks/lib/closeout-binding.ts';
import {
  applyCleanupPlan,
  buildCleanupPlan,
  cleanupPlanDigest,
  type CloseoutObservation,
  defaultBranchArguments,
  executeCleanupOperation,
  operationCommand,
  parseWorktrees,
  POST_MERGE_VERIFICATION_KINDS,
  pullRequestIdentity,
  resolveCloseoutBinding,
  resolveHostedCheckRollup,
  resolveHostedVerification,
  resolveProtection,
  resolveRemoteRef as resolveRemoteReference,
  resolveRequiredChecks,
  runVerificationCommand,
  safewordCliCommand,
  SHARED_TEST_LOCK_WAIT_MS,
  transcriptMatchesBinding,
  VERIFICATION_COMMAND_TIMEOUT_MS,
  VERIFICATION_OUTPUT_LIMIT_BYTES,
  verificationCommandFailure,
  workingStateHash,
} from '../templates/scripts/closeout-cleanup.ts';
import { candidatePlugin } from './helpers/claude-candidate.js';

const repoRoot = nodePath.resolve(import.meta.dirname, '../../..');

function normalizedCloseoutScript(path: string): string {
  return readFileSync(path, 'utf8')
    .replace('../../runtime/hooks/lib/closeout-binding.ts', '../hooks/lib/closeout-binding.ts')
    .replace(
      "import {\n  type CloseoutBinding,\n  readFreshCloseoutBinding,\n} from '../hooks/lib/closeout-binding.ts';",
      "import { type CloseoutBinding, readFreshCloseoutBinding } from '../hooks/lib/closeout-binding.ts';",
    )
    .replace('../../runtime/hooks/lib/run-identity.ts', '../hooks/lib/run-identity.ts')
    .replace(
      'bun "${CLAUDE_PLUGIN_ROOT}"/resources/scripts/closeout-cleanup.ts',
      'bun .safeword/scripts/closeout-cleanup.ts',
    )
    .replace(
      `'"\${CLAUDE_PLUGIN_ROOT}"/resources/scripts/closeout-cleanup.ts'`,
      "'.safeword/scripts/closeout-cleanup.ts'",
    );
}

function safeObservation(overrides: Partial<CloseoutObservation> = {}): CloseoutObservation {
  return {
    pullRequests: [
      {
        url: 'https://github.com/acme/widget/pull/42',
        state: 'MERGED',
        headOwner: 'acme',
        headRepository: 'widget',
        headRefName: 'feature/closeout',
        headRefOid: 'a'.repeat(40),
        ciChecks: 'passed',
      },
    ],
    remote: {
      name: 'origin',
      url: 'git@github.com:acme/widget.git',
      pushUrl: 'git@github.com:acme/widget.git',
      oid: 'a'.repeat(40),
    },
    remoteResolution: 'matched',
    localRefOid: 'a'.repeat(40),
    defaultBranch: 'main',
    protection: 'unprotected',
    deliveryWorktreePath: '/repo-closeout',
    worktrees: [
      {
        path: '/repo',
        branch: 'main',
        oid: 'b'.repeat(40),
        main: true,
        realPath: '/repo',
        device: 1,
        inode: 1,
        gitDirectory: '/repo/.git',
      },
      {
        path: '/repo-closeout',
        branch: 'feature/closeout',
        oid: 'a'.repeat(40),
        main: false,
        realPath: '/repo-closeout',
        device: 1,
        inode: 2,
        gitDirectory: '/repo/.git/worktrees/repo-closeout',
      },
    ],
    verification: { current: true, passed: true, headOid: 'a'.repeat(40), stateHash: 'clean' },
    retro: { bound: true, complete: true, pendingDrafts: 0, evidenceHash: 'retro-clean' },
    ...overrides,
  };
}

function pullRequest() {
  const value = safeObservation().pullRequests[0];
  if (!value) throw new Error('fixture pull request missing');
  return value;
}

function worktree(index: number) {
  const value = safeObservation().worktrees[index];
  if (!value) throw new Error(`fixture worktree ${index} missing`);
  return value;
}

function runGit(...arguments_: string[]): string {
  const result = spawnSync('git', arguments_, { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}

describe('closeout cleanup guard (93C14D TBU1.R2/R3)', () => {
  it('revalidates immutable merged code without rerunning mutable dependency intelligence', () => {
    expect(POST_MERGE_VERIFICATION_KINDS).toEqual(['verify', 'build', 'typecheck', 'bdd']);
    expect(POST_MERGE_VERIFICATION_KINDS).not.toContain('deps');
    expect(VERIFICATION_COMMAND_TIMEOUT_MS).toBeGreaterThan(0);
  });

  it('allows an hour for a project verification command to finish', () => {
    expect(VERIFICATION_COMMAND_TIMEOUT_MS).toBe(60 * 60 * 1000);
  });

  it.skipIf(process.platform === 'win32')(
    'lets unattended verification wait for the shared package test lock (#5311)',
    async () => {
      const printWait = 'printf %s "$SAFEWORD_TEST_LOCK_MAX_WAIT_MS"';
      try {
        vi.stubEnv('SAFEWORD_TEST_LOCK_MAX_WAIT_MS', undefined);
        const defaulted = await runVerificationCommand(printWait, repoRoot);
        vi.stubEnv('SAFEWORD_TEST_LOCK_MAX_WAIT_MS', '1234');
        const explicit = await runVerificationCommand(printWait, repoRoot);

        expect(defaulted).toMatchObject({ status: 0, stdout: String(SHARED_TEST_LOCK_WAIT_MS) });
        expect(explicit).toMatchObject({ status: 0, stdout: '1234' });
        expect(SHARED_TEST_LOCK_WAIT_MS).toBeLessThan(VERIFICATION_COMMAND_TIMEOUT_MS);
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );

  it('reports a busy shared test lock as lock contention, not a test failure (#5311)', () => {
    const busy = verificationCommandFailure('bun run test', '/repo', {
      status: 75,
      stdout: '',
      stderr: 'Safeword package test lock busy: could not acquire /tmp/lock; no test was started.',
      timedOut: false,
    });
    const unrelated = verificationCommandFailure('make test', '/repo', {
      status: 75,
      stdout: '',
      stderr: 'temporary failure',
      timedOut: false,
    });

    expect(busy).toMatch(
      /^command `bun run test` did not start in \/repo: the shared safeword package test lock is busy/,
    );
    expect(busy).not.toContain('failed in');
    expect(unrelated).toBe('command `make test` failed in /repo (exit 75): temporary failure');
  });

  it('captures a bounded diagnostic tail from a failed verification command', async () => {
    const executable = JSON.stringify(process.execPath);
    const result = await runVerificationCommand(
      `${executable} -e "process.stdout.write('DROP-ME' + 'x'.repeat(${VERIFICATION_OUTPUT_LIMIT_BYTES + 100}) + 'OUT-END'); process.stderr.write('useful error')"; exit 7`,
      repoRoot,
    );

    expect(result).toMatchObject({ status: 7, stderr: 'useful error', timedOut: false });
    expect(result.stdout.length).toBeLessThanOrEqual(VERIFICATION_OUTPUT_LIMIT_BYTES);
    expect(result.stdout.endsWith('OUT-END')).toBe(true);
    expect(result.stdout).not.toContain('DROP-ME');
  });

  it.skipIf(process.platform === 'win32')(
    'returns when an exited command leaves an output-inheriting descendant behind',
    async () => {
      const executable = JSON.stringify(process.execPath);
      let descendantPid: number | undefined;
      try {
        const result = await runVerificationCommand(
          `${executable} -e "const { spawn } = require('node:child_process'); const child = spawn('sleep', ['30'], { detached: true, stdio: ['ignore', 'inherit', 'inherit'] }); child.unref(); console.log(child.pid)"`,
          repoRoot,
          5000,
        );

        expect(result).toMatchObject({ status: 0, timedOut: false });
        const parsedPid = Number(result.stdout.trim());
        expect(parsedPid).toBeGreaterThan(0);
        descendantPid = parsedPid;
        expect(() => process.kill(parsedPid, 0)).not.toThrow();
      } finally {
        if (descendantPid) {
          try {
            process.kill(descendantPid, 'SIGKILL');
          } catch {
            // The test only needs cleanup while the descendant is still alive.
          }
        }
      }
    },
  );

  it.skipIf(process.platform === 'win32')(
    'returns under Bun after killing a timed-out verification command tree',
    async () => {
      const root = mkdtempSync(nodePath.join(tmpdir(), 'safeword-closeout-timeout-'));
      const pidFile = nodePath.join(root, 'descendant.pid');
      const runner = nodePath.join(root, 'run-timeout.ts');
      try {
        const closeoutScript = nodePath.join(
          repoRoot,
          'packages/cli/templates/scripts/closeout-cleanup.ts',
        );
        writeFileSync(
          runner,
          `import { runVerificationCommand } from ${JSON.stringify(closeoutScript)};\n` +
            `const result = await runVerificationCommand(process.argv[2], process.cwd(), 1000);\n` +
            `console.log(JSON.stringify(result));\n`,
        );
        const processResult = spawnSync(
          'bun',
          [
            runner,
            `sleep 30 & child=$!; echo "$child" > ${JSON.stringify(pidFile)}; wait "$child"`,
          ],
          { cwd: root, encoding: 'utf8', timeout: 5000 },
        );

        expect(processResult.status).toBe(0);
        expect(JSON.parse(processResult.stdout.trim())).toMatchObject({
          status: 1,
          timedOut: true,
        });
        expect(existsSync(pidFile)).toBe(true);
        const descendantPidText = readFileSync(pidFile, 'utf8').trim();
        expect(descendantPidText).toMatch(/^[1-9]\d*$/);
        const descendantPid = Number(descendantPidText);
        await expect
          .poll(() => {
            try {
              process.kill(descendantPid, 0);
              return true;
            } catch {
              return false;
            }
          })
          .toBe(false);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
  );

  it('uses Codex Desktop identity only when a fresh bridge agrees with the authenticated task', () => {
    const root = mkdtempSync(nodePath.join(tmpdir(), 'safeword-closeout-codex-desktop-'));
    try {
      spawnSync('git', ['init', '--quiet', root], { encoding: 'utf8' });
      mkdirSync(nodePath.join(root, '.safeword'));
      writeFileSync(nodePath.join(root, '.safeword', 'SAFEWORD.md'), '# SafeWord\n');

      expect(resolveCloseoutBinding(root, { CODEX_THREAD_ID: 'desktop-thread-42' })).toEqual({
        runtime: 'codex',
        id: 'desktop-thread-42',
        projectRoot: realpathSync(root),
      });
      expect(resolveCloseoutBinding(root, {})).toBeUndefined();

      rememberCloseoutBinding({
        projectDirectory: root,
        runtime: 'codex',
        id: 'different-thread',
      });
      expect(
        resolveCloseoutBinding(root, { CODEX_THREAD_ID: 'desktop-thread-42' }),
      ).toBeUndefined();
      expect(resolveCloseoutBinding(root, { CODEX_THREAD_ID: 'desktop-thread-42' })).toEqual({
        runtime: 'codex',
        id: 'desktop-thread-42',
        projectRoot: realpathSync(root),
      });

      rememberCloseoutBinding({
        projectDirectory: root,
        runtime: 'codex',
        id: 'desktop-thread-42',
      });
      expect(resolveCloseoutBinding(root, { CODEX_THREAD_ID: 'desktop-thread-42' })).toEqual({
        runtime: 'codex',
        id: 'desktop-thread-42',
        projectRoot: realpathSync(root),
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('does not represent a failed git status as a clean state hash', () => {
    expect(workingStateHash('/definitely/not/a/repository', 'a'.repeat(40))).toBeUndefined();
  });

  it('resolves the project-local SafeWord CLI before the package runner fallback', () => {
    const root = mkdtempSync(nodePath.join(tmpdir(), 'safeword-closeout-cli-'));
    // This asserts closeout's own lookup, so drop the test-wide CLI override.
    const previousCli = process.env.SAFEWORD_CLI;
    delete process.env.SAFEWORD_CLI;
    try {
      const installed = nodePath.join(root, 'node_modules', 'safeword', 'dist');
      mkdirSync(installed, { recursive: true });
      writeFileSync(nodePath.join(installed, 'cli.js'), '');

      expect(safewordCliCommand(root)).toEqual(['bun', nodePath.join(installed, 'cli.js')]);
      rmSync(nodePath.join(root, 'node_modules'), { recursive: true, force: true });
      expect(safewordCliCommand(root)).toEqual(['bunx', 'safeword']);
    } finally {
      if (previousCli !== undefined) process.env.SAFEWORD_CLI = previousCli;
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('looks up the default branch in the pull request head repository', () => {
    expect(defaultBranchArguments(pullRequest())).toEqual([
      'repo',
      'view',
      'acme/widget',
      '--json',
      'defaultBranchRef',
    ]);
  });

  it('maps current GitHub pull request shapes without trusting incomplete identities', () => {
    const expected = pullRequest();
    expect(
      pullRequestIdentity(
        {
          url: expected.url,
          state: expected.state,
          headRefName: expected.headRefName,
          headRefOid: expected.headRefOid,
          headRepositoryOwner: { login: expected.headOwner },
          headRepository: { name: expected.headRepository },
        },
        'passed',
      ),
    ).toEqual(expected);
    expect(
      pullRequestIdentity(
        {
          url: expected.url,
          state: expected.state,
          headRefName: expected.headRefName,
          headRefOid: expected.headRefOid,
          headRepository: { nameWithOwner: `${expected.headOwner}/${expected.headRepository}` },
        },
        'passed',
      ),
    ).toEqual(expected);
    expect(
      pullRequestIdentity({
        url: expected.url,
        state: expected.state,
        headRefName: expected.headRefName,
        headRefOid: expected.headRefOid,
      }),
    ).toBeUndefined();
  });

  it('trusts hosted verification only when required checks are explicitly complete', () => {
    expect(resolveRequiredChecks(undefined)).toBe('unknown');
    expect(resolveRequiredChecks([])).toBe('absent');
    expect(resolveRequiredChecks([{ bucket: 'pass', state: 'SUCCESS' }])).toBe('passed');
    expect(resolveRequiredChecks([{ bucket: 'pending', state: 'PENDING' }])).toBe('pending');
    expect(resolveRequiredChecks([{ bucket: 'fail', state: 'FAILURE' }])).toBe('failed');
    expect(resolveRequiredChecks([{ bucket: 'unexpected', state: 'SUCCESS' }])).toBe('unknown');
  });

  it('requires both required checks and the complete hosted rollup to be green', () => {
    expect(
      resolveHostedCheckRollup([
        { __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'SUCCESS' },
        { __typename: 'StatusContext', state: 'SUCCESS' },
      ]),
    ).toBe('passed');
    expect(
      resolveHostedCheckRollup([
        { __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'FAILURE' },
      ]),
    ).toBe('failed');
    expect(
      resolveHostedCheckRollup([{ __typename: 'CheckRun', status: 'IN_PROGRESS', conclusion: '' }]),
    ).toBe('pending');
    expect(resolveHostedVerification('passed', 'passed')).toBe('passed');
    expect(resolveHostedVerification('passed', 'failed')).toBe('failed');
    expect(resolveHostedVerification('passed', 'pending')).toBe('pending');
    expect(resolveHostedVerification('absent', 'passed')).toBe('unknown');
    expect(resolveHostedVerification('unknown', 'passed')).toBe('unknown');
  });

  it('uses the newest result when GitHub returns historical runs for the same check', () => {
    expect(
      resolveHostedCheckRollup([
        {
          __typename: 'CheckRun',
          name: 'readiness',
          workflowName: 'Safeword advisory PR review',
          status: 'COMPLETED',
          conclusion: 'CANCELLED',
          startedAt: '2026-09-19T01:20:48Z',
        },
        {
          __typename: 'CheckRun',
          name: 'readiness',
          workflowName: 'Safeword advisory PR review',
          status: 'COMPLETED',
          conclusion: 'SUCCESS',
          startedAt: '2026-09-19T01:46:46Z',
        },
      ]),
    ).toBe('passed');
  });

  it('does not hide a newer failed rerun behind an older successful check', () => {
    expect(
      resolveHostedCheckRollup([
        {
          __typename: 'CheckRun',
          name: 'readiness',
          workflowName: 'Safeword advisory PR review',
          status: 'COMPLETED',
          conclusion: 'SUCCESS',
          startedAt: '2026-09-19T01:20:48Z',
        },
        {
          __typename: 'CheckRun',
          name: 'readiness',
          workflowName: 'Safeword advisory PR review',
          status: 'COMPLETED',
          conclusion: 'FAILURE',
          startedAt: '2026-09-19T01:46:46Z',
        },
      ]),
    ).toBe('failed');
  });

  it('keeps same-named checks from different workflows separate', () => {
    expect(
      resolveHostedCheckRollup([
        {
          __typename: 'CheckRun',
          name: 'test',
          workflowName: 'unit tests',
          status: 'COMPLETED',
          conclusion: 'SUCCESS',
          startedAt: '2026-09-19T01:20:48Z',
        },
        {
          __typename: 'CheckRun',
          name: 'test',
          workflowName: 'integration tests',
          status: 'COMPLETED',
          conclusion: 'FAILURE',
          startedAt: '2026-09-19T01:46:46Z',
        },
      ]),
    ).toBe('failed');
  });

  it('keeps duplicate-looking checks conservative when their start time is unavailable', () => {
    expect(
      resolveHostedCheckRollup([
        {
          __typename: 'CheckRun',
          name: 'readiness',
          workflowName: 'Safeword advisory PR review',
          status: 'COMPLETED',
          conclusion: 'CANCELLED',
        },
        {
          __typename: 'CheckRun',
          name: 'readiness',
          workflowName: 'Safeword advisory PR review',
          status: 'COMPLETED',
          conclusion: 'SUCCESS',
        },
      ]),
    ).toBe('failed');
  });

  it('derives branch protection conservatively while allowing a proven-absent remote ref', () => {
    expect(resolveProtection('absent')).toBe('unprotected');
    expect(resolveProtection('matched', true)).toBe('protected');
    expect(resolveProtection('matched', false)).toBe('unprotected');
    expect(resolveProtection('matched')).toBe('unknown');
    expect(resolveProtection('unknown', false)).toBe('unprotected');
  });

  it('keeps installed and native-plugin closeout guards in canonical parity', () => {
    const template = normalizedCloseoutScript(
      nodePath.join(repoRoot, 'packages/cli/templates/scripts/closeout-cleanup.ts'),
    );
    expect(
      normalizedCloseoutScript(nodePath.join(repoRoot, '.safeword/scripts/closeout-cleanup.ts')),
    ).toBe(template);
    expect(
      normalizedCloseoutScript(
        nodePath.join(candidatePlugin, 'resources/scripts/closeout-cleanup.ts'),
      ),
    ).toBe(template);
  });

  it('previews exact cleanup in worktree, remote, local order with a stable digest', () => {
    const observation = safeObservation();
    const plan = buildCleanupPlan(observation);

    expect(plan.blockers).toEqual([]);
    expect(plan.operations.map(operation => operation.kind)).toEqual([
      'remove-worktree',
      'delete-remote-ref',
      'delete-local-ref',
    ]);
    expect(plan.operations[0]).toMatchObject({ path: '/repo-closeout', oid: 'a'.repeat(40) });
    expect(plan.operations[1]).toMatchObject({
      remote: 'origin',
      pushUrl: 'git@github.com:acme/widget.git',
      oid: 'a'.repeat(40),
    });
    expect(plan.operations[2]).toMatchObject({ ref: 'refs/heads/feature/closeout' });
    expect(cleanupPlanDigest(plan)).toMatch(/^[a-f0-9]{64}$/);
    expect(cleanupPlanDigest(plan)).toBe(cleanupPlanDigest(buildCleanupPlan(observation)));
  });

  it('keeps the cleanup authorization stable when only transcript evidence advances', () => {
    const first = buildCleanupPlan(safeObservation());
    const later = buildCleanupPlan(
      safeObservation({ retro: { ...safeObservation().retro, evidenceHash: 'retro-appended' } }),
    );

    expect(later.retroStateHash).not.toBe(first.retroStateHash);
    expect(cleanupPlanDigest(later)).toBe(cleanupPlanDigest(first));
  });

  it('keeps cleanup available while exposing the pending filing recovery path', () => {
    const pendingRetro = {
      ...safeObservation().retro,
      complete: false,
      pendingDrafts: 1,
      failure: 'filing' as const,
    };
    const completed = buildCleanupPlan(safeObservation());
    const withPath = buildCleanupPlan(
      safeObservation({
        retro: {
          ...pendingRetro,
          spoolPath: '/repo/.safeword/retro-drafts/claude-task.jsonl',
        },
      }),
    );

    expect(withPath.retro).toEqual({
      spoolPath: '/repo/.safeword/retro-drafts/claude-task.jsonl',
      durableSpoolPath: '/repo/.safeword/retro-drafts/claude-task.jsonl',
    });
    expect(withPath.blockers).toEqual([]);
    expect(withPath.advisories).toEqual([
      'retrospective filing failed; resolve the filing failure',
      'the current session filing spool has pending drafts',
    ]);
    expect(withPath.operations).toEqual(completed.operations);
    expect(cleanupPlanDigest(withPath)).toBe(cleanupPlanDigest(completed));
  });

  it('uses the unique default-branch worktree when the primary worktree is detached', () => {
    const observation = safeObservation({
      worktrees: [
        { path: '/repo-main', branch: 'main', oid: 'b'.repeat(40), main: false },
        worktree(1),
      ],
    });

    const plan = buildCleanupPlan(observation);

    expect(plan.blockers).toEqual([]);
    expect(plan.operations).toHaveLength(3);
    expect(plan.operations.every(operation => operation.cwd === '/repo-main')).toBe(true);
  });

  it('never removes the primary worktree even when another worktree holds the default branch', () => {
    const plan = buildCleanupPlan(
      safeObservation({
        worktrees: [
          { path: '/repo-main', branch: 'main', oid: 'b'.repeat(40), main: false },
          { ...worktree(1), main: true },
        ],
      }),
    );

    expect(plan.blockers).toContain('the main worktree is never a closeout target');
    expect(plan.operations).toEqual([]);
  });

  function expectEveryDeletionBlocked(
    overrides: Partial<CloseoutObservation>,
    expectedBlocker: string,
  ): void {
    const observation = safeObservation(overrides);
    const plan = buildCleanupPlan(observation);
    let executions = 0;
    expect(plan.blockers).toContain(expectedBlocker);
    const result = applyCleanupPlan({
      plan,
      digest: cleanupPlanDigest(plan),
      observe: () => observation,
      execute: () => {
        executions += 1;
      },
    });
    expect(result.applied).toBe(false);
    expect(executions).toBe(0);
  }

  it('stale verification evidence blocks every deletion', () => {
    expectEveryDeletionBlocked(
      { verification: { ...safeObservation().verification, current: false } },
      'local verification is stale',
    );
  });

  it.each([
    ['no pull request', { pullRequests: [] }, 'exactly one matching pull request is required'],
    [
      'ambiguous pull request',
      { pullRequests: [...safeObservation().pullRequests, ...safeObservation().pullRequests] },
      'exactly one matching pull request is required',
    ],
    [
      'unmerged pull request',
      { pullRequests: [{ ...pullRequest(), state: 'OPEN' }] },
      'the exact pull request is not confirmed merged',
    ],
  ] satisfies [string, Partial<CloseoutObservation>, string][])(
    '%s blocks deletion when pull request identity is unsafe',
    (_name, overrides, expectedBlocker) => {
      expectEveryDeletionBlocked(overrides, expectedBlocker);
    },
  );

  it.each([
    [
      'fork or remote mismatch',
      {
        remote: {
          name: 'origin',
          url: 'git@github.com:other/widget.git',
          pushUrl: 'git@github.com:other/widget.git',
          oid: 'a'.repeat(40),
        },
      },
      'the pull request head repository does not match the selected git remote',
    ],
    [
      'lookalike remote host',
      {
        remote: {
          name: 'origin',
          url: 'https://evil.example/github.com/acme/widget.git',
          pushUrl: 'https://evil.example/github.com/acme/widget.git',
          oid: 'a'.repeat(40),
        },
      },
      'the pull request head repository does not match the selected git remote',
    ],
    [
      'separate push repository',
      {
        remote: {
          name: 'origin',
          url: 'git@github.com:acme/widget.git',
          pushUrl: 'git@github.com:other/widget.git',
          oid: 'a'.repeat(40),
        },
      },
      'the pull request head repository does not match the selected git remote',
    ],
    [
      'ambiguous remote mapping',
      { remote: undefined, remoteResolution: 'ambiguous' },
      'the pull request head repository does not map to exactly one git remote',
    ],
  ] satisfies [string, Partial<CloseoutObservation>, string][])(
    '%s blocks deletion when remote identity is unsafe',
    (_name, overrides, expectedBlocker) => {
      expectEveryDeletionBlocked(overrides, expectedBlocker);
    },
  );

  it.each([
    [
      'dirty worktree',
      { worktrees: [worktree(0), { ...worktree(1), dirty: true }] },
      'the linked worktree is dirty: /repo-closeout',
    ],
    [
      'locked worktree',
      { worktrees: [worktree(0), { ...worktree(1), locked: true }] },
      'the linked worktree is locked: /repo-closeout',
    ],
    [
      'ambiguous worktree',
      { worktrees: [worktree(0), worktree(1), worktree(1)] },
      'the linked topic worktree is ambiguous',
    ],
    [
      'stale registration',
      { worktrees: [worktree(0), { ...worktree(1), prunable: true }] },
      'the worktree registration is stale: /repo-closeout',
    ],
  ] satisfies [string, Partial<CloseoutObservation>, string][])(
    '%s blocks deletion when worktree identity is unsafe',
    (_name, overrides, expectedBlocker) => {
      expectEveryDeletionBlocked(overrides, expectedBlocker);
    },
  );

  it.each([
    [
      'default branch',
      { pullRequests: [{ ...pullRequest(), headRefName: 'main' }] },
      'the default branch is never a closeout target',
    ],
    ['protected branch', { protection: 'protected' }, 'the topic branch is protected'],
  ] satisfies [string, Partial<CloseoutObservation>, string][])(
    '%s blocks deletion when the branch is protected from cleanup',
    (_name, overrides, expectedBlocker) => {
      expectEveryDeletionBlocked(overrides, expectedBlocker);
    },
  );

  it.each([
    [
      'changed local ref',
      { localRefOid: 'c'.repeat(40) },
      'the local branch no longer matches the pull request head',
    ],
    [
      'changed remote ref',
      {
        remote: {
          name: 'origin',
          url: 'git@github.com:acme/widget.git',
          pushUrl: 'git@github.com:acme/widget.git',
          oid: 'c'.repeat(40),
        },
      },
      'the remote branch no longer matches the pull request head',
    ],
    [
      'unobservable remote branch',
      { remote: undefined, remoteResolution: 'unknown' },
      'the remote branch state could not be observed',
    ],
    ['unknown default branch', { defaultBranch: '' }, 'the default branch is unknown'],
    ['unknown protection', { protection: 'unknown' }, 'branch protection state is unknown'],
    [
      'missing default-branch worktree',
      { worktrees: [worktree(1)] },
      'exactly one surviving default-branch worktree is required',
    ],
    [
      'ambiguous default-branch worktree',
      {
        worktrees: [
          worktree(0),
          { ...worktree(0), path: '/another-main', main: false },
          worktree(1),
        ],
      },
      'exactly one surviving default-branch worktree is required',
    ],
    [
      'dirty surviving worktree',
      { worktrees: [{ ...worktree(0), dirty: true }, worktree(1)] },
      'the surviving worktree is dirty: /repo',
    ],
    [
      'locked surviving worktree',
      { worktrees: [{ ...worktree(0), locked: true }, worktree(1)] },
      'the surviving worktree is locked: /repo',
    ],
    [
      'stale surviving worktree registration',
      { worktrees: [{ ...worktree(0), prunable: true }, worktree(1)] },
      'the surviving worktree registration is stale: /repo',
    ],
    [
      'failed verification',
      { verification: { ...safeObservation().verification, passed: false } },
      'local verification failed',
    ],
  ] satisfies [string, Partial<CloseoutObservation>, string][])(
    '%s blocks every deletion',
    (_name, overrides, expectedBlocker) => {
      expectEveryDeletionBlocked(overrides, expectedBlocker);
    },
  );

  it('surfaces detailed verification failures in cleanup blockers', () => {
    const plan = buildCleanupPlan(
      safeObservation({
        verification: {
          ...safeObservation().verification,
          passed: false,
          failures: [
            'command `bun run test` failed in /repo (exit 1): tsup: command not found',
            'runner `uv` is unavailable for `uv run mypy .` in /repo',
          ],
        },
      }),
    );

    expect(plan.blockers).toEqual(
      expect.arrayContaining([
        'local verification failed: command `bun run test` failed in /repo (exit 1): tsup: command not found',
        'local verification failed: runner `uv` is unavailable for `uv run mypy .` in /repo',
      ]),
    );
    expect(plan.blockers).not.toContain('local verification failed');
    expect(plan.operations).toEqual([]);
  });

  it.each([
    [
      'missing session binding',
      { retro: { ...safeObservation().retro, bound: false } },
      'the current host session binding is missing or expired',
    ],
    [
      'incomplete retro',
      { retro: { ...safeObservation().retro, complete: false } },
      'the current session retrospective is incomplete',
    ],
    [
      'failed retro extraction',
      { retro: { ...safeObservation().retro, complete: false, failure: 'extraction' } },
      'retrospective extraction failed; resolve the extraction failure',
    ],
    [
      'failed retro filing',
      { retro: { ...safeObservation().retro, complete: false, failure: 'filing' } },
      'retrospective filing failed; resolve the filing failure',
    ],
    [
      'transcript growth during retro',
      { retro: { ...safeObservation().retro, complete: false, failure: 'growth' } },
      'the session transcript changed during retrospective extraction; retry preview',
    ],
    [
      'pending drafts',
      { retro: { ...safeObservation().retro, pendingDrafts: 2 } },
      'the current session filing spool has pending drafts',
    ],
  ] satisfies [string, Partial<CloseoutObservation>, string][])(
    '%s is advisory for cleanup',
    (_name, overrides, expectedAdvisory) => {
      const plan = buildCleanupPlan(safeObservation(overrides));

      expect(plan.blockers).toEqual([]);
      expect(plan.advisories).toContain(expectedAdvisory);
      expect(plan.operations).toHaveLength(3);
    },
  );

  it('preserves a topic branch used by a different worktree', () => {
    const plan = buildCleanupPlan(safeObservation({ deliveryWorktreePath: '/somewhere-else' }));

    expect(plan.blockers).toContain(
      'the topic branch is used by a different worktree: /repo-closeout',
    );
    expect(plan.operations).toEqual([]);
  });

  it('treats proven-absent exact targets as complete without broadening scope', () => {
    const plan = buildCleanupPlan(
      safeObservation({
        worktrees: [worktree(0)],
        remote: undefined,
        remoteResolution: 'absent',
        localRefOid: undefined,
      }),
    );
    expect(plan.blockers).toEqual([]);
    expect(plan.operations).toEqual([]);
    expect(plan.completed).toEqual(['worktree', 'remote branch', 'local branch']);
  });

  it('applies only a digest-bound unchanged plan using compare-and-swap commands', () => {
    const observation = safeObservation();
    const afterWorktree = safeObservation({ worktrees: [worktree(0)] });
    const afterRemote = safeObservation({
      worktrees: [worktree(0)],
      remote: undefined,
      remoteResolution: 'absent',
    });
    const afterLocal = safeObservation({
      worktrees: [worktree(0)],
      remote: undefined,
      remoteResolution: 'absent',
      localRefOid: undefined,
    });
    let current = observation;
    const plan = buildCleanupPlan(observation);
    const executed: string[][] = [];

    const result = applyCleanupPlan({
      plan,
      digest: cleanupPlanDigest(plan),
      observe: () => current,
      execute: operation => {
        executed.push(operationCommand(operation));
        if (operation.kind === 'remove-worktree') current = afterWorktree;
        else if (operation.kind === 'delete-remote-ref') current = afterRemote;
        else current = afterLocal;
      },
    });

    expect(result.applied).toBe(true);
    expect(executed).toEqual([
      ['git', '-C', '/repo', 'worktree', 'remove', '/repo-closeout'],
      [
        'git',
        '-C',
        '/repo',
        'push',
        `--force-with-lease=refs/heads/feature/closeout:${'a'.repeat(40)}`,
        'git@github.com:acme/widget.git',
        ':refs/heads/feature/closeout',
      ],
      ['git', '-C', '/repo', 'update-ref', '-d', 'refs/heads/feature/closeout', 'a'.repeat(40)],
    ]);
    expect(executed.flat()).not.toContain('--force');
  });

  it('applies after transcript growth when refreshed retro evidence is complete', () => {
    const preview = safeObservation();
    const refreshed = safeObservation({
      retro: { ...preview.retro, evidenceHash: 'retro-appended-and-reviewed' },
    });
    const plan = buildCleanupPlan(preview);
    let current = refreshed;

    const result = applyCleanupPlan({
      plan,
      digest: cleanupPlanDigest(plan),
      observe: () => current,
      execute: operation => {
        if (operation.kind === 'remove-worktree') {
          current = { ...refreshed, worktrees: [worktree(0)] };
        } else if (operation.kind === 'delete-remote-ref') {
          current = {
            ...refreshed,
            worktrees: [worktree(0)],
            remote: undefined,
            remoteResolution: 'absent',
          };
        } else {
          current = {
            ...refreshed,
            worktrees: [worktree(0)],
            remote: undefined,
            remoteResolution: 'absent',
            localRefOid: undefined,
          };
        }
      },
    });

    expect(result.applied).toBe(true);
  });

  it('reports transcript growth as advisory without changing cleanup authorization', () => {
    const preview = safeObservation();
    const plan = buildCleanupPlan(preview);
    const refreshed = buildCleanupPlan(
      safeObservation({
        retro: {
          ...preview.retro,
          complete: false,
          evidenceHash: 'retro-appended-not-reviewed',
          failure: 'growth',
        },
      }),
    );

    expect(refreshed.blockers).toEqual([]);
    expect(refreshed.advisories).toContain(
      'the session transcript changed during retrospective extraction; retry preview',
    );
    expect(cleanupPlanDigest(refreshed)).toBe(cleanupPlanDigest(plan));
  });

  it('reports stale verification without retrospective advisories', () => {
    const plan = buildCleanupPlan(
      safeObservation({ verification: { ...safeObservation().verification, current: false } }),
    );

    expect(plan.advisories).toEqual([]);
    expect(plan.blockers).toEqual(['local verification is stale']);
  });

  it('invalidates stale digests and changed observations before mutation', () => {
    const plan = buildCleanupPlan(safeObservation());
    const execute = () => {
      throw new Error('must not execute');
    };

    expect(
      applyCleanupPlan({ plan, digest: 'stale', observe: safeObservation, execute }).blockers,
    ).toContain('cleanup plan digest does not match');
    expect(
      applyCleanupPlan({
        plan,
        digest: cleanupPlanDigest(plan),
        observe: () =>
          safeObservation({
            verification: { ...safeObservation().verification, stateHash: 'changed' },
          }),
        execute,
      }).blockers,
    ).toContain('repository state changed after preview');
    expect(
      applyCleanupPlan({
        plan,
        digest: cleanupPlanDigest(plan),
        observe: () => safeObservation({ protection: 'protected' }),
        execute,
      }).blockers,
    ).toContain('the topic branch is protected');
  });

  it('re-observes each remaining target and stops after a concurrent ref change', () => {
    const initial = safeObservation();
    const remote = initial.remote;
    if (!remote) throw new Error('fixture remote missing');
    const changedRemote = safeObservation({
      worktrees: [worktree(0)],
      remote: { ...remote, oid: 'c'.repeat(40) },
    });
    const observations = [initial, initial, changedRemote];
    const executed: string[] = [];
    const plan = buildCleanupPlan(initial);

    const result = applyCleanupPlan({
      plan,
      digest: cleanupPlanDigest(plan),
      observe: () => observations.shift() ?? changedRemote,
      execute: operation => {
        executed.push(operation.kind);
      },
    });

    expect(result.applied).toBe(false);
    expect(result.blockers).toContain('delete-remote-ref target changed during cleanup');
    expect(executed).toEqual(['remove-worktree']);
  });

  it('stops before local deletion when the local branch advances during cleanup', () => {
    const initial = safeObservation();
    const afterWorktree = safeObservation({ worktrees: [worktree(0)] });
    const afterRemote = {
      ...afterWorktree,
      remote: undefined,
      remoteResolution: 'absent' as const,
    };
    const changedLocal = { ...afterRemote, localRefOid: 'c'.repeat(40) };
    const observations = [
      initial,
      initial,
      afterWorktree,
      afterWorktree,
      afterRemote,
      changedLocal,
    ];
    const executed: string[] = [];
    const plan = buildCleanupPlan(initial);

    const result = applyCleanupPlan({
      plan,
      digest: cleanupPlanDigest(plan),
      observe: () => observations.shift() ?? changedLocal,
      execute: operation => {
        executed.push(operation.kind);
      },
    });

    expect(result.applied).toBe(false);
    expect(result.blockers).toContain('delete-local-ref target changed during cleanup');
    expect(executed).toEqual(['remove-worktree', 'delete-remote-ref']);
  });

  it('stops before remote deletion when branch protection changes during cleanup', () => {
    const initial = safeObservation();
    const afterWorktree = safeObservation({ worktrees: [worktree(0)] });
    const protectedBranch = { ...afterWorktree, protection: 'protected' as const };
    const observations = [initial, initial, afterWorktree, protectedBranch];
    const executed: string[] = [];
    const plan = buildCleanupPlan(initial);

    const result = applyCleanupPlan({
      plan,
      digest: cleanupPlanDigest(plan),
      observe: () => observations.shift() ?? protectedBranch,
      execute: operation => {
        executed.push(operation.kind);
      },
    });

    expect(result.applied).toBe(false);
    expect(result.blockers).toContain('delete-remote-ref target changed during cleanup');
    expect(executed).toEqual(['remove-worktree']);
  });

  it('stops when the pull request head repository changes during cleanup', () => {
    const initial = safeObservation();
    const afterWorktree = safeObservation({ worktrees: [worktree(0)] });
    const changedRepo = {
      ...afterWorktree,
      pullRequests: [
        { ...pullRequest(), headOwner: 'other-owner', headRepository: 'other-repository' },
      ],
    };
    const observations = [initial, initial, afterWorktree, changedRepo];
    const executed: string[] = [];
    const plan = buildCleanupPlan(initial);

    const result = applyCleanupPlan({
      plan,
      digest: cleanupPlanDigest(plan),
      observe: () => observations.shift() ?? changedRepo,
      execute: operation => {
        executed.push(operation.kind);
      },
    });

    expect(result.applied).toBe(false);
    expect(result.blockers).toContain('pull request identity changed during cleanup');
    expect(executed).toEqual(['remove-worktree']);
  });

  it.each([
    ['dirty', safeObservation({ worktrees: [worktree(0), { ...worktree(1), dirty: true }] })],
    ['removed', safeObservation({ worktrees: [worktree(0)] })],
  ] as const)('refuses a %s worktree observed immediately before removal', (_change, changed) => {
    const initial = safeObservation();
    const observations = [initial, changed];
    const executed: string[] = [];
    const result = applyCleanupPlan({
      plan: buildCleanupPlan(initial),
      digest: cleanupPlanDigest(buildCleanupPlan(initial)),
      observe: () => observations.shift() ?? changed,
      execute: operation => {
        executed.push(operation.kind);
      },
    });

    expect(result.blockers).toContain('remove-worktree target changed during cleanup');
    expect(executed).toEqual([]);
  });

  it.each([
    { target: 'worktree', failedKind: 'remove-worktree', completed: [] },
    { target: 'remote branch', failedKind: 'delete-remote-ref', completed: ['remove-worktree'] },
    {
      target: 'local branch',
      failedKind: 'delete-local-ref',
      completed: ['remove-worktree', 'delete-remote-ref'],
    },
  ] as const)('$target failure reports the exact completed and unfinished suffix', testCase => {
    const initial = safeObservation();
    const afterWorktree = safeObservation({ worktrees: [worktree(0)] });
    const afterRemote = {
      ...afterWorktree,
      remote: undefined,
      remoteResolution: 'absent' as const,
    };
    const observations = [initial, initial, afterWorktree, afterWorktree, afterRemote, afterRemote];
    const plan = buildCleanupPlan(initial);

    const result = applyCleanupPlan({
      plan,
      digest: cleanupPlanDigest(plan),
      observe: () => observations.shift() ?? afterWorktree,
      execute: operation => {
        if (operation.kind === testCase.failedKind) throw new Error('lease rejected');
      },
    });

    expect(result).toMatchObject({
      applied: false,
      completed: testCase.completed,
      remaining: plan.operations.slice(testCase.completed.length).map(operation => operation.kind),
      blockers: [`${testCase.failedKind} failed: lease rejected`],
    });
  });

  it('runs each cleanup process from the operation surviving worktree', () => {
    const operation = buildCleanupPlan(safeObservation()).operations[1];
    if (!operation) throw new Error('fixture operation missing');
    const calls: { command: string; arguments_: string[]; cwd: string }[] = [];

    const result = executeCleanupOperation(operation, (command, arguments_, cwd) => {
      calls.push({ command, arguments_, cwd });
      return { status: 0, stdout: '', stderr: '' };
    });

    expect(result.status).toBe(0);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.cwd).toBe('/repo');
  });

  it('refuses worktree removal when HEAD changes at the execution boundary', () => {
    const operation = buildCleanupPlan(safeObservation()).operations[0];
    if (operation?.kind !== 'remove-worktree')
      throw new Error('fixture worktree operation missing');
    const calls: string[][] = [];

    let currentPath = operation.path;
    const registry = () =>
      [
        `worktree /repo\0HEAD ${'b'.repeat(40)}\0branch refs/heads/main\0`,
        `worktree ${currentPath}\0HEAD ${'a'.repeat(40)}\0branch refs/heads/feature/closeout\0`,
        '',
      ].join('\0');
    const result = executeCleanupOperation(
      operation,
      (_command, arguments_) => {
        calls.push(arguments_);
        if (arguments_.includes('list')) return { status: 0, stdout: registry(), stderr: '' };
        if (arguments_[3] === 'move') {
          currentPath = arguments_[5] ?? currentPath;
          return { status: 0, stdout: '', stderr: '' };
        }
        if (arguments_.includes('--absolute-git-dir')) {
          return { status: 0, stdout: `${operation.gitDirectory}\n`, stderr: '' };
        }
        return { status: 0, stdout: `${'c'.repeat(40)}\n`, stderr: '' };
      },
      path => ({ realPath: path, device: operation.device, inode: operation.inode }),
    );

    expect(result).toEqual({
      status: 1,
      stdout: '',
      stderr: 'worktree HEAD changed before removal',
    });
    expect(calls.some(call => call.slice(-2).join(' ') === 'rev-parse HEAD')).toBe(true);
    expect(currentPath).toBe(operation.path);
  });

  it('reports an explicit recovery failure when a quarantined worktree cannot be restored', () => {
    const operation = buildCleanupPlan(safeObservation()).operations[0];
    if (operation?.kind !== 'remove-worktree') throw new Error('fixture operation missing');
    let currentPath = operation.path;
    let moveCount = 0;
    const registry = () =>
      [
        `worktree /repo\0HEAD ${'b'.repeat(40)}\0branch refs/heads/main\0`,
        `worktree ${currentPath}\0HEAD ${operation.oid}\0branch refs/heads/${operation.branch}\0`,
        '',
      ].join('\0');

    const result = executeCleanupOperation(
      operation,
      (_command, arguments_) => {
        if (arguments_.includes('list')) return { status: 0, stdout: registry(), stderr: '' };
        if (arguments_[3] === 'move') {
          moveCount += 1;
          if (moveCount === 2) {
            return { status: 1, stdout: '', stderr: 'destination occupied' };
          }
          currentPath = arguments_[5] ?? currentPath;
          return { status: 0, stdout: '', stderr: '' };
        }
        return { status: 1, stdout: '', stderr: 'unexpected command' };
      },
      path => ({ realPath: path, device: 99, inode: 99 }),
    );

    expect(result.stderr).toBe(
      'worktree filesystem identity changed before removal; worktree restoration failed: destination occupied',
    );
  });

  it.each([
    ['locked', `branch refs/heads/feature/closeout\0locked maintenance\0`],
    ['prunable', `branch refs/heads/feature/closeout\0prunable missing\0`],
    ['reassigned', `branch refs/heads/other\0`],
  ])('refuses a %s worktree registration at the execution boundary', (_state, changedField) => {
    const operation = buildCleanupPlan(safeObservation()).operations[0];
    if (operation?.kind !== 'remove-worktree') throw new Error('fixture operation missing');
    const registry = [
      `worktree /repo\0HEAD ${'b'.repeat(40)}\0branch refs/heads/main\0`,
      `worktree /repo-closeout\0HEAD ${operation.oid}\0${changedField}`,
      '',
    ].join('\0');

    const result = executeCleanupOperation(operation, () => ({
      status: 0,
      stdout: registry,
      stderr: '',
    }));

    expect(result.stderr).toBe('worktree registration changed before removal');
  });

  it('refuses a replaced or relocated worktree filesystem identity', () => {
    const operation = buildCleanupPlan(safeObservation()).operations[0];
    if (operation?.kind !== 'remove-worktree') throw new Error('fixture operation missing');
    const registry = [
      `worktree /repo\0HEAD ${'b'.repeat(40)}\0branch refs/heads/main\0`,
      `worktree /repo-closeout\0HEAD ${operation.oid}\0branch refs/heads/${operation.branch}\0`,
      '',
    ].join('\0');

    const result = executeCleanupOperation(
      operation,
      () => ({ status: 0, stdout: registry, stderr: '' }),
      () => ({ realPath: '/replacement', device: 9, inode: 9 }),
    );

    expect(result.stderr).toBe('worktree filesystem identity changed before removal');
  });

  it('distinguishes an absent remote ref from an unobservable remote', () => {
    expect(resolveRemoteReference({ status: 0, stdout: '', stderr: '' })).toEqual({
      resolution: 'absent',
    });
    expect(
      resolveRemoteReference({ status: 1, stdout: '', stderr: 'authentication failed' }),
    ).toEqual({
      resolution: 'unknown',
    });
    expect(
      resolveRemoteReference({
        status: 0,
        stdout: `${'a'.repeat(40)}\trefs/heads/topic\n`,
        stderr: '',
      }),
    ).toEqual({ resolution: 'matched', oid: 'a'.repeat(40) });
    expect(
      resolveRemoteReference(
        {
          status: 0,
          stdout: `${'b'.repeat(40)}\trefs/heads/decoy\n${'a'.repeat(40)}\trefs/heads/topic\n`,
          stderr: '',
        },
        'refs/heads/topic',
      ),
    ).toEqual({ resolution: 'unknown' });
  });

  it.each([
    ['option-like leading dash', '-topic'],
    ['whitespace and control characters', 'refs/heads/topic with space\nnext'],
    ['shell metacharacters', 'refs/heads/topic; touch /tmp/closeout-injection'],
  ])('passes untrusted %s text as one shell-disabled argv element', (_case, hostileReference) => {
    const calls: { command: string; arguments_: string[]; cwd: string }[] = [];

    const result = executeCleanupOperation(
      { kind: 'delete-local-ref', cwd: '/repo', ref: hostileReference, oid: 'a'.repeat(40) },
      (command, arguments_, cwd) => {
        calls.push({ command, arguments_, cwd });
        return { status: 0, stdout: '', stderr: '' };
      },
    );

    expect(result.status).toBe(0);
    expect(calls).toEqual([
      {
        command: 'git',
        arguments_: ['-C', '/repo', 'update-ref', '-d', hostileReference, 'a'.repeat(40)],
        cwd: '/repo',
      },
    ]);
  });

  it('executes the exact cleanup commands against a real linked git worktree and remote', () => {
    const sandbox = mkdtempSync(nodePath.join(tmpdir(), 'safeword-closeout-git-'));
    const main = nodePath.join(sandbox, 'main');
    const topic = nodePath.join(sandbox, 'topic');
    const remote = nodePath.join(sandbox, 'remote.git');
    try {
      runGit('init', '--bare', remote);
      runGit('init', '--initial-branch=main', main);
      runGit('-C', main, 'config', 'user.email', 'closeout@example.test');
      runGit('-C', main, 'config', 'user.name', 'Closeout Test');
      writeFileSync(nodePath.join(main, 'README.md'), 'main\n');
      runGit('-C', main, 'add', 'README.md');
      runGit('-C', main, 'commit', '-m', 'main');
      runGit('-C', main, 'remote', 'add', 'origin', remote);
      runGit('-C', main, 'push', '-u', 'origin', 'main');
      runGit('-C', main, 'worktree', 'add', '-b', 'feature/closeout', topic);
      writeFileSync(nodePath.join(topic, 'feature.txt'), 'topic\n');
      runGit('-C', topic, 'add', 'feature.txt');
      runGit('-C', topic, 'commit', '-m', 'topic');
      runGit('-C', topic, 'push', '-u', 'origin', 'feature/closeout');
      const oid = runGit('-C', topic, 'rev-parse', 'HEAD');
      const canonicalMain = realpathSync(main);
      const canonicalTopic = realpathSync(topic);
      const discoveredWorktrees = parseWorktrees(main);
      const mainWorktree = discoveredWorktrees.find(candidate => candidate.path === canonicalMain);
      const topicWorktree = discoveredWorktrees.find(
        candidate => candidate.path === canonicalTopic,
      );
      if (!mainWorktree || !topicWorktree) throw new Error('real worktree identity missing');
      const baseline = safeObservation({
        deliveryWorktreePath: canonicalTopic,
        pullRequests: [{ ...pullRequest(), headRefOid: oid }],
        remote: {
          name: 'origin',
          url: 'git@github.com:acme/widget.git',
          pushUrl: 'git@github.com:acme/widget.git',
          oid,
        },
        localRefOid: oid,
        worktrees: [mainWorktree, topicWorktree],
        verification: { current: true, passed: true, headOid: oid, stateHash: 'real-git' },
      });
      const afterWorktree = { ...baseline, worktrees: [mainWorktree] };
      const afterRemote = {
        ...afterWorktree,
        remote: undefined,
        remoteResolution: 'absent' as const,
      };
      const afterLocal = { ...afterRemote, localRefOid: undefined };
      const observations = [
        baseline,
        baseline,
        afterWorktree,
        afterWorktree,
        afterRemote,
        afterRemote,
        afterLocal,
      ];
      const plan = buildCleanupPlan(baseline);
      const result = applyCleanupPlan({
        plan,
        digest: cleanupPlanDigest(plan),
        observe: () => observations.shift() ?? afterLocal,
        execute: operation => {
          const execution = executeCleanupOperation(operation, (command, arguments_, cwd) => {
            const localArguments =
              operation.kind === 'delete-remote-ref'
                ? arguments_.map(argument =>
                    argument === operation.pushUrl ? operation.remote : argument,
                  )
                : arguments_;
            const processResult = spawnSync(command, localArguments, { cwd, encoding: 'utf8' });
            return {
              status: processResult.status ?? 1,
              stdout: processResult.stdout ?? '',
              stderr: processResult.stderr ?? processResult.error?.message ?? '',
            };
          });
          if (execution.status !== 0) throw new Error(execution.stderr);
        },
      });

      expect(result.applied).toBe(true);
      expect(existsSync(topic)).toBe(false);
      expect(runGit('-C', main, 'ls-remote', '--heads', 'origin', 'feature/closeout')).toBe('');
      expect(
        spawnSync('git', ['-C', main, 'show-ref', '--verify', 'refs/heads/feature/closeout'])
          .status,
      ).not.toBe(0);
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });

  it('preserves a live topic worktree whose path contains blank lines', () => {
    const sandbox = mkdtempSync(nodePath.join(tmpdir(), 'safeword-closeout-newline-'));
    const main = nodePath.join(sandbox, 'main');
    const topic = nodePath.join(sandbox, 'topic\n\nwith-blank-line');
    try {
      runGit('init', '--initial-branch=main', main);
      runGit('-C', main, 'config', 'user.email', 'closeout@example.test');
      runGit('-C', main, 'config', 'user.name', 'Closeout Test');
      writeFileSync(nodePath.join(main, 'README.md'), 'main\n');
      runGit('-C', main, 'add', 'README.md');
      runGit('-C', main, 'commit', '-m', 'main');
      runGit('-C', main, 'worktree', 'add', '-b', 'feature/closeout', topic);

      const worktrees = parseWorktrees(main);
      const canonicalTopic = realpathSync(topic);
      expect(worktrees.map(candidate => candidate.path)).toContain(canonicalTopic);
      const oid = runGit('-C', topic, 'rev-parse', 'HEAD');
      const plan = buildCleanupPlan(
        safeObservation({
          deliveryWorktreePath: main,
          pullRequests: [{ ...pullRequest(), headRefOid: oid }],
          localRefOid: oid,
          remote: undefined,
          remoteResolution: 'absent',
          worktrees,
          verification: { current: true, passed: true, headOid: oid, stateHash: 'newline' },
        }),
      );
      expect(plan.blockers).toContain(
        `the topic branch is used by a different worktree: ${canonicalTopic}`,
      );
      expect(plan.operations).toEqual([]);
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });

  it('discovers a linked default-branch survivor after the primary worktree is detached', () => {
    const sandbox = mkdtempSync(nodePath.join(tmpdir(), 'safeword-closeout-detached-main-'));
    const primary = nodePath.join(sandbox, 'primary');
    const surviving = nodePath.join(sandbox, 'surviving-main');
    const topic = nodePath.join(sandbox, 'topic');
    try {
      runGit('init', '--initial-branch=main', primary);
      runGit('-C', primary, 'config', 'user.email', 'closeout@example.test');
      runGit('-C', primary, 'config', 'user.name', 'Closeout Test');
      writeFileSync(nodePath.join(primary, 'README.md'), 'main\n');
      runGit('-C', primary, 'add', 'README.md');
      runGit('-C', primary, 'commit', '-m', 'main');
      runGit('-C', primary, 'checkout', '--detach');
      runGit('-C', primary, 'worktree', 'add', surviving, 'main');
      runGit('-C', primary, 'worktree', 'add', '-b', 'feature/closeout', topic);

      const worktrees = parseWorktrees(primary);
      const primaryWorktree = {
        path: realpathSync(primary),
        branch: '',
        main: true,
      };
      const survivingWorktree = {
        path: realpathSync(surviving),
        branch: 'main',
        main: false,
      };
      const topicWorktree = {
        path: realpathSync(topic),
        branch: 'feature/closeout',
        main: false,
      };
      expect(worktrees).toEqual(
        expect.arrayContaining([
          expect.objectContaining(primaryWorktree),
          expect.objectContaining(survivingWorktree),
          expect.objectContaining(topicWorktree),
        ]),
      );

      const oid = runGit('-C', topic, 'rev-parse', 'HEAD');
      const plan = buildCleanupPlan(
        safeObservation({
          deliveryWorktreePath: realpathSync(topic),
          pullRequests: [{ ...pullRequest(), headRefOid: oid }],
          localRefOid: oid,
          remote: undefined,
          remoteResolution: 'absent',
          worktrees,
          verification: { current: true, passed: true, headOid: oid, stateHash: 'detached-main' },
        }),
      );

      expect(plan.blockers).toEqual([]);
      expect(plan.operations.every(operation => operation.cwd === realpathSync(surviving))).toBe(
        true,
      );
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });

  it('blocks instead of silently abandoning a detached delivery worktree', () => {
    const detached = { ...worktree(1), branch: '' };
    const plan = buildCleanupPlan(
      safeObservation({
        deliveryWorktreePath: detached.path,
        worktrees: [worktree(0), detached],
      }),
    );

    expect(plan.blockers).toContain(`the delivery worktree is detached: ${detached.path}`);
    expect(plan.operations).toEqual([]);
  });

  it('accepts an exact bound session after its original worktree is removed', () => {
    const root = mkdtempSync(nodePath.join(tmpdir(), 'safeword-closeout-transcript-'));
    const otherRoot = mkdtempSync(nodePath.join(tmpdir(), 'safeword-closeout-other-'));
    const originalWorktree = mkdtempSync(nodePath.join(tmpdir(), 'safeword-closeout-original-'));
    const transcript = nodePath.join(root, 'transcript.jsonl');
    mkdirSync(nodePath.join(root, '.project'));
    writeFileSync(
      transcript,
      `${JSON.stringify({ type: 'user', sessionId: 'session-42', cwd: originalWorktree })}\n`,
    );
    rmSync(originalWorktree, { recursive: true, force: true });

    try {
      expect(
        transcriptMatchesBinding(
          transcript,
          { runtime: 'claude', id: 'session-42', projectRoot: root },
          root,
        ),
      ).toBe(true);
      expect(
        transcriptMatchesBinding(
          transcript,
          { runtime: 'claude', id: 'other-session', projectRoot: root },
          root,
        ),
      ).toBe(false);
      expect(
        transcriptMatchesBinding(
          transcript,
          { runtime: 'claude', id: 'session-42', projectRoot: root },
          otherRoot,
        ),
      ).toBe(false);

      const spoofedText = ['session-42', root].join(' ');
      writeFileSync(transcript, `${JSON.stringify({ type: 'message', text: spoofedText })}\n`);
      expect(
        transcriptMatchesBinding(
          transcript,
          { runtime: 'claude', id: 'session-42', projectRoot: root },
          root,
        ),
      ).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(otherRoot, { recursive: true, force: true });
    }
  });

  it('accepts a Codex transcript across linked worktrees but rejects a separate clone', () => {
    const sandbox = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-ownership-'));
    const primary = nodePath.join(sandbox, 'primary');
    const linked = nodePath.join(sandbox, 'linked');
    const clone = nodePath.join(sandbox, 'clone');
    const transcript = nodePath.join(sandbox, 'rollout-thread-42.jsonl');
    try {
      runGit('init', '--quiet', primary);
      runGit('-C', primary, 'config', 'user.email', 'test@example.com');
      runGit('-C', primary, 'config', 'user.name', 'Test');
      writeFileSync(nodePath.join(primary, 'README.md'), 'fixture\n');
      runGit('-C', primary, 'add', 'README.md');
      runGit('-C', primary, 'commit', '--quiet', '-m', 'fixture');
      runGit('-C', primary, 'branch', 'linked-branch');
      runGit('-C', primary, 'worktree', 'add', '--quiet', linked, 'linked-branch');
      runGit('clone', '--quiet', primary, clone);
      writeFileSync(
        transcript,
        `${JSON.stringify({ type: 'session_meta', sessionId: 'thread-42', cwd: linked })}\n`,
      );

      expect(
        transcriptMatchesBinding(
          transcript,
          { runtime: 'codex', id: 'thread-42', projectRoot: primary },
          primary,
        ),
      ).toBe(true);
      expect(
        transcriptMatchesBinding(
          transcript,
          { runtime: 'codex', id: 'thread-42', projectRoot: clone },
          clone,
        ),
      ).toBe(false);
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });

  it('accepts a real Cursor transcript only when its canonical path matches the bound id', () => {
    const root = mkdtempSync(nodePath.join(tmpdir(), 'safeword-cursor-transcript-'));
    const id = 'c2f6d84a-473f-47a3-824d-1107b75f23ce';
    const directory = nodePath.join(root, 'agent-transcripts', id);
    const transcript = nodePath.join(directory, `${id}.jsonl`);
    mkdirSync(directory, { recursive: true });
    writeFileSync(
      transcript,
      `${JSON.stringify({ role: 'user', message: { content: [{ type: 'text', text: 'hello' }] } })}\n`,
    );

    expect(
      transcriptMatchesBinding(transcript, { runtime: 'cursor', id, projectRoot: root }, root),
    ).toBe(true);
    expect(
      transcriptMatchesBinding(
        transcript,
        { runtime: 'cursor', id: 'different-id', projectRoot: root },
        root,
      ),
    ).toBe(false);
    expect(
      transcriptMatchesBinding(
        nodePath.join(directory, 'subagents', `${id}.jsonl`),
        { runtime: 'cursor', id, projectRoot: root },
        root,
      ),
    ).toBe(false);
  });
});
