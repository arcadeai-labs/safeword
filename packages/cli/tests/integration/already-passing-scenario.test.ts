/**
 * An earlier scenario's code can make a later scenario pass before it has ever failed. The GREEN
 * check still needs a reviewed failing run, so the author declares a temporary break, gets that
 * failure reviewed, restores the code and then ticks GREEN (ticket ZT2RJ9).
 */

import { spawnSync } from 'node:child_process';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  assertTestCliFresh,
  createTemporaryDirectory,
  expectHookAllow,
  type HookResult,
  initGitRepo,
  removeTemporaryDirectory,
  runCli,
  writeTestFile,
} from '../helpers.js';
import {
  claudeReviewerShellPrelude,
  cleanupTrustedReviewerDirectories,
  createTrustedReviewerDirectory,
} from '../review-fixtures.js';

const PACKAGED_CLI = nodePath.resolve(import.meta.dirname, '../../dist/cli.js');
const LEDGER = '.project/tickets/SHOP01-reserve/test-definitions.md';
const SCENARIO = 'Scenario: Decline a repeated request when the item is still sold out';
const PROOF = 'tests/repeated-request.cjs';
const EXPECTED_FAILURE = 'Then failed: expected declined, got reserved';
const BREAK = 'src/shop.cjs: restock the item after a declined request';

const WORKING_SHOP = `exports.createShop = stock => ({
  reserve() {
    if (stock === 0) return 'declined';
    stock -= 1;
    return 'reserved';
  },
});
`;
const BROKEN_SHOP = WORKING_SHOP.replace(
  "if (stock === 0) return 'declined';",
  "if (stock === 0) { stock = 1; return 'declined'; }",
);

/** A reviewer that approves everything, so only Safeword's own check can refuse. */
function installApprovingReviewer(): string {
  const executable = nodePath.join(
    createTrustedReviewerDirectory('safeword-already-passing-'),
    'claude',
  );
  writeFileSync(
    executable,
    String.raw`${claudeReviewerShellPrelude()}
printf '{"schema_version":1,"dispatch_id":"%s","evidence_records":{"schema_version":1,"records":[]},"reviewer_agent":"claude","verdict":"approve","summary":"approved","findings":[]}\n' "$dispatch_id"
`,
  );
  chmodSync(executable, 0o755);
  return nodePath.dirname(executable);
}

function denialReason(result: HookResult): string {
  expect(result.status, result.stderr).toBe(0);
  const { hookSpecificOutput } = JSON.parse(result.stdout) as {
    hookSpecificOutput: { permissionDecision: string; permissionDecisionReason: string };
  };
  expect(hookSpecificOutput.permissionDecision).toBe('deny');
  return hookSpecificOutput.permissionDecisionReason;
}

