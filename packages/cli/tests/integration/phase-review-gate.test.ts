/**
 * Integration test for the NMSD94 Tier 2 phase-advance gate, wired into the real
 * pre-tool-quality hook. A ticket.md edit that changes `phase:` is blocked until
 * an independent phase-exit review stamp exists for the phase being left — across
 * both Write and Edit, including old skips and the end-to-end loop via
 * write-review-stamp --phase.
 */

import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  resolveReviewBase,
  reviewBaseIdentity,
} from '../../templates/hooks/lib/closest-base-ref.js';
import { expectHookAllow, expectHookDeny, type HookResult } from '../helpers';

const GATE_PATH = nodePath.resolve(__dirname, '../../templates/hooks/pre-tool-quality.ts');
const STAMP_PATH = nodePath.resolve(__dirname, '../../templates/hooks/write-review-stamp.ts');
const TICKET_ID = 'ABC123';

const ticketBody = (phase: string): string =>
  [
    '---',
    'id: ABC123',
    'type: feature',
    `phase: ${phase}`,
    'status: in_progress',
    'last_modified: 2026-06-03T00:00:00.000Z',
    'scope:',
    '  - does a thing',
    'out_of_scope:',
    '  - unrelated things',
    'done_when:',
    '  - thing is done',
    '---',
    '',
    '# Ticket',
    '',
  ].join('\n');

