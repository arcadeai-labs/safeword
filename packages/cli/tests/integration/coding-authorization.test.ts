import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import {
  appendFileSync,
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  createExecutionPlanDeliveryDefinition,
  normalizedExecutionPlanDigest,
  parseDeliveryPlanContract,
} from '../../src/execution-plan/delivery-checklist.js';
import { appendDesignDecision } from '../../src/review/approval-ledger.js';
import { scenarioHandoff } from '../../src/review/scenario-handoff.js';
import { updateSessionState } from '../../templates/hooks/lib/quality-state.js';
import { resolveRunIdentity } from '../../templates/hooks/lib/run-identity.js';
import {
  assertTestCliFresh,
  expectHookAllow,
  expectHookDeny,
  initGitRepo,
  removeTemporaryDirectory,
  runCli,
  testCliPath,
  TIMEOUT_ACCEPTANCE_LANE,
} from '../helpers.js';
import {
  planningFixturePlan,
  planningFixtureSpec,
} from '../installed-planning-context-fixtures.js';
import { writePlanningInventories } from '../planning-fixtures.js';
import {
  claudeReviewerShellPrelude,
  cleanupTrustedReviewerDirectories,
  createTrustedReviewerDirectory,
  primeFakeReviewer,
  snapshotReviewedProject,
} from '../review-fixtures.js';

const CATEGORIES = [
  'outcome and scope',
  'resolved decisions',
  'dependency and pull-request decomposition',
  'testing',
  'data and compatibility',
  'monitoring and failure signals',
  'security and privacy',
  'rollout and rollback',
  'documentation',
  'ownership and human dependencies',
  'completion evidence',
] as const;
const fixtureRoots: string[] = [];