describe('finishing a scenario that already passes', () => {
  let project: string;
  let reviewerBin: string;
  let reviewKeyRoot: string;

  function runProof() {
    return spawnSync(process.execPath, [PROOF], { cwd: project, encoding: 'utf8' });
  }

  async function reviewRed(...extra: string[]): Promise<Record<string, unknown>> {
    const result = await runCli(
      [
        '--json',
        '--no-input',
        'review',
        'run',
        'executable-red',
        PROOF,
        '--agent-handoff',
        '--scenario',
        SCENARIO,
        '--ledger',
        LEDGER,
        '--proof-cwd',
        '.',
        '--evidence-class',
        'pure-contract',
        '--expected-failure',
        EXPECTED_FAILURE,
        '--execution-timeout',
        '5000',
        '--execute',
        JSON.stringify([process.execPath, PROOF]),
        ...extra,
        '--cwd',
        project,
      ],
      {
        cwd: project,
        env: {
          PATH: `${reviewerBin}:/usr/bin:/bin`,
          SAFEWORD_AGENT_RUNTIME: 'codex',
          SAFEWORD_NO_UPDATE_CHECK: '1',
          SAFEWORD_REVIEW_KEY_ROOT: reviewKeyRoot,
        },
      },
    );
    return (JSON.parse(result.stdout) as { data: Record<string, unknown> }).data;
  }

  function tickGreen(): HookResult {
    return spawnSync(
      process.execPath,
      [PACKAGED_CLI, 'hook', 'codex', 'pre-tool-use', '--plugin-hook'],
      {
        cwd: project,
        input: JSON.stringify({
          hook_event_name: 'PreToolUse',
          session_id: 'already-passing',
          tool_name: 'Edit',
          tool_input: {
            file_path: nodePath.join(project, LEDGER),
            old_string: '- [ ] GREEN',
            new_string: `- [x] GREEN ${head('HEAD~1')}`,
          },
        }),
        encoding: 'utf8',
        env: {
          ...process.env,
          CLAUDE_PLUGIN_ROOT: '',
          CLAUDE_PROJECT_DIR: project,
          NODE_ENV: 'test',
          SAFEWORD_PLUGIN_CLI: PACKAGED_CLI,
          SAFEWORD_REVIEW_KEY_ROOT: reviewKeyRoot,
        },
      },
    );
  }

  function git(...args: string[]): string {
    const result = spawnSync('git', args, { cwd: project, encoding: 'utf8' });
    expect(result.status, result.stderr).toBe(0);
    return result.stdout.trim();
  }

  function head(revision = 'HEAD'): string {
    return git('rev-parse', '--short', revision);
  }

  beforeAll(assertTestCliFresh);

  beforeEach(() => {
    project = createTemporaryDirectory();
    initGitRepo(project);
    reviewerBin = installApprovingReviewer();
    // Outside the project: trusted CLIs ignore a key root project code could write.
    reviewKeyRoot = createTrustedReviewerDirectory('safeword-review-keys-');
    writeTestFile(
      project,
      '.safeword/config.json',
      `${JSON.stringify({ crossAgentReviewRoutes: { codex: [{ reviewer: 'claude', model: 'claude-opus-5' }] } })}\n`,
    );
    writeTestFile(project, '.safeword/SAFEWORD.md', '# Safeword\n');
    writeTestFile(project, 'src/shop.cjs', WORKING_SHOP);
    git('add', '.');
    git('commit', '-m', 'Decline requests for a sold-out item');
    writeTestFile(
      project,
      PROOF,
      `const { createShop } = require('../src/shop.cjs');
const shop = createShop(1);
shop.reserve();
if (shop.reserve() !== 'declined') throw new Error('Given failed: the item is not sold out');
const repeated = shop.reserve();
if (repeated !== 'declined') throw new Error('Then failed: expected declined, got ' + repeated);
`,
    );
    git('add', '.');
    git('commit', '-m', 'Test a repeated request');
    writeTestFile(
      project,
      '.project/tickets/SHOP01-reserve/ticket.md',
      [
        '---',
        'id: SHOP01',
        'type: task',
        'phase: implement',
        'status: in_progress',
        'scope:',
        '  - Decline sold-out requests.',
        'out_of_scope:',
        '  - Restocking.',
        'done_when:',
        '  - Repeated requests stay declined.',
        '---',
        '',
      ].join('\n'),
    );
    writeTestFile(
      project,
      LEDGER,
      `### ${SCENARIO}\n\n- [x] RED ${head()}\n- [ ] GREEN\n- [ ] REFACTOR\n`,
    );
  });

  afterEach(() => {
    removeTemporaryDirectory(project);
    cleanupTrustedReviewerDirectories();
  });

  it('allows GREEN once a declared temporary break has failed review and the code is restored', async () => {
    expect(runProof().status).toBe(0);
    await reviewRed();
    const refusal = denialReason(tickGreen());
    expect(refusal).toContain('already passes');
    expect(refusal).toContain('--temporary-break');

    writeTestFile(project, 'src/shop.cjs', BROKEN_SHOP);
    const reviewed = await reviewRed('--temporary-break', BREAK);
    expect(reviewed).toMatchObject({
      status: 'approved',
      execution_attestation: {
        temporary_break: BREAK,
        expected_failure: { matched: true },
        termination: { exit_code: 1 },
      },
    });
    git('restore', 'src/shop.cjs');

    expect(readFileSync(nodePath.join(project, 'src/shop.cjs'), 'utf8')).toBe(WORKING_SHOP);
    expect(runProof().status).toBe(0);
    expectHookAllow(tickGreen());
  });

  it('refuses GREEN when no run was reviewed', () => {
    expect(denialReason(tickGreen())).toContain('Cannot mark GREEN');
  });

  it('refuses GREEN when a break is declared but the scenario still passes', async () => {
    expect(await reviewRed('--temporary-break', BREAK)).toMatchObject({
      execution_attestation: { temporary_break: BREAK, termination: { exit_code: 0 } },
    });

    expect(denialReason(tickGreen())).toContain('Cannot mark GREEN');
  });
});