describe('NMSD94 Tier 2 phase-advance gate (wired)', () => {
  let projectRoot: string;
  let pluginRoot: string;
  let ticketDirectory: string;
  let ticketFile: string;

  function runGateWrite(
    newPhase: string,
    extraEnvironment: Record<string, string> = {},
  ): HookResult {
    return runGate('Write', { content: ticketBody(newPhase) }, extraEnvironment);
  }

  function runGate(
    toolName: 'Write' | 'Edit' | 'MultiEdit',
    fields: Record<string, unknown>,
    extraEnvironment: Record<string, string> = {},
  ): HookResult {
    const childEnvironment: NodeJS.ProcessEnv = {
      ...process.env,
      CLAUDE_PROJECT_DIR: projectRoot,
      CLAUDE_PLUGIN_ROOT: pluginRoot,
      ...extraEnvironment,
    };
    const result = spawnSync('bun', [GATE_PATH], {
      input: JSON.stringify({
        tool_name: toolName,
        tool_input: { file_path: ticketFile, ...fields },
      }),
      encoding: 'utf8',
      env: childEnvironment,
    });
    return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
  }

  function runGateEdit(
    fromPhase: string,
    toPhase: string,
    extraEnvironment: Record<string, string> = {},
  ): HookResult {
    return runGate(
      'Edit',
      { old_string: `phase: ${fromPhase}`, new_string: `phase: ${toPhase}` },
      extraEnvironment,
    );
  }

  function stampPhase(phase: string): void {
    spawnSync('bun', [STAMP_PATH, '--phase', phase], {
      cwd: projectRoot,
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot, CLAUDE_SESSION_ID: 'sess-1' },
    });
  }

  function stampVerifiedPhase(
    phase: string,
    author = 'claude',
    expectedStatus = 0,
    extraTargets: string[] = [],
  ): string {
    const reviewer = author === 'claude' ? 'codex' : 'claude';
    const reviewId =
      phase === 'scenario-gate'
        ? 'b3f1c2d4-0000-4000-8000-000000000004'
        : 'b3f1c2d4-0000-4000-8000-000000000003';
    const base = resolveReviewBase(projectRoot);
    const target =
      phase === 'implement'
        ? 'packages/cli/src/feature.ts'
        : `.safeword-project/tickets/${TICKET_ID}/feature.feature`;
    writeFileSync(
      nodePath.join(pluginRoot, `response-${reviewId}.json`),
      JSON.stringify({
        data: {
          review_id: reviewId,
          review_base: reviewBaseIdentity(base),
          status: 'approved',
          review_kind: phase === 'scenario-gate' ? 'scenario-gate' : 'quality-review',
          review_started_at: '2026-06-03T01:00:00Z',
          review_completed_at: '2026-06-03T01:30:00Z',
          review_targets:
            phase === 'implement'
              ? [target, '.safeword/config.json', ...extraTargets]
              : [target, ...extraTargets],
          independence: 'cross-agent',
          author_agent: author,
          actual_reviewer: reviewer,
        },
      }),
    );
    const result = spawnSync(
      'bun',
      [
        STAMP_PATH,
        '--author-agent',
        author,
        '--reviewer-agent',
        reviewer,
        '--independence',
        'cross-agent',
        '--review-id',
        reviewId,
        '--phase',
        phase,
      ],
      {
        cwd: projectRoot,
        encoding: 'utf8',
        env: {
          ...process.env,
          CLAUDE_PROJECT_DIR: projectRoot,
          CLAUDE_PLUGIN_ROOT: pluginRoot,
          CLAUDE_SESSION_ID: 'sess-1',
        },
      },
    );
    expect(result.status, result.stdout).toBe(expectedStatus);
    return result.stdout;
  }

  function recordChatApproval(): void {
    writeFileSync(
      nodePath.join(pluginRoot, 'response-scenario-handoff.json'),
      '{"status":"accepted"}',
    );
  }

  function writeConfig(reviewGate: boolean | string[]): void {
    mkdirSync(nodePath.join(projectRoot, '.safeword'), { recursive: true });
    writeFileSync(
      nodePath.join(projectRoot, '.safeword', 'config.json'),
      JSON.stringify({ reviewGate }),
    );
  }

  function commitFeature(): void {
    expect(spawnSync('git', ['-C', projectRoot, 'add', 'packages/cli/src/feature.ts']).status).toBe(
      0,
    );
    expect(
      spawnSync('git', [
        '-C',
        projectRoot,
        '-c',
        'commit.gpgsign=false',
        '-c',
        'user.name=Safeword Test',
        '-c',
        'user.email=test@example.com',
        'commit',
        '-m',
        'feature work',
      ]).status,
    ).toBe(0);
  }

  beforeEach(() => {
    projectRoot = mkdtempSync(nodePath.join(tmpdir(), 'phase-gate-'));
    pluginRoot = mkdtempSync(nodePath.join(tmpdir(), 'phase-gate-cli-'));
    mkdirSync(nodePath.join(pluginRoot, 'runtime'), { recursive: true });
    writeFileSync(
      nodePath.join(pluginRoot, 'runtime', 'cli.js'),
      [
        "import { readFileSync } from 'node:fs';",
        "import nodePath from 'node:path';",
        "const id = process.argv[2] === 'hook' ? process.argv[3] : process.argv[4];",
        "process.stdout.write(readFileSync(nodePath.join(import.meta.dirname, '..', `response-${id}.json`), 'utf8'));",
      ].join('\n'),
    );
    ticketDirectory = nodePath.join(projectRoot, '.safeword-project', 'tickets', TICKET_ID);
    mkdirSync(ticketDirectory, { recursive: true });
    ticketFile = nodePath.join(ticketDirectory, 'ticket.md');
    writeFileSync(ticketFile, ticketBody('define-behavior'));
    writeFileSync(
      nodePath.join(ticketDirectory, 'spec.md'),
      '# Spec\n\n## Jobs To Be Done\n\nskip: phase-review fixture\n',
    );
    writeFileSync(nodePath.join(ticketDirectory, 'dimensions.md'), 'skip: phase-review fixture\n');
    writeFileSync(nodePath.join(ticketDirectory, 'feature.feature'), 'Feature: fixture\n');
    const implementationFile = nodePath.join(projectRoot, 'packages', 'cli', 'src', 'feature.ts');
    mkdirSync(nodePath.dirname(implementationFile), { recursive: true });
    writeFileSync(implementationFile, 'export const value = 1;\n');
    writeFileSync(
      nodePath.join(projectRoot, '.gitignore'),
      '.safeword-project/quality-state*.json\n.safeword-project/skill-invocations.log\n',
    );
    expect(spawnSync('git', ['init', '-b', 'main', projectRoot]).status).toBe(0);
    expect(spawnSync('git', ['-C', projectRoot, 'add', '.']).status).toBe(0);
    expect(
      spawnSync(
        'git',
        ['-C', projectRoot, '-c', 'commit.gpgsign=false', 'commit', '-m', 'fixture baseline'],
        {
          env: {
            ...process.env,
            GIT_AUTHOR_NAME: 'Safeword Test',
            GIT_AUTHOR_EMAIL: 'test@example.com',
            GIT_COMMITTER_NAME: 'Safeword Test',
            GIT_COMMITTER_EMAIL: 'test@example.com',
          },
        },
      ).status,
    ).toBe(0);
    writeFileSync(implementationFile, 'export const value = 2;\n');
    writeConfig(true);
  });

  afterEach(() => {
    rmSync(projectRoot, { recursive: true, force: true });
    rmSync(pluginRoot, { recursive: true, force: true });
  });

  it('allows Write and Edit to enter scenario review without a general approval', () => {
    expectHookAllow(runGateWrite('scenario-gate'));
    expectHookAllow(runGateEdit('define-behavior', 'scenario-gate'));
  });

  const pastScenarios = 'plan-implementation\nphase_skips:\n  - scenario-gate: checked on the PR';

  it.each(['scenario-gate', 'define-behavior'])(
    'stops a justified jump at the scenario review selected by %s',
    phase => {
      writeConfig([phase]);
      expectHookDeny(runGateWrite(pastScenarios), 'phase: scenario-gate');
      expectHookDeny(runGateEdit('define-behavior', pastScenarios), 'phase: scenario-gate');
      const batch = runGate('MultiEdit', {
        edits: [
          { old_string: 'phase: define-behavior', new_string: 'phase: plan-implementation' },
          {
            old_string: 'status: in_progress',
            new_string: 'status: in_progress\nphase_skips:\n  - scenario-gate: checked on the PR',
          },
        ],
      });
      expectHookDeny(batch, 'phase: scenario-gate');
      expectHookAllow(runGateWrite('scenario-gate'));
    },
  );

  it('stops at the first required review even after an unguarded phase', () => {
    writeFileSync(ticketFile, ticketBody('plan-implementation'));
    writeConfig(['implement', 'verify']);
    const jump = [
      'done',
      'phase_skips:',
      '  - plan-execution: steps already documented',
      '  - implement: code already committed',
      '  - verify: tests already passed',
    ].join('\n');
    expectHookDeny(runGateWrite(jump), 'phase: implement');
  });

  it('keeps justified skips available when the skipped review is disabled', () => {
    writeConfig(['plan-implementation']);
    expectHookAllow(runGateWrite(pastScenarios));
    writeConfig(false);
    expectHookAllow(runGateEdit('define-behavior', pastScenarios));
  });

  it('prevents a feature from skipping review while changing its type', () => {
    writeConfig(['scenario-gate']);
    const task = ticketBody(pastScenarios).replace('type: feature', 'type: task');
    expectHookDeny(runGate('Write', { content: task }), 'phase: scenario-gate');
  });

  it('lets a legacy feature return to intake to start the required reviews', () => {
    writeFileSync(ticketFile, ticketBody('legacy'));
    expectHookAllow(runGateWrite('intake'));
  });

  it('lets a task restart as a feature at intake and requires its first review', () => {
    writeFileSync(ticketFile, ticketBody('implement').replace('type: feature', 'type: task'));
    expectHookAllow(runGateWrite('intake'));
    writeFileSync(ticketFile, ticketBody('intake'));
    expectHookDeny(runGateWrite('define-behavior'), 'Phase "intake" has no independent');
  });

  it('requires intake review when creating a feature or converting a task past intake', () => {
    const jump = 'define-behavior\nphase_skips:\n  - intake: work already scoped';
    rmSync(ticketFile);
    expectHookDeny(runGateWrite(jump), 'phase: intake');
    writeFileSync(ticketFile, ticketBody('define-behavior').replace('type: feature', 'type: task'));
    expectHookDeny(runGateWrite(jump), 'phase: intake');
  });

  it.each(['', 'phase: legacy'])('keeps intake review when repairing "%s"', prior => {
    writeConfig(['intake']);
    writeFileSync(
      ticketFile,
      ticketBody('intake').replace('phase: intake', () => prior),
    );
    expectHookDeny(runGateWrite('define-behavior'), 'phase: intake');
    expectHookAllow(runGateWrite('intake'));
  });

  it.each(['intake', 'define-behavior', 'scenario-gate', 'plan-implementation', 'plan-execution'])(
    'lets a feature go back from implement to %s without a review',
    phase => {
      writeFileSync(ticketFile, ticketBody('implement'));
      expectHookAllow(runGateEdit('implement', phase));
      expectHookDeny(runGateEdit('implement', 'verify'), 'Phase "implement" has no independent');
    },
  );

  it('still reviews the phase a task leaves when it goes back', () => {
    // Nothing makes a task step through each phase, so going back could skip a review.
    writeFileSync(ticketFile, ticketBody('implement').replace('type: feature', 'type: task'));
    expectHookDeny(runGateEdit('implement', 'intake'), 'Phase "implement" has no independent');
  });

  it.each(['claude', 'codex'])(
    'requires a current specialist stamp and owner approval for %s',
    author => {
      writeFileSync(ticketFile, ticketBody('scenario-gate'));
      expectHookAllow(runGateEdit('scenario-gate', 'define-behavior'));
      expectHookDeny(runGateWrite('plan-implementation'), 'scenario-gate');
      stampVerifiedPhase('define-behavior', author);
      expectHookDeny(runGateWrite('plan-implementation'), 'scenario-gate');
      stampVerifiedPhase('scenario-gate', author);
      expectHookDeny(runGateWrite('plan-implementation'), 'Scenario acceptance');
      expectHookDeny(runGateEdit('scenario-gate', 'plan-implementation'), 'Scenario acceptance');
      recordChatApproval();
      expectHookAllow(runGateEdit('scenario-gate', 'plan-implementation'));
      const file = nodePath.join(pluginRoot, 'response-b3f1c2d4-0000-4000-8000-000000000004.json');
      const response = JSON.parse(readFileSync(file, 'utf8'));
      response.data.status = 'stale';
      writeFileSync(file, JSON.stringify(response));
      expectHookDeny(runGateWrite('plan-implementation'), 'no independent review stamp');
    },
  );

  it('accepts a verified Cursor stamp in Codex without allowing a relabeled receipt', () => {
    expect(spawnSync('git', ['-C', projectRoot, 'checkout', '-b', 'feature/handoff']).status).toBe(
      0,
    );
    writeFileSync(ticketFile, ticketBody('implement'));
    const advance = () => runGateEdit('implement', 'verify', { SAFEWORD_AGENT_RUNTIME: 'codex' });
    expectHookDeny(advance(), 'no independent review stamp');
    stampVerifiedPhase('implement', 'cursor');
    expectHookAllow(advance());

    // The current runtime can change. The recorded author must still match the stamp.
    const file = nodePath.join(pluginRoot, 'response-b3f1c2d4-0000-4000-8000-000000000003.json');
    const response = JSON.parse(readFileSync(file, 'utf8'));
    response.data.author_agent = 'codex';
    writeFileSync(file, JSON.stringify(response));
    expectHookDeny(advance(), 'no independent review stamp');
  });

  it('requires committed work on local main at both stamp write and phase exit', () => {
    const git = (...args: string[]) => {
      expect(spawnSync('git', ['-C', projectRoot, ...args]).status).toBe(0);
    };
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    writeFileSync(nodePath.join(projectRoot, 'committed.ts'), 'export const value = 1;');
    git('add', 'committed.ts');
    git(
      '-c',
      'commit.gpgsign=false',
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      'commit',
      '-m',
      'local work',
    );
    writeFileSync(ticketFile, ticketBody('implement'));
    expect(stampVerifiedPhase('implement', 'claude', 1)).toContain('committed.ts');
    stampVerifiedPhase('implement', 'claude', 0, ['committed.ts']);
    expectHookAllow(runGateEdit('implement', 'verify'));
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    expectHookDeny(runGateEdit('implement', 'verify'), 'no independent review stamp');
  });

  it.each(['grok', 'cursor'])('lets a Grok session advance on a review stamped %s', author => {
    const grok = { SAFEWORD_AGENT_RUNTIME: 'grok' };
    writeFileSync(ticketFile, ticketBody('scenario-gate'));
    expectHookDeny(runGateWrite('plan-implementation', grok), 'scenario-gate');
    stampVerifiedPhase('scenario-gate', author);
    expectHookAllow(runGateWrite('plan-implementation', grok));
  });

  it('says why the newest recorded review no longer counts', () => {
    expect(spawnSync('git', ['-C', projectRoot, 'checkout', '-b', 'feature/review']).status).toBe(
      0,
    );
    writeFileSync(ticketFile, ticketBody('implement'));
    stampVerifiedPhase('implement');
    expectHookAllow(runGateEdit('implement', 'verify'));
    const reviewId = 'b3f1c2d4-0000-4000-8000-000000000003';
    const file = nodePath.join(pluginRoot, `response-${reviewId}.json`);
    const response = JSON.parse(readFileSync(file, 'utf8'));
    response.data.status = 'stale';
    writeFileSync(file, JSON.stringify(response));

    const result = runGateEdit('implement', 'verify');

    expectHookDeny(result, `review ${reviewId} is stale`);
    expectHookDeny(result, 'context files');
    expectHookDeny(result, 'Run safeword review run');

    // A newer review is already deciding, so asking for another would contradict the reason.
    response.data.status = 'superseded';
    writeFileSync(file, JSON.stringify(response));
    const superseded = runGateEdit('implement', 'verify');
    expectHookDeny(superseded, 'wait for it');
    expectHookDeny(superseded, 'Stamps were read from');
    expect(superseded.stdout).not.toContain('Run safeword review run');
  });

  it.each([true, false])(
    'requires the specialist to cover the ledger (feature declared: %s)',
    declared => {
      writeFileSync(ticketFile, ticketBody('scenario-gate'));
      const folder = `.safeword-project/tickets/${TICKET_ID}`;
      writeFileSync(
        nodePath.join(ticketDirectory, 'test-definitions.md'),
        declared
          ? `Feature source: \`${folder}/feature.feature\`\n`
          : '### Scenario: Legacy example\n',
      );
      stampVerifiedPhase('scenario-gate', 'claude', 1);
      recordChatApproval();
      expectHookDeny(runGateWrite('plan-implementation'), 'no independent review stamp');
      stampVerifiedPhase('scenario-gate', 'claude', 0, [`${folder}/test-definitions.md`]);
      expectHookAllow(runGateWrite('plan-implementation'));
    },
  );

  it.each(['define-behavior', 'scenario-gate'])('honors a gate selecting only %s', phase => {
    writeFileSync(ticketFile, ticketBody('scenario-gate'));
    writeConfig([phase]);
    expectHookDeny(runGateWrite('plan-implementation'), 'no independent review stamp');
    expectHookDeny(
      runGateWrite('plan-implementation'),
      'safeword project runtime write-review-stamp -- --review-id <review_id> --independence <independence>',
    );
    stampVerifiedPhase('scenario-gate');
    expectHookDeny(runGateWrite('plan-implementation'), 'Scenario acceptance');
    recordChatApproval();
    expectHookAllow(runGateWrite('plan-implementation'));
  });

  it.each(['local', 'remote'] as const)(
    'requires all work since the remote base when the %s default ref is closer to HEAD',
    closerReference => {
      const baseline = spawnSync('git', ['-C', projectRoot, 'rev-parse', 'HEAD'], {
        encoding: 'utf8',
      }).stdout.trim();
      const historicalFile = nodePath.join(projectRoot, 'historical.txt');
      writeFileSync(historicalFile, 'unrelated history\n');
      expect(spawnSync('git', ['-C', projectRoot, 'add', 'historical.txt']).status).toBe(0);
      expect(
        spawnSync('git', [
          '-C',
          projectRoot,
          '-c',
          'commit.gpgsign=false',
          '-c',
          'user.name=Safeword Test',
          '-c',
          'user.email=test@example.com',
          'commit',
          '-m',
          'unrelated history',
        ]).status,
      ).toBe(0);
      const newer = spawnSync('git', ['-C', projectRoot, 'rev-parse', 'HEAD'], {
        encoding: 'utf8',
      }).stdout.trim();
      expect(spawnSync('git', ['-C', projectRoot, 'checkout', '-b', 'feature/review']).status).toBe(
        0,
      );
      if (closerReference === 'remote') {
        expect(
          spawnSync('git', ['-C', projectRoot, 'update-ref', 'refs/heads/main', baseline]).status,
        ).toBe(0);
        expect(
          spawnSync('git', ['-C', projectRoot, 'update-ref', 'refs/remotes/origin/main', newer])
            .status,
        ).toBe(0);
      } else {
        expect(
          spawnSync('git', ['-C', projectRoot, 'update-ref', 'refs/remotes/origin/main', baseline])
            .status,
        ).toBe(0);
      }
      expect(
        spawnSync('git', [
          '-C',
          projectRoot,
          'symbolic-ref',
          'refs/remotes/origin/HEAD',
          'refs/remotes/origin/main',
        ]).status,
      ).toBe(0);
      writeFileSync(
        nodePath.join(projectRoot, 'packages/cli/src/feature.ts'),
        'export const value = 3;\n',
      );
      commitFeature();
      writeFileSync(ticketFile, ticketBody('implement'));

      if (closerReference === 'local') {
        expect(stampVerifiedPhase('implement', 'claude', 1)).toContain('historical.txt');
      }
      stampVerifiedPhase(
        'implement',
        'claude',
        0,
        closerReference === 'local' ? ['historical.txt'] : [],
      );
      expectHookAllow(runGateEdit('implement', 'verify'));
    },
  );

  it('keeps an incomplete implement review blocked when default refs diverge', () => {
    const baseline = spawnSync('git', ['-C', projectRoot, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
    }).stdout.trim();
    writeFileSync(nodePath.join(projectRoot, 'historical.txt'), 'local default history\n');
    expect(spawnSync('git', ['-C', projectRoot, 'add', 'historical.txt']).status).toBe(0);
    expect(
      spawnSync('git', [
        '-C',
        projectRoot,
        '-c',
        'commit.gpgsign=false',
        '-c',
        'user.name=Safeword Test',
        '-c',
        'user.email=test@example.com',
        'commit',
        '-m',
        'local default history',
      ]).status,
    ).toBe(0);
    expect(spawnSync('git', ['-C', projectRoot, 'checkout', '-b', 'feature/review']).status).toBe(
      0,
    );
    expect(
      spawnSync('git', ['-C', projectRoot, 'checkout', '-b', 'remote-snapshot', baseline]).status,
    ).toBe(0);
    writeFileSync(nodePath.join(projectRoot, 'remote.txt'), 'remote default history\n');
    expect(spawnSync('git', ['-C', projectRoot, 'add', 'remote.txt']).status).toBe(0);
    expect(
      spawnSync('git', [
        '-C',
        projectRoot,
        '-c',
        'commit.gpgsign=false',
        '-c',
        'user.name=Safeword Test',
        '-c',
        'user.email=test@example.com',
        'commit',
        '-m',
        'remote default history',
      ]).status,
    ).toBe(0);
    expect(
      spawnSync('git', ['-C', projectRoot, 'update-ref', 'refs/remotes/origin/main', 'HEAD'])
        .status,
    ).toBe(0);
    expect(
      spawnSync('git', [
        '-C',
        projectRoot,
        'symbolic-ref',
        'refs/remotes/origin/HEAD',
        'refs/remotes/origin/main',
      ]).status,
    ).toBe(0);
    expect(spawnSync('git', ['-C', projectRoot, 'checkout', 'feature/review']).status).toBe(0);
    writeFileSync(
      nodePath.join(projectRoot, 'packages/cli/src/feature.ts'),
      'export const value = 3;\n',
    );
    commitFeature();
    writeFileSync(ticketFile, ticketBody('implement'));

    stampVerifiedPhase('implement', 'claude', 0, ['historical.txt']);
    const responsePath = nodePath.join(
      pluginRoot,
      'response-b3f1c2d4-0000-4000-8000-000000000003.json',
    );
    const response = JSON.parse(readFileSync(responsePath, 'utf8')) as {
      data: { review_targets: string[] };
    };
    response.data.review_targets = ['.safeword/config.json'];
    writeFileSync(responsePath, JSON.stringify(response));

    expectHookDeny(runGateEdit('implement', 'verify'), 'no independent review stamp');
  });

  it('does not accept an empty implementation claim after main reaches the feature commit', () => {
    expect(spawnSync('git', ['-C', projectRoot, 'checkout', '-b', 'feature/review']).status).toBe(
      0,
    );
    writeFileSync(
      nodePath.join(projectRoot, 'packages/cli/src/feature.ts'),
      'export const value = 3;\n',
    );
    writeFileSync(ticketFile, ticketBody('implement'));
    expect(spawnSync('git', ['-C', projectRoot, 'add', '.']).status).toBe(0);
    expect(
      spawnSync('git', [
        '-C',
        projectRoot,
        '-c',
        'commit.gpgsign=false',
        '-c',
        'user.name=Safeword Test',
        '-c',
        'user.email=test@example.com',
        'commit',
        '-m',
        'feature work',
      ]).status,
    ).toBe(0);
    stampVerifiedPhase('implement');
    expect(
      spawnSync('git', ['-C', projectRoot, 'update-ref', 'refs/heads/main', 'HEAD']).status,
    ).toBe(0);

    expectHookDeny(runGateEdit('implement', 'verify'), 'no independent review stamp');
  });

  it('names the missing branch history instead of blaming the review', () => {
    writeFileSync(ticketFile, ticketBody('implement'));
    const git = (...parameters: string[]) =>
      spawnSync(
        'git',
        [
          '-C',
          projectRoot,
          '-c',
          'user.name=Test',
          '-c',
          'user.email=test@example.com',
          ...parameters,
        ],
        { encoding: 'utf8' },
      );
    expect(git('branch', '-m', 'feature/review').status).toBe(0);
    const unrelated = git('commit-tree', '-m', 'unrelated', 'HEAD^{tree}').stdout.trim();
    expect(git('update-ref', 'refs/heads/main', unrelated).status).toBe(0);
    expect(git('merge-base', 'main', 'HEAD').status).toBe(1);

    const refusal = stampVerifiedPhase('implement', 'claude', 1);

    expect(refusal).toContain('Git cannot tell what this branch changed');
    expect(refusal).toContain('Fetch the branch this work started from');
    expect(refusal).not.toContain('did not cover');
  });

  it('allows phase advancement with ABSENT demand after the required review', () => {
    writeFileSync(
      nodePath.join(ticketDirectory, 'spec.md'),
      '# Spec\n\n## Product Bet\n\n**Problem / Why now:** Demand: ABSENT. Validate with a manual pilot.\n\n**Success threshold:** Three teams complete the pilot.\n\n## Jobs To Be Done\n\nskip: phase-review fixture\n',
    );
    writeFileSync(ticketFile, ticketBody('scenario-gate'));
    stampVerifiedPhase('scenario-gate');
    expectHookDeny(runGateWrite('plan-implementation'), 'Scenario acceptance');
    recordChatApproval();
    expectHookAllow(runGateWrite('plan-implementation'));
  });

  it('does not accept a claim-free stamp from write-review-stamp --phase', () => {
    writeFileSync(ticketFile, ticketBody('scenario-gate'));
    stampPhase('scenario-gate');
    expectHookDeny(runGateWrite('plan-implementation'), 'no independent review stamp');
  });

  it('refuses a logged skip and still requires acceptance after a real review', () => {
    writeFileSync(ticketFile, ticketBody('scenario-gate'));
    const log = nodePath.join(projectRoot, '.safeword-project', 'skill-invocations.log');
    const skip = 'now sess-1 review:ABC123:phase@scenario-gate skip: reviewer unavailable\n';
    appendFileSync(log, skip);
    const blocked = runGateWrite('plan-implementation');
    expectHookDeny(blocked, 'no independent review stamp');
    expectHookDeny(blocked, 'test-definitions.md');
    expectHookDeny(blocked, 'write-review-stamp');
    stampVerifiedPhase('scenario-gate');
    appendFileSync(log, skip);
    expectHookDeny(runGateEdit('scenario-gate', 'plan-implementation'), 'Scenario acceptance');
    recordChatApproval();
    expectHookAllow(runGateWrite('plan-implementation'));
    expect(readFileSync(log, 'utf8')).toContain(skip);
  });

  it.each(['implement', 'verify'])('reopens a closed ticket to %s without a done review', phase => {
    const closed = ticketBody('done')
      .replace('type: feature', 'type: task')
      .replace('status: in_progress', 'status: done');
    writeFileSync(ticketFile, closed);

    expectHookAllow(runGateEdit('done', phase));
  });

  it('still reviews the next phase exit after a ticket is reopened', () => {
    writeFileSync(ticketFile, ticketBody('implement').replace('type: feature', 'type: task'));

    appendFileSync(
      nodePath.join(projectRoot, '.safeword-project', 'skill-invocations.log'),
      'now old-session review:ABC123:phase@implement skip: previously approved\n',
    );
    expectHookDeny(runGateEdit('implement', 'verify'), 'Phase "implement" has no independent');
  });

  it('allows a ticket.md edit that does not change the phase', () => {
    expectHookAllow(runGateWrite('define-behavior'));
  });

  it('is inert when reviewGate is explicitly off', () => {
    writeFileSync(ticketFile, ticketBody('scenario-gate'));
    writeConfig(false);
    expectHookAllow(runGateWrite('plan-implementation'));
  });

  it('blocks by default when reviewGate is absent', () => {
    writeFileSync(ticketFile, ticketBody('scenario-gate'));
    rmSync(nodePath.join(projectRoot, '.safeword', 'config.json'));
    expectHookDeny(runGateWrite('plan-implementation'), 'no independent review stamp');
  });
});