function executionPlan(): string {
  const rows = CATEGORIES.map(
    (category, index) =>
      `| item-${index + 1} | ${category} | Deliver ${category}. | contributor | proof | open | missing |  |  |`,
  );
  return [
    '# Execution Plan',
    '',
    '## Proof specifications',
    '',
    '| Proof ID | Method | Scope | Boundary exercised | Qualifies as | Currency | Invocation |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    `| proof | command | integration | public authorization | real_boundary | current_required | {"type":"command","cwd":".","argv":[${JSON.stringify(process.execPath)},"--version"]} |`,
    '',
    '## Delivery checklist',
    '',
    '<!-- safeword:delivery-checklist:v1 -->',
    '',
    '| ID | Category | Obligation | Owner | Required proof | Disposition | Evidence class | Revision | Evidence, reason, or dependency |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

function mutateExecutionReview(
  root: string,
  mutate: (data: Record<string, unknown>) => Record<string, unknown>,
  latest = false,
): void {
  const ledger = readFileSync(nodePath.join(root, '.project', 'skill-invocations.log'), 'utf8');
  let reviewId: string | undefined;
  for (const stamp of ledger.matchAll(/phase@plan-execution[^\n]*review-id:(\S+)/gu)) {
    reviewId = stamp[1];
    if (!latest) break;
  }
  if (reviewId === undefined) throw new Error('plan-execution review id missing');
  const path = nodePath.join(root, '.safeword', 'state', 'reviews', `${reviewId}.json`);
  const record = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
  const { integrity: _integrity, ...unsigned } = record;
  const result = { ...(unsigned.result as Record<string, unknown>) };
  result.data = mutate({ ...(result.data as Record<string, unknown>) });
  const changed = { ...unsigned, result };
  const key = Buffer.from(
    readFileSync(
      nodePath.join(root, '.review-keys', 'safeword', 'review-integrity.key'),
      'utf8',
    ).trim(),
    'hex',
  );
  const integrity = createHmac('sha256', key)
    .update(realpathSync.native(root))
    .update('\0')
    .update(JSON.stringify(changed))
    .digest('hex');
  writeFileSync(path, `${JSON.stringify({ ...changed, integrity })}\n`);
}

function rewriteExecutionReviewStamp(root: string, rewrite: (line: string) => string): void {
  const ledgerPath = nodePath.join(root, '.project', 'skill-invocations.log');
  const lines = readFileSync(ledgerPath, 'utf8').split('\n');
  const index = lines.findIndex(line => line.includes('phase@plan-execution'));
  if (index === -1) throw new Error('plan-execution review stamp missing');
  lines[index] = rewrite(lines[index] ?? '');
  writeFileSync(ledgerPath, lines.join('\n'));
}

function installReviewer(): string {
  const directory = createTrustedReviewerDirectory('safeword-coding-authorization-');
  const bin = nodePath.join(directory, 'bin');
  mkdirSync(bin, { recursive: true });
  const executable = nodePath.join(bin, 'claude');
  writeFileSync(
    executable,
    String.raw`${claudeReviewerShellPrelude()}
record=$(printenv SAFEWORD_REVIEW_FAKE_EXECUTION_PLAN_RECORD || true)
if printf '%s' "$payload" | grep -q 'updated scorer' && printf '%s' "$payload" | grep -q 'original test'; then
  printf '{"schema_version":1,"dispatch_id":"%s","evidence_records":{"schema_version":1,"records":[]},"reviewer_agent":"claude","verdict":"request_changes","summary":"Missing evidence","findings":[{"severity":"error","message":"Add a permanent regression test."}]}\n' "$dispatch_id"
elif [ -n "$record" ]; then
  printf '{"schema_version":1,"dispatch_id":"%s","evidence_records":{"schema_version":1,"records":[]},"reviewer_agent":"claude","verdict":"approve","summary":"approved fixture","findings":[],"planning_destination":"plan-execution","execution_plan_record":%s}\n' "$dispatch_id" "$record"
else
  printf '{"schema_version":1,"dispatch_id":"%s","evidence_records":{"schema_version":1,"records":[]},"reviewer_agent":"claude","verdict":"approve","summary":"approved fixture","findings":[]}\n' "$dispatch_id"
fi
`,
    { mode: 0o755 },
  );
  chmodSync(executable, 0o755);
  primeFakeReviewer(executable);
  return bin;
}

async function admitReview(
  root: string,
  kind: 'scenario-gate' | 'plan-implementation' | 'plan-execution',
  target: string | string[],
  context: readonly string[],
  options: {
    bin: string;
    keyRoot?: string;
    expected?: 'approved' | 'changes_requested';
    executionPlanRecord?: Record<string, unknown>;
  },
): Promise<string> {
  const reviewed = await runCli(
    [
      'review',
      'run',
      kind,
      ...(typeof target === 'string' ? [target] : target),
      ...context.flatMap(path => ['--context', path]),
      '--json',
      '--no-input',
      '--cwd',
      root,
    ],
    {
      cwd: root,
      env: {
        PATH: `${options.bin}:/usr/bin:/bin`,
        NODE_ENV: 'test',
        SAFEWORD_AGENT_RUNTIME: 'codex',
        SAFEWORD_NO_UPDATE_CHECK: '1',
        SAFEWORD_REVIEW_KEY_ROOT: options.keyRoot ?? nodePath.join(root, '.review-keys'),
        ...(options.executionPlanRecord !== undefined && {
          SAFEWORD_REVIEW_FAKE_EXECUTION_PLAN_RECORD: JSON.stringify(options.executionPlanRecord),
        }),
      },
    },
  );
  const expected = options.expected ?? 'approved';
  expect(reviewed.exitCode, reviewed.stdout).toBe(expected === 'approved' ? 0 : 2);
  const result = JSON.parse(reviewed.stdout) as { data?: { review_id?: string; status?: string } };
  expect(result.data?.status, reviewed.stdout).toBe(expected);
  if (result.data?.review_id === undefined) throw new Error(`${kind} review id missing`);
  return result.data.review_id;
}

function executionReviewRecord(plan: string, designApprovalGate: boolean): Record<string, unknown> {
  const parsed = parseDeliveryPlanContract(plan);
  if (!parsed.ok) throw new Error(parsed.message);
  return {
    slicing_decision: 'one_pull_request',
    rationale: 'One coherent contribution.',
    slices: [
      {
        name: 'Contribution',
        purpose: 'Deliver coding authorization.',
        boundary: 'Public authorization command.',
        prerequisites: [],
        proof: 'Integration test.',
        completion_signal: 'Authorization is observable.',
        relies_on_unmerged_successor: false,
      },
    ],
    obligation_owners: [{ obligation: 'Contribution', slices: ['Contribution'] }],
    decision_statuses: [{ decision: 'Use accepted plans', status: 'unchanged' }],
    accepted_scenarios_covered: true,
    accepted_approach_preserved: true,
    normalized_plan_digest: normalizedExecutionPlanDigest(plan),
    delivery_definition: createExecutionPlanDeliveryDefinition(parsed, designApprovalGate),
  };
}

async function refreshReviews(
  root: string,
  from: 'scenario' | 'implementation' | 'execution',
  keyRoot?: string,
  background: readonly string[] = [],
): Promise<void> {
  const ticketFolder = 'ABC123-feature';
  const featureTarget = 'features/feature.feature';
  const implementationTarget = `.project/tickets/${ticketFolder}/impl-plan.md`;
  const executionTarget = `.project/tickets/${ticketFolder}/execution-plan.md`;
  const config = JSON.parse(
    readFileSync(nodePath.join(root, '.safeword', 'config.json'), 'utf8'),
  ) as { designApprovalGate?: unknown };
  const bin = installReviewer();
  // A different agent (Claude) reviews the Codex author's plans, so these real
  // reviews earn cross-agent assurance. Tampering tests below retain their exact refusals.
  const stamps: string[] = [];
  if (from === 'scenario') {
    const reviewId = await admitReview(
      root,
      'scenario-gate',
      featureTarget,
      [`.project/tickets/${ticketFolder}/spec.md`, `.project/tickets/${ticketFolder}/ticket.md`],
      { bin, keyRoot },
    );
    stamps.push(
      `2026-09-18T00:01:01.000Z fixture review:${ticketFolder}:phase@scenario-gate author:codex reviewer:claude independence:cross-agent review-id:${reviewId}`,
    );
  }
  if (from === 'scenario' || from === 'implementation') {
    const reviewId = await admitReview(
      root,
      'plan-implementation',
      implementationTarget,
      [
        featureTarget,
        `.project/tickets/${ticketFolder}/spec.md`,
        `.project/tickets/${ticketFolder}/ticket.md`,
        ...background,
      ],
      { bin, keyRoot },
    );
    stamps.push(
      `2026-09-18T00:01:02.000Z fixture review:${ticketFolder}:phase@plan-implementation author:codex reviewer:claude independence:cross-agent review-id:${reviewId}`,
    );
  }
  const plan = readFileSync(nodePath.join(root, executionTarget), 'utf8');
  const reviewId = await admitReview(
    root,
    'plan-execution',
    executionTarget,
    [
      implementationTarget,
      featureTarget,
      `.project/tickets/${ticketFolder}/spec.md`,
      `.project/tickets/${ticketFolder}/ticket.md`,
      ...background,
    ],
    {
      bin,
      keyRoot,
      executionPlanRecord: executionReviewRecord(plan, config.designApprovalGate === true),
    },
  );
  stamps.push(
    `2026-09-18T00:01:03.000Z fixture review:${ticketFolder}:phase@plan-execution author:codex reviewer:claude independence:cross-agent review-id:${reviewId}`,
  );
  const ledgerPath = nodePath.join(root, '.project', 'skill-invocations.log');
  writeFileSync(ledgerPath, `${readFileSync(ledgerPath, 'utf8')}${stamps.join('\n')}\n`);
}

async function featureFixture(
  includeExecutionPlan = false,
  designApprovalGate = false,
  executionContent = executionPlan(),
  {
    feature = 'Feature: Accepted behavior\n',
    cleanup = fixtureRoots,
  }: {
    feature?: string;
    cleanup?: string[];
  } = {},
): Promise<string> {
  const root = mkdtempSync(nodePath.join(tmpdir(), 'safeword-coding-authorization-'));
  cleanup.push(root);
  const ticketFolder = 'ABC123-feature';
  const ticketDirectory = nodePath.join(root, '.project', 'tickets', ticketFolder);
  const featureTarget = 'features/feature.feature';
  const implementationTarget = `.project/tickets/${ticketFolder}/impl-plan.md`;
  const executionTarget = `.project/tickets/${ticketFolder}/execution-plan.md`;
  mkdirSync(ticketDirectory, { recursive: true });
  mkdirSync(nodePath.join(root, 'features'), { recursive: true });
  mkdirSync(nodePath.join(root, '.claude', 'plans'), { recursive: true });
  mkdirSync(nodePath.join(root, '.safeword'), { recursive: true });
  writeFileSync(
    nodePath.join(ticketDirectory, 'ticket.md'),
    [
      '---',
      'type: feature',
      'phase: implement',
      'scope:',
      '  - Authorize coding from current plans.',
      'out_of_scope:',
      '  - Grant downstream authority.',
      'done_when:',
      '  - Coding authorization is inspectable.',
      '---',
      '',
    ].join('\n'),
  );
  writeFileSync(nodePath.join(ticketDirectory, 'spec.md'), '# Product Plan\n');
  writeFileSync(nodePath.join(ticketDirectory, 'impl-plan.md'), '# Implementation Plan\n');
  writeFileSync(nodePath.join(root, featureTarget), feature);
  if (includeExecutionPlan) writeFileSync(nodePath.join(root, executionTarget), executionContent);
  writeFileSync(
    nodePath.join(root, '.claude', 'plans', 'execution.md'),
    '# Host-local execution notes\n',
  );
  writeFileSync(
    nodePath.join(root, '.safeword', 'config.json'),
    `${JSON.stringify({
      crossAgentReviewRoutes: { codex: [{ reviewer: 'claude', model: 'claude-opus-5' }] },
      ...(designApprovalGate && { designApprovalGate: true }),
    })}\n`,
  );
  writeFileSync(nodePath.join(root, '.project', 'skill-invocations.log'), '');

  const bin = installReviewer();
  const scenarioReviewId = await admitReview(
    root,
    'scenario-gate',
    featureTarget,
    [`.project/tickets/${ticketFolder}/spec.md`, `.project/tickets/${ticketFolder}/ticket.md`],
    { bin },
  );
  const implementationReviewId = await admitReview(
    root,
    'plan-implementation',
    implementationTarget,
    [
      featureTarget,
      `.project/tickets/${ticketFolder}/spec.md`,
      `.project/tickets/${ticketFolder}/ticket.md`,
    ],
    { bin },
  );
  const reviewStamps = [
    `2026-09-18T00:00:02.000Z fixture review:${ticketFolder}:phase@scenario-gate author:codex reviewer:claude independence:cross-agent review-id:${scenarioReviewId}`,
    `2026-09-18T00:00:03.000Z fixture review:${ticketFolder}:phase@plan-implementation author:codex reviewer:claude independence:cross-agent review-id:${implementationReviewId}`,
  ];
  if (includeExecutionPlan) {
    const plan = executionContent;
    const executionReviewId = await admitReview(
      root,
      'plan-execution',
      executionTarget,
      [
        implementationTarget,
        featureTarget,
        `.project/tickets/${ticketFolder}/spec.md`,
        `.project/tickets/${ticketFolder}/ticket.md`,
      ],
      { bin, executionPlanRecord: executionReviewRecord(plan, designApprovalGate) },
    );
    reviewStamps.push(
      `2026-09-18T00:00:04.000Z fixture review:${ticketFolder}:phase@plan-execution author:codex reviewer:claude independence:cross-agent review-id:${executionReviewId}`,
    );
  }
  writeFileSync(
    nodePath.join(root, '.project', 'skill-invocations.log'),
    [...reviewStamps, ''].join('\n'),
  );
  return root;
}

async function codingAuthorization(
  root: string,
  keyRoot = nodePath.join(root, '.review-keys'),
): Promise<{
  exitCode: number;
  data: Record<string, unknown>;
  findings: { code: string }[];
}> {
  const invoked = await runCli(
    ['ticket', 'coding-authorization', 'ABC123', '--json', '--cwd', root],
    {
      cwd: root,
      env: {
        NODE_ENV: 'test',
        SAFEWORD_REVIEW_KEY_ROOT: keyRoot,
      },
    },
  );
  const result = JSON.parse(invoked.stdout) as {
    data: Record<string, unknown>;
    findings: { code: string }[];
  };
  return { exitCode: invoked.exitCode, data: result.data, findings: result.findings };
}

function authorizationIdentity(result: { data: Record<string, unknown> }): string {
  expect(
    result.data.authorization_input_identity,
    'authorization_input_identity must describe the complete evaluated input',
  ).toEqual(expect.any(String));
  return result.data.authorization_input_identity as string;
}

async function repairFixture() {
  const base = mkdtempSync(nodePath.join(tmpdir(), 'safeword-repair-'));
  fixtureRoots.push(base);
  const root = nodePath.join(base, 'project');
  const keyRoot = nodePath.join(base, 'keys');
  const folder = '.project/tickets/ABC123-feature';
  const feature = 'features/feature.feature';
  const test = 'tests/unit/scorer.ts';
  const file = (name: string) => nodePath.join(root, name);
  for (const dir of [folder, '.safeword', 'features', 'tests/unit'])
    mkdirSync(file(dir), { recursive: true });
  writePlanningInventories(root);
  writeFileSync(
    file('.safeword/config.json'),
    JSON.stringify({
      crossAgentReviewRoutes: { codex: [{ reviewer: 'claude', model: 'claude-opus-5' }] },
    }),
  );
  const ticket = file(`${folder}/ticket.md`);
  writeFileSync(
    ticket,
    `---\nid: ABC123\ntype: feature\nphase: scenario-gate\nstatus: in_progress\nproduct_plan_contract: v1\nscope: preserve current approval authority\nout_of_scope: changing approval authority\ndone_when: current context reaches review\nphase_anchors:\n  - scenario-gate: ${feature}\n---\n# Ticket\n`,
  );
  writeFileSync(file(`${folder}/spec.md`), planningFixtureSpec);
  const behavior =
    'Feature: Trust approval\n  Scenario: Required principles\n    Then current principles reach the reviewer\n';
  writeFileSync(file(feature), behavior);
  writeFileSync(
    file(`${folder}/test-definitions.md`),
    'Feature source: `features/feature.feature`\n',
  );
  writeFileSync(file('scorer.ts'), 'original scorer\n');
  writeFileSync(file(test), 'original test\n');
  const session = resolveRunIdentity({ session_id: 'repair' }, { runtime: 'codex' });
  updateSessionState(root, session, state => {
    state.activeTicket = 'ABC123';
  });
  const bin = installReviewer();
  const review = async (expected: 'approved' | 'changes_requested' = 'approved') => {
    const id = await admitReview(
      root,
      'scenario-gate',
      [feature, `${folder}/test-definitions.md`],
      [`${folder}/spec.md`, `${folder}/ticket.md`, 'scorer.ts', test],
      { bin, keyRoot, expected },
    );
    if (expected === 'changes_requested') return;
    appendFileSync(
      file('.project/skill-invocations.log'),
      `now fixture review:ABC123-feature:phase@scenario-gate author:codex reviewer:claude independence:cross-agent review-id:${id}\n`,
    );
  };
  await review();
  vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', keyRoot);
  try {
    const { question } = scenarioHandoff(root, session, 'prepare');
    expect(scenarioHandoff(root, session, 'stop', question).status).toBe('presented');
    expect(scenarioHandoff(root, session, 'reply', 'yes').status).toBe('accepted');
  } finally {
    vi.unstubAllEnvs();
  }
  writeFileSync(
    ticket,
    readFileSync(ticket, 'utf8').replace('phase: scenario-gate', 'phase: implement'),
  );
  writeFileSync(file(`${folder}/impl-plan.md`), planningFixturePlan);
  writeFileSync(file(`${folder}/execution-plan.md`), executionPlan());
  await refreshReviews(root, 'implementation', keyRoot, ['scorer.ts']);
  const patch = (path: string, change = '+new line') =>
    spawnSync(
      'bun',
      [nodePath.resolve(import.meta.dirname, '../../templates/hooks/codex/pre-tool-quality.ts')],
      {
        cwd: root,
        encoding: 'utf8',
        env: {
          ...process.env,
          CLAUDE_PROJECT_DIR: root,
          SAFEWORD_PLUGIN_CLI: testCliPath,
          SAFEWORD_REVIEW_KEY_ROOT: keyRoot,
        },
        input: JSON.stringify({
          session_id: 'repair',
          cwd: root,
          tool_name: 'apply_patch',
          tool_input: {
            command: `*** Begin Patch\n*** Update File: ${path}\n@@\n${change}\n*** End Patch`,
          },
        }),
      },
    );
  return { root, keyRoot, file, folder, feature, behavior, test, patch, review };
}

describe('coding authorization', () => {
  const suiteRoots: string[] = [];
  let restoreReviewedFeature: () => string;

  beforeAll(async () => {
    assertTestCliFresh();
    const root = await featureFixture(true, false, executionPlan(), { cleanup: suiteRoots });
    restoreReviewedFeature = snapshotReviewedProject(root, suiteRoots);
  });

  afterAll(() => {
    for (const root of suiteRoots) removeTemporaryDirectory(root);
  });

  afterEach(() => {
    cleanupTrustedReviewerDirectories();
    for (const root of fixtureRoots.splice(0)) removeTemporaryDirectory(root);
  });

  it(
    'repairs reviewed test evidence through Codex until a fresh scenario review',
    async () => {
      const { root, keyRoot, file, folder, feature, behavior, test, patch, review } =
        await repairFixture();
      const initial = await codingAuthorization(root, keyRoot);
      expect(initial.data.coding_authorization).toBe('authorized');
      expectHookAllow(patch('scorer.ts'));
      writeFileSync(file('scorer.ts'), 'updated scorer\n');
      // Every review was given this file, and building the feature changes it.
      expectHookAllow(patch('scorer.ts'));
      await review('changes_requested');
      expectHookDeny(patch('scorer.ts'), 'Accepted scenarios are required');
      writeFileSync(file('tests/unit/other.ts'), 'unrelated test\n');
      expectHookDeny(patch('tests/unit/other.ts'), 'Accepted scenarios are required');
      expectHookAllow(patch(test));
      writeFileSync(file(test), 'repaired test\n');
      expectHookDeny(patch('scorer.ts'), 'Accepted scenarios are required');
      const execution = file(`${folder}/execution-plan.md`);
      writeFileSync(execution, executionPlan().replace('Deliver testing.', 'Change testing.'));
      expectHookDeny(patch(test), 'Accepted scenarios are required');
      writeFileSync(execution, executionPlan());
      expectHookAllow(patch(test));
      const plan = file(`${folder}/impl-plan.md`);
      appendFileSync(plan, '\nA different approach.\n');
      expectHookDeny(patch(test), 'Accepted scenarios are required');
      writeFileSync(plan, planningFixturePlan);
      appendFileSync(file(feature), '  Scenario: Another rule\n    Then another result is shown\n');
      expectHookDeny(patch(test), 'Accepted scenarios are required');
      writeFileSync(file(feature), behavior);
      await review();
      const renewed = await codingAuthorization(root, keyRoot);
      expect(renewed.data.coding_authorization).toBe('authorized');
      expectHookAllow(patch('scorer.ts'));
    },
    TIMEOUT_ACCEPTANCE_LANE,
  );

  it(
    'goes back to the scenarios when a late review finds a gap',
    async () => {
      const { file, folder, feature, patch } = await repairFixture();
      writeFileSync(file('scorer.ts'), 'updated scorer\n');
      appendFileSync(file(feature), '  Scenario: Another rule\n    Then another result is shown\n');
      expectHookDeny(patch(feature), 'Accepted scenarios are required');
      const ticket = `${folder}/ticket.md`;
      writeFileSync(file(`${folder}/dimensions.md`), 'skip: one rule in this fixture\n');
      expectHookAllow(patch(ticket, '-phase: implement\n+phase: define-behavior'));
      writeFileSync(
        file(ticket),
        readFileSync(file(ticket), 'utf8').replace('phase: implement', 'phase: define-behavior'),
      );
      expectHookAllow(patch(feature));
      expectHookDeny(patch('scorer.ts'), 'Accepted scenarios are required');
    },
    TIMEOUT_ACCEPTANCE_LANE,
  );

  it('delegates prerequisite composition to the shared evaluator exactly once', () => {
    const source = readFileSync(
      new URL('../../src/commands/coding-authorization.ts', import.meta.url),
      'utf8',
    );

    expect(source.match(/\bevaluateExecutionPrerequisite\(/gu)).toHaveLength(1);
  });

  it('does not authorize an input that is not an applicable feature ticket', async () => {
    const root = mkdtempSync(nodePath.join(tmpdir(), 'safeword-coding-authorization-missing-'));
    fixtureRoots.push(root);
    mkdirSync(nodePath.join(root, '.project', 'tickets'), { recursive: true });

    const invoked = await runCli(
      ['ticket', 'coding-authorization', 'DOESNOTEXIST', '--json', '--cwd', root],
      { cwd: root, env: { NODE_ENV: 'test' } },
    );

    expect(invoked.exitCode).toBe(2);
    expect(JSON.parse(invoked.stdout)).toMatchObject({
      state: 'action_required',
      data: {
        command: 'ticket coding-authorization',
        coding_authorization: 'denied',
        grants_authority: false,
      },
    });
  });

  it('rejects host-local notes when the project-local Execution Plan is missing', async () => {
    const root = await featureFixture();

    const invoked = await runCli(
      ['ticket', 'coding-authorization', 'ABC123', '--json', '--cwd', root],
      {
        cwd: root,
        env: {
          NODE_ENV: 'test',
          SAFEWORD_REVIEW_KEY_ROOT: nodePath.join(root, '.review-keys'),
        },
      },
    );

    expect(
      invoked.exitCode,
      'coding authorization should return the typed missing project-local Execution Plan denial',
    ).toBe(2);
    expect(() => JSON.parse(invoked.stdout)).not.toThrow();
    const result = JSON.parse(invoked.stdout) as {
      state: string;
      findings: { code: string }[];
      next_actions: { command: string }[];
      data: { command: string; coding_authorization: string; grants_authority: boolean };
    };
    expect(result).toMatchObject({
      state: 'action_required',
      data: {
        command: 'ticket coding-authorization',
        coding_authorization: 'denied',
        grants_authority: false,
      },
    });
    expect(result.findings.map(finding => finding.code)).toEqual([
      'missing_admitted_delivery_checklist',
    ]);
    expect(result.next_actions.map(action => action.command)).toEqual([
      'safeword review run plan-execution --context .project/tickets/ABC123-feature/impl-plan.md --context features/feature.feature -- .project/tickets/ABC123-feature/execution-plan.md',
    ]);
    expect(readFileSync(nodePath.join(root, '.claude', 'plans', 'execution.md'), 'utf8')).toBe(
      '# Host-local execution notes\n',
    );
  });

  it('keeps the supporting test in the retry when its scenario review goes stale', async () => {
    const root = await featureFixture(true);
    const test = nodePath.join(root, 'answer.test.mjs');
    writeFileSync(test, 'export const answer = 42;\n');
    const ticket = '.project/tickets/ABC123-feature';
    const review = await admitReview(
      root,
      'scenario-gate',
      'features/feature.feature',
      [`${ticket}/spec.md`, `${ticket}/ticket.md`, 'answer.test.mjs'],
      { bin: installReviewer() },
    );
    const log = nodePath.join(root, '.project/skill-invocations.log');
    const stamp = readFileSync(log, 'utf8').replace(
      /(phase@scenario-gate .*review-id:)\S+/u,
      (_, prefix: string) => prefix + review,
    );
    writeFileSync(log, stamp);
    await expect(codingAuthorization(root)).resolves.toMatchObject({ exitCode: 0 });
    writeFileSync(test, '\nexport const answer = 42;\n');
    const result = await runCli(['ticket', 'coding-authorization', 'ABC123', '--json'], {
      cwd: root,
      env: { NODE_ENV: 'test', SAFEWORD_REVIEW_KEY_ROOT: nodePath.join(root, '.review-keys') },
    });
    expect(result.exitCode).toBe(2);
    expect(JSON.parse(result.stdout).next_actions[0].command).toContain(
      '--context answer.test.mjs',
    );
  });

  it('authorizes coding from current project-local reviewed plans', async () => {
    const root = restoreReviewedFeature();

    const invoked = await runCli(
      ['ticket', 'coding-authorization', 'ABC123', '--json', '--cwd', root],
      {
        cwd: root,
        env: {
          NODE_ENV: 'test',
          SAFEWORD_REVIEW_KEY_ROOT: nodePath.join(root, '.review-keys'),
        },
      },
    );

    expect(
      invoked.exitCode,
      'coding authorization should authorize current project-local reviewed plans',
    ).toBe(0);
    const result = JSON.parse(invoked.stdout) as Record<string, unknown>;
    expect(result).toMatchObject({
      state: 'healthy',
      findings: [],
      next_actions: [],
      data: {
        command: 'ticket coding-authorization',
        coding_authorization: 'authorized',
        grants_authority: false,
      },
    });
  });

  it('keeps the three planning approvals only for a verified @wip removal', async () => {
    const active = '@demo\nFeature: Display\n  Scenario: Label\n    Then the answer is 42\n';
    const root = await featureFixture(true, false, executionPlan(), { feature: `@wip ${active}` });
    initGitRepo(root);
    const file = nodePath.join(root, 'features/feature.feature');
    const ledger = nodePath.join(root, '.project/skill-invocations.log');
    const approvals = readFileSync(ledger, 'utf8');
    const commit = () => {
      execFileSync('git', ['add', 'features/feature.feature'], { cwd: root });
      execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-qm', 'feature'], {
        cwd: root,
      });
    };
    commit();
    await expect(codingAuthorization(root)).resolves.toMatchObject({ exitCode: 0 });
    writeFileSync(file, active);
    await expect(codingAuthorization(root)).resolves.toMatchObject({ exitCode: 0, findings: [] });
    commit();
    await expect(codingAuthorization(root)).resolves.toMatchObject({ exitCode: 0 });
    expect(readFileSync(ledger, 'utf8')).toBe(approvals);
    for (const changed of [
      active.replace('42', '43'),
      active.replace('@demo', '@live'),
      `@manual ${active}`,
    ]) {
      writeFileSync(file, changed);
      await expect(codingAuthorization(root)).resolves.toMatchObject({ exitCode: 2 });
    }
    writeFileSync(file, active);
    writeFileSync(
      nodePath.join(root, '.project/tickets/ABC123-feature/spec.md'),
      '# Different scope\n',
    );
    await expect(codingAuthorization(root)).resolves.toMatchObject({ exitCode: 2 });
  });

  it('does not extend a review to adding @wip', async () => {
    const root = await featureFixture(true);
    writeFileSync(
      nodePath.join(root, 'features/feature.feature'),
      '@wip\nFeature: Accepted behavior\n',
    );
    await expect(codingAuthorization(root)).resolves.toMatchObject({ exitCode: 2 });
  });

  it('treats the retired require policy like prefer for admitted reviews', async () => {
    const root = restoreReviewedFeature();
    const configPath = nodePath.join(root, '.safeword/config.json');
    const config = JSON.parse(readFileSync(configPath, 'utf8'));
    writeFileSync(configPath, JSON.stringify({ ...config, crossAgentReview: 'require' }));
    const result = await codingAuthorization(root);
    expect(result.exitCode).toBe(0);
    expect(result.data.coding_authorization).toBe('authorized');
  });

  it('limits an approved result to coding authorization without downstream authority', async () => {
    const root = restoreReviewedFeature();

    const result = await codingAuthorization(root);

    expect(result.exitCode).toBe(0);
    expect(result.data).toMatchObject({
      coding_authorization: 'authorized',
      achieved_independence: 'cross-agent',
      grants_authority: false,
    });
    expect(
      Object.keys(result.data).toSorted((left, right) => left.localeCompare(right)),
      'coding authorization data must remain a closed authority contract',
    ).toEqual([
      'achieved_independence',
      'authorization_input_identity',
      'coding_authorization',
      'command',
      'grants_authority',
    ]);
    for (const downstreamClaim of [
      'implementation_complete',
      'verification_passed',
      'release_approved',
      'merge_authorized',
    ]) {
      expect(
        result.data,
        `${downstreamClaim} must not be implied by coding authorization`,
      ).not.toHaveProperty(downstreamClaim);
    }
  });

  it(
    'identifies every stable authorization input but ignores checklist progress',
    async () => {
      const baselinePlan = `${executionPlan().replace(
        '\n\n## Delivery checklist',
        () =>
          `\n| alternate-proof | command | integration | public authorization | real_boundary | current_required | ${JSON.stringify({ type: 'command', cwd: '.', argv: [process.execPath, '--version'] })} |\n\n## Delivery checklist`,
      )}\n## Dependency order\n1. Create denial fixture.\n2. Create expiry fixture.\n3. Exercise the endpoint.\n`;
      const mutations: {
        name: string;
        authorization: 'authorized' | 'denied';
        refreshFrom?: 'scenario' | 'implementation' | 'execution';
        apply(root: string): void;
      }[] = [
        {
          name: 'configuration',
          authorization: 'authorized',
          apply(root) {
            writeFileSync(
              nodePath.join(root, '.safeword', 'config.json'),
              '{"crossAgentReviewRoutes":{"codex":[{"reviewer":"claude","model":"sonnet"}]}}\n',
            );
          },
        },
        {
          name: 'ticket scope',
          authorization: 'denied',
          refreshFrom: 'scenario',
          apply(root) {
            const path = nodePath.join(root, '.project', 'tickets', 'ABC123-feature', 'ticket.md');
            writeFileSync(
              path,
              readFileSync(path, 'utf8').replace(
                'Authorize coding from current plans.',
                'Authorize coding from current reviewed plans.',
              ),
            );
          },
        },
        {
          name: 'product plan',
          authorization: 'denied',
          refreshFrom: 'scenario',
          apply(root) {
            writeFileSync(
              nodePath.join(root, '.project', 'tickets', 'ABC123-feature', 'spec.md'),
              '# Product Plan\n\nChanged accepted behavior.\n',
            );
          },
        },
        {
          name: 'accepted scenarios',
          authorization: 'denied',
          refreshFrom: 'scenario',
          apply(root) {
            writeFileSync(
              nodePath.join(root, 'features', 'feature.feature'),
              'Feature: Changed accepted behavior\n',
            );
          },
        },
        {
          name: 'implementation plan',
          authorization: 'denied',
          refreshFrom: 'implementation',
          apply(root) {
            writeFileSync(
              nodePath.join(root, '.project', 'tickets', 'ABC123-feature', 'impl-plan.md'),
              '# Implementation Plan\n\nChanged accepted approach.\n',
            );
          },
        },
        {
          name: 'execution plan definition',
          authorization: 'denied',
          refreshFrom: 'execution',
          apply(root) {
            const path = nodePath.join(
              root,
              '.project',
              'tickets',
              'ABC123-feature',
              'execution-plan.md',
            );
            writeFileSync(
              path,
              readFileSync(path, 'utf8').replace('Deliver testing.', 'Prove testing.'),
            );
          },
        },
        {
          name: 'required proof',
          authorization: 'denied',
          refreshFrom: 'execution',
          apply(root) {
            const path = nodePath.join(root, '.project/tickets/ABC123-feature/execution-plan.md');
            writeFileSync(
              path,
              readFileSync(path, 'utf8').replace(
                '| item-4 | testing | Deliver testing. | contributor | proof |',
                '| item-4 | testing | Deliver testing. | contributor | alternate-proof |',
              ),
            );
          },
        },
        {
          name: 'execution sequencing',
          authorization: 'denied',
          refreshFrom: 'execution',
          apply(root) {
            const path = nodePath.join(root, '.project/tickets/ABC123-feature/execution-plan.md');
            writeFileSync(
              path,
              readFileSync(path, 'utf8').replace(
                '1. Create denial fixture.\n2. Create expiry fixture.',
                '1. Create expiry fixture.\n2. Create denial fixture.',
              ),
            );
          },
        },
        {
          name: 'validated review provenance',
          authorization: 'authorized',
          apply(root) {
            mutateExecutionReview(root, data => ({
              ...data,
              author_agent: 'codex',
              actual_reviewer: 'codex',
              independence: 'degraded',
              reviewer_output: {
                ...(data.reviewer_output as Record<string, unknown>),
                reviewer_agent: 'codex',
              },
            }));
            rewriteExecutionReviewStamp(root, line =>
              line.replace(
                'author:codex reviewer:claude independence:cross-agent',
                'author:codex reviewer:codex independence:degraded',
              ),
            );
          },
        },
      ];

      const restoreBaseline = snapshotReviewedProject(
        await featureFixture(true, false, baselinePlan),
        fixtureRoots,
      );
      for (const mutation of mutations) {
        const root = restoreBaseline();
        const ledger = readFileSync(nodePath.join(root, '.project/skill-invocations.log'), 'utf8');
        const implementationId = /phase@plan-implementation[^\n]*review-id:(\S+)/u.exec(
          ledger,
        )?.[1];
        const executionId = /phase@plan-execution[^\n]*review-id:(\S+)/u.exec(ledger)?.[1];
        expect(implementationId).toEqual(expect.any(String));
        expect(executionId).toEqual(expect.any(String));
        const before = await codingAuthorization(root);
        expect(before.data.coding_authorization).toBe('authorized');
        const beforeIdentity = authorizationIdentity(before);
        mutation.apply(root);
        const after = await codingAuthorization(root);
        expect(after.data.coding_authorization, mutation.name).toBe(mutation.authorization);
        if (mutation.refreshFrom === undefined) {
          expect(authorizationIdentity(after), mutation.name).not.toBe(beforeIdentity);
        } else {
          const options = {
            cwd: root,
            env: {
              NODE_ENV: 'test',
              SAFEWORD_REVIEW_KEY_ROOT: nodePath.join(root, '.review-keys'),
            },
          };
          const implementation = await runCli(
            ['review', 'status', implementationId ?? '', '--json', '--cwd', root],
            options,
          );
          const execution = await runCli(
            ['review', 'status', executionId ?? '', '--json', '--cwd', root],
            options,
          );
          expect(execution.exitCode, mutation.name).toBe(2);
          expect(execution.stdout, mutation.name).toContain('reviewed source changed');
          if (mutation.refreshFrom === 'execution') {
            expect(implementation.exitCode, mutation.name).toBe(0);
          } else {
            expect(implementation.exitCode, mutation.name).toBe(2);
            expect(implementation.stdout, mutation.name).toContain('reviewed source changed');
            await refreshReviews(root, 'execution');
            const incomplete = await codingAuthorization(root);
            expect(incomplete.data.coding_authorization, mutation.name).toBe('denied');
          }
          await refreshReviews(root, mutation.refreshFrom);
          const repaired = await codingAuthorization(root);
          expect(repaired.data.coding_authorization, mutation.name).toBe('authorized');
          expect(authorizationIdentity(repaired), mutation.name).not.toBe(beforeIdentity);
        }
      }

      const rereviewRoot = await featureFixture(true);
      const beforeRereview = await codingAuthorization(rereviewRoot);
      await refreshReviews(rereviewRoot, 'scenario');
      const afterRereview = await codingAuthorization(rereviewRoot);
      expect(afterRereview.data.coding_authorization).toBe('authorized');
      expect(authorizationIdentity(afterRereview)).toBe(authorizationIdentity(beforeRereview));

      const approvalRoot = await featureFixture(true, true);
      const beforeApproval = await codingAuthorization(approvalRoot);
      expect(beforeApproval.data.coding_authorization).toBe('denied');
      const approvalIdentity = authorizationIdentity(beforeApproval);
      const implementationPath = nodePath.join(
        approvalRoot,
        '.project',
        'tickets',
        'ABC123-feature',
        'impl-plan.md',
      );
      const approval = appendDesignDecision(
        nodePath.join(approvalRoot, '.project', 'skill-invocations.log'),
        {
          authorityRef: 'test-human',
          decision: 'approved',
          planDigest: createHash('sha256').update(readFileSync(implementationPath)).digest('hex'),
          ticket: 'ABC123',
        },
      );
      expect(approval.status).not.toBe('pending');
      const afterApproval = await codingAuthorization(approvalRoot);
      expect(afterApproval.data.coding_authorization).toBe('authorized');
      expect(authorizationIdentity(afterApproval)).not.toBe(approvalIdentity);

      const progressRoot = await featureFixture(true);
      const beforeProgress = await codingAuthorization(progressRoot);
      expect(beforeProgress.data.coding_authorization).toBe('authorized');
      const executionPath = nodePath.join(
        progressRoot,
        '.project',
        'tickets',
        'ABC123-feature',
        'execution-plan.md',
      );
      writeFileSync(
        executionPath,
        readFileSync(executionPath, 'utf8').replace(
          '| item-1 | outcome and scope | Deliver outcome and scope. | contributor | proof | open | missing |  |  |',
          '| item-1 | outcome and scope | Deliver outcome and scope. | contributor | proof | complete | current_revision_real_boundary | HEAD | receipt:proof |',
        ),
      );
      const afterProgress = await codingAuthorization(progressRoot);
      expect(afterProgress.data.coding_authorization).toBe('authorized');
      expect(authorizationIdentity(afterProgress)).toBe(authorizationIdentity(beforeProgress));
    },
    TIMEOUT_ACCEPTANCE_LANE,
  );

  it('keeps coding blocked until a changed source approach and its execution plan are re-reviewed', async () => {
    const root = restoreReviewedFeature();
    const originalReviewLedger = readFileSync(
      nodePath.join(root, '.project', 'skill-invocations.log'),
      'utf8',
    );
    const originalExecutionReviewId = /phase@plan-execution[^\n]*review-id:(\S+)/u.exec(
      originalReviewLedger,
    )?.[1];
    expect(originalExecutionReviewId).toEqual(expect.any(String));
    const implementationPath = nodePath.join(
      root,
      '.project',
      'tickets',
      'ABC123-feature',
      'impl-plan.md',
    );
    writeFileSync(implementationPath, '# Implementation Plan\n\nChanged accepted approach.\n');

    const staleImplementation = await codingAuthorization(root);
    expect(staleImplementation.exitCode).toBe(2);
    expect(staleImplementation.data.coding_authorization).toBe('denied');

    const reviewer = installReviewer();
    const implementationReviewId = await admitReview(
      root,
      'plan-implementation',
      '.project/tickets/ABC123-feature/impl-plan.md',
      ['features/feature.feature', '.project/tickets/ABC123-feature/spec.md'],
      { bin: reviewer },
    );
    const reviewLedger = nodePath.join(root, '.project', 'skill-invocations.log');
    writeFileSync(
      reviewLedger,
      `${readFileSync(reviewLedger, 'utf8')}2026-09-18T00:01:02.000Z fixture review:ABC123-feature:phase@plan-implementation author:codex reviewer:claude independence:cross-agent review-id:${implementationReviewId}\n`,
    );

    const staleReceipt = await runCli(['review', 'status', originalExecutionReviewId ?? ''], {
      cwd: root,
      env: {
        NODE_ENV: 'test',
        SAFEWORD_REVIEW_KEY_ROOT: nodePath.join(root, '.review-keys'),
      },
    });
    expect(staleReceipt.exitCode).toBe(2);
    expect(staleReceipt.stdout).toContain('reviewed source changed');
    expect(
      readFileSync(reviewLedger, 'utf8')
        .matchAll(/phase@plan-execution[^\n]*review-id:(\S+)/gu)
        .map(match => match[1])
        .toArray(),
    ).toEqual([originalExecutionReviewId]);

    const staleExecution = await codingAuthorization(root);
    expect(
      staleExecution.exitCode,
      'coding must remain blocked until the dependent Execution Plan is re-reviewed',
    ).toBe(2);
    expect(staleExecution.data.coding_authorization).toBe('denied');

    await refreshReviews(root, 'execution');
    const repaired = await codingAuthorization(root);
    expect(repaired.exitCode).toBe(0);
    expect(repaired.data.coding_authorization).toBe('authorized');

    const unchangedRoot = await featureFixture(true);
    const unchangedReviewer = installReviewer();
    const unchangedImplementationReviewId = await admitReview(
      unchangedRoot,
      'plan-implementation',
      '.project/tickets/ABC123-feature/impl-plan.md',
      ['features/feature.feature', '.project/tickets/ABC123-feature/spec.md'],
      { bin: unchangedReviewer },
    );
    const unchangedLedger = nodePath.join(unchangedRoot, '.project', 'skill-invocations.log');
    writeFileSync(
      unchangedLedger,
      `${readFileSync(unchangedLedger, 'utf8')}2026-09-18T00:01:02.000Z fixture review:ABC123-feature:phase@plan-implementation author:codex reviewer:claude independence:cross-agent review-id:${unchangedImplementationReviewId}\n`,
    );
    const contentIdenticalRereview = await codingAuthorization(unchangedRoot);
    expect(contentIdenticalRereview.exitCode).toBe(0);
    expect(contentIdenticalRereview.data.coding_authorization).toBe('authorized');
  });

  it('rejects stale project-local plans despite approving host-local notes', async () => {
    const root = restoreReviewedFeature();
    const executionPlanPath = nodePath.join(
      root,
      '.project',
      'tickets',
      'ABC123-feature',
      'execution-plan.md',
    );
    writeFileSync(
      executionPlanPath,
      `${readFileSync(executionPlanPath, 'utf8')}\nChanged after review.\n`,
    );
    writeFileSync(
      nodePath.join(root, '.claude', 'plans', 'execution.md'),
      '# Host-local execution notes\n\nApproved for implementation.\n',
    );

    const invoked = await runCli(
      ['ticket', 'coding-authorization', 'ABC123', '--json', '--cwd', root],
      {
        cwd: root,
        env: {
          NODE_ENV: 'test',
          SAFEWORD_REVIEW_KEY_ROOT: nodePath.join(root, '.review-keys'),
        },
      },
    );

    expect(
      invoked.exitCode,
      'coding authorization should reject a stale project-local plan despite approving host notes',
    ).toBe(2);
    const result = JSON.parse(invoked.stdout) as {
      state: string;
      findings: { code: string }[];
      next_actions: { command: string }[];
      data: { coding_authorization: string; grants_authority: boolean };
    };
    expect(result).toMatchObject({
      state: 'action_required',
      data: { coding_authorization: 'denied', grants_authority: false },
    });
    expect(result.findings.map(finding => finding.code)).toEqual([
      'missing_admitted_delivery_checklist',
    ]);
    expect(result.next_actions.map(action => action.command)).toEqual([
      'safeword review run plan-execution --context .project/tickets/ABC123-feature/impl-plan.md --context features/feature.feature -- .project/tickets/ABC123-feature/execution-plan.md',
    ]);
  });

  it('rejects a semantic receipt with no verdict', async () => {
    const root = restoreReviewedFeature();
    mutateExecutionReview(root, data => {
      const reviewerOutput = { ...(data.reviewer_output as Record<string, unknown>) };
      delete reviewerOutput.verdict;
      return { ...data, reviewer_output: reviewerOutput };
    });

    const invoked = await runCli(
      ['ticket', 'coding-authorization', 'ABC123', '--json', '--cwd', root],
      {
        cwd: root,
        env: {
          NODE_ENV: 'test',
          SAFEWORD_REVIEW_KEY_ROOT: nodePath.join(root, '.review-keys'),
        },
      },
    );

    expect(invoked.exitCode, invoked.stdout).toBe(2);
    const result = JSON.parse(invoked.stdout) as {
      findings: { code: string }[];
      data: { coding_authorization: string };
    };
    expect(result.data.coding_authorization).toBe('denied');
    expect(result.findings.map(finding => finding.code)).toEqual([
      'missing_execution_plan_verdict',
    ]);
  });

  it('keeps structural proof incomplete through the installed CLI', async () => {
    const root = restoreReviewedFeature();
    const planPath = nodePath.join(root, '.project/tickets/ABC123-feature/execution-plan.md');
    const supporting = `| supporting-proof | command | unit | structural checklist shape | partial_or_structural | current_required | ${JSON.stringify({ type: 'command', cwd: '.', argv: [process.execPath, '--version'] })} |`;
    writeFileSync(
      planPath,
      readFileSync(planPath, 'utf8').replace(
        '\n\n## Delivery checklist',
        () => `\n${supporting}\n\n## Delivery checklist`,
      ),
    );
    await refreshReviews(root, 'execution');
    initGitRepo(root);
    writeFileSync(nodePath.join(root, '.gitignore'), '.review-keys/\n.safeword/state/\n');
    execFileSync('git', ['add', '.'], { cwd: root });
    execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'fixture'], {
      cwd: root,
    });
    const options = {
      cwd: root,
      env: { NODE_ENV: 'test', SAFEWORD_REVIEW_KEY_ROOT: nodePath.join(root, '.review-keys') },
    };
    const recorded = await runCli(
      [
        'ticket',
        'record-delivery-proof',
        'ABC123',
        'item-4',
        'supporting-proof',
        '--json',
        '--cwd',
        root,
      ],
      options,
    );
    expect(recorded.exitCode, recorded.stdout).toBe(0);
    expect(JSON.parse(recorded.stdout)).toMatchObject({
      data: { evidence_class: 'partial_or_structural' },
    });
    const observed = await runCli(
      ['ticket', 'delivery-checklist', 'ABC123', '--json', '--cwd', root],
      options,
    );
    expect(observed.exitCode, observed.stdout).toBe(2);
    expect(JSON.parse(observed.stdout).findings).toEqual([
      expect.objectContaining({ message: expect.stringContaining('public authorization') }),
    ]);
    const result = JSON.parse(observed.stdout) as {
      data: {
        readiness_state: string;
        contributor_evidence: {
          item_id: string;
          status: string;
          evidence_class: string;
          limitations: string[];
        }[];
      };
    };
    expect(result.data.readiness_state).toBe('contributor_work_incomplete');
    expect(result.data.contributor_evidence.find(item => item.item_id === 'item-4')).toMatchObject({
      status: 'open',
      evidence_class: 'partial_or_structural',
      limitations: ['partial_or_structural'],
    });
  });

  it.each(['superseded approval', 'unearned assurance'] as const)(
    'denies delivery proof and checklist under %s',
    async reason => {
      const root = restoreReviewedFeature();
      if (reason === 'superseded approval') {
        await refreshReviews(root, 'execution');
        mutateExecutionReview(
          root,
          data => ({
            ...data,
            status: 'changes_requested',
            reviewer_output: {
              ...(data.reviewer_output as Record<string, unknown>),
              verdict: 'request_changes',
              // eslint-disable-next-line unicorn/no-null -- The rejection protocol requires null.
              execution_plan_record: null,
              findings: [{ severity: 'error', message: 'Execution plan is not startable.' }],
            },
          }),
          true,
        );
      } else {
        rewriteExecutionReviewStamp(root, line =>
          line.replace('independence:cross-agent', 'independence:degraded'),
        );
      }
      const authorization = await codingAuthorization(root);
      expect(authorization.exitCode).toBe(2);
      for (const args of [
        ['ticket', 'delivery-checklist', 'ABC123'],
        ['ticket', 'record-delivery-proof', 'ABC123', 'item-1', 'proof'],
      ]) {
        const invoked = await runCli([...args, '--json', '--cwd', root], {
          cwd: root,
          env: {
            NODE_ENV: 'test',
            SAFEWORD_REVIEW_KEY_ROOT: nodePath.join(root, '.review-keys'),
          },
        });
        expect(invoked.exitCode, invoked.stdout).toBe(2);
        const result = JSON.parse(invoked.stdout) as { findings: { code: string }[] };
        expect(result.findings.map(finding => finding.code)).toContain('review_required');
      }
    },
  );

  it('reports a semantic receipt that rejected the Execution Plan', async () => {
    const root = restoreReviewedFeature();
    mutateExecutionReview(root, data => ({
      ...data,
      reviewer_output: {
        ...(data.reviewer_output as Record<string, unknown>),
        verdict: 'request_changes',
        findings: [{ severity: 'error', message: 'Execution plan is not startable.' }],
      },
    }));

    const invoked = await runCli(
      ['ticket', 'coding-authorization', 'ABC123', '--json', '--cwd', root],
      {
        cwd: root,
        env: {
          NODE_ENV: 'test',
          SAFEWORD_REVIEW_KEY_ROOT: nodePath.join(root, '.review-keys'),
        },
      },
    );

    expect(invoked.exitCode, invoked.stdout).toBe(2);
    const result = JSON.parse(invoked.stdout) as {
      findings: { code: string; message: string }[];
      data: { coding_authorization: string };
    };
    expect(result.data.coding_authorization).toBe('denied');
    expect(result.findings).toEqual([
      {
        code: 'rejected_execution_plan_review',
        message: 'Execution plan is not startable.',
        severity: 'warning',
      },
    ]);
  });

  it('authorizes a permitted fallback without calling it independent', async () => {
    const root = restoreReviewedFeature();
    mutateExecutionReview(root, data => ({
      ...data,
      author_agent: 'codex',
      actual_reviewer: 'codex',
      independence: 'degraded',
      reviewer_output: {
        ...(data.reviewer_output as Record<string, unknown>),
        reviewer_agent: 'codex',
      },
    }));
    rewriteExecutionReviewStamp(root, line =>
      line.replace(
        'author:codex reviewer:claude independence:cross-agent',
        'author:codex reviewer:codex independence:degraded',
      ),
    );

    const invoked = await runCli(
      ['ticket', 'coding-authorization', 'ABC123', '--json', '--cwd', root],
      {
        cwd: root,
        env: {
          NODE_ENV: 'test',
          SAFEWORD_REVIEW_KEY_ROOT: nodePath.join(root, '.review-keys'),
        },
      },
    );

    expect(invoked.exitCode, invoked.stdout).toBe(0);
    const result = JSON.parse(invoked.stdout) as {
      data: { coding_authorization: string; achieved_independence?: string };
    };
    expect(result.data).toMatchObject({
      coding_authorization: 'authorized',
      achieved_independence: 'degraded',
    });
  });

  it('rejects a receipt with no validated achieved independence', async () => {
    const root = restoreReviewedFeature();
    mutateExecutionReview(root, data => {
      const changed = { ...data };
      delete changed.independence;
      return changed;
    });

    const invoked = await runCli(
      ['ticket', 'coding-authorization', 'ABC123', '--json', '--cwd', root],
      {
        cwd: root,
        env: {
          NODE_ENV: 'test',
          SAFEWORD_REVIEW_KEY_ROOT: nodePath.join(root, '.review-keys'),
        },
      },
    );

    const result = JSON.parse(invoked.stdout) as {
      findings: { code: string }[];
      data: { coding_authorization: string };
    };
    expect({
      exitCode: invoked.exitCode,
      codingAuthorization: result.data.coding_authorization,
      findingCodes: result.findings.map(finding => finding.code),
    }).toEqual({
      exitCode: 2,
      codingAuthorization: 'denied',
      findingCodes: ['unearned_execution_plan_assurance'],
    });
  });

  it('ignores an author-written independence claim without validated assurance', async () => {
    const root = restoreReviewedFeature();
    mutateExecutionReview(root, data => {
      const reviewerOutput = {
        ...(data.reviewer_output as Record<string, unknown>),
        independence: 'cross-agent',
      };
      const changed: Record<string, unknown> = { ...data, reviewer_output: reviewerOutput };
      delete changed.independence;
      return changed;
    });

    const invoked = await runCli(
      ['ticket', 'coding-authorization', 'ABC123', '--json', '--cwd', root],
      {
        cwd: root,
        env: {
          NODE_ENV: 'test',
          SAFEWORD_REVIEW_KEY_ROOT: nodePath.join(root, '.review-keys'),
        },
      },
    );

    const result = JSON.parse(invoked.stdout) as {
      findings: { code: string }[];
      data: { coding_authorization: string };
    };
    expect({
      exitCode: invoked.exitCode,
      codingAuthorization: result.data.coding_authorization,
      findingCodes: result.findings.map(finding => finding.code),
    }).toEqual({
      exitCode: 2,
      codingAuthorization: 'denied',
      findingCodes: ['unearned_execution_plan_assurance'],
    });
  });
});
