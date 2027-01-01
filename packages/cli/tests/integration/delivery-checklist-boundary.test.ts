import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import nodePath from 'node:path';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { appendDesignDecision, readDeliveryProof } from '../../src/review/approval-ledger.js';
import { hashArtifact } from '../../templates/hooks/lib/review-ledger.js';
import {
  admitThroughInstalledCli,
  executionPlan,
  featureFixture,
  installReviewer,
} from '../fixtures/delivery-cli.js';
import { assertTestCliFresh, runCli } from '../helpers.js';
import { cleanupTrustedReviewerDirectories, snapshotReviewedProject } from '../review-fixtures.js';

const roots: string[] = [];
const suiteRoots: string[] = [];
const categories = [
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
];

function git(root: string, ...argv: string[]): string {
  return execFileSync('git', argv, { cwd: root, encoding: 'utf8' }).trim();
}

function planWithApplicableItems(...items: number[]): string {
  return executionPlan()
    .split('\n')
    .map(line => {
      const id = /^\| item-(\d+) \|/u.exec(line)?.[1];
      if (!id || items.includes(Number(id))) return line;
      return line.replace(
        '| contributor | proof | open | missing |  |  |',
        '| contributor |  | not_applicable | missing |  | No applicable work in this fixture. |',
      );
    })
    .join('\n');
}

async function acceptProject(
  plan: string,
  designApprovalGate: boolean,
  cleanup: string[],
  approach?: string,
) {
  const root = featureFixture(designApprovalGate, 'implement', plan);
  cleanup.push(root);
  if (approach)
    writeFileSync(nodePath.join(root, '.project/tickets/ABC123-feature/impl-plan.md'), approach);
  await admitThroughInstalledCli(root, undefined, designApprovalGate);
  writeFileSync(nodePath.join(root, '.gitignore'), '.safeword/state/\n.review-keys/\n');
  git(root, 'init', '--quiet', '--initial-branch=main');
  git(root, 'config', 'user.name', 'Delivery Proof Test');
  git(root, 'config', 'user.email', 'proof@example.com');
  git(root, 'config', 'commit.gpgsign', 'false');
  git(root, 'add', '.');
  git(root, 'commit', '--quiet', '-m', 'accepted fixture');
  return root;
}

async function fixture(plan: string, designApprovalGate = false, approach?: string) {
  return projectCommands(await acceptProject(plan, designApprovalGate, roots, approach));
}

function projectCommands(root: string) {
  const planPath = nodePath.join(root, '.project/tickets/ABC123-feature/execution-plan.md');
  const reviewer = installReviewer();
  async function invokeWithEnvironment(environment: Record<string, string>, ...argv: string[]) {
    const result = await runCli([...argv, '--json', '--no-input', '--cwd', root], {
      cwd: root,
      env: {
        NODE_ENV: 'test',
        SAFEWORD_AGENT_RUNTIME: 'codex',
        SAFEWORD_NO_UPDATE_CHECK: '1',
        SAFEWORD_REVIEW_KEY_ROOT: nodePath.join(root, '.review-keys'),
        PATH: `${reviewer}:/usr/bin:/bin`,
        ...environment,
      },
    });
    const output = JSON.parse(result.stdout);
    expect(output.errors, result.stdout).toEqual([]);
    return { exitCode: result.exitCode, output };
  }
  const invoke = (...argv: string[]) => invokeWithEnvironment({}, ...argv);
  return { root, planPath, invoke, invokeWithEnvironment };
}

type CliFixture = Awaited<ReturnType<typeof fixture>>;
type CompatibilityReview = 'approved' | 'denied' | 'not_requested';
type EvidenceKind =
  | 'current'
  | 'missing'
  | 'partial'
  | 'compatible earlier'
  | 'incompatible earlier'
  | 'partial earlier';

function withHumanDependency(plan: string, dependency = 'security-approval'): string {
  return plan.replace(
    /^\| item-11 .*$/mu,
    () =>
      `| item-11 | completion evidence | Deliver completion evidence. | human | | pending_human | missing | | ${dependency} |`,
  );
}

async function makeEarlierProof(
  created: CliFixture,
  receipt: string,
  compatibility: CompatibilityReview,
): Promise<void> {
  git(created.root, 'add', '.project');
  git(created.root, 'commit', '--quiet', '-m', 'record proof');
  writeFileSync(nodePath.join(created.root, 'documentation.md'), '# Document unchanged behavior\n');
  git(created.root, 'add', 'documentation.md');
  git(created.root, 'commit', '--quiet', '-m', 'documentation delta');
  const stale = await created.invoke('ticket', 'delivery-checklist', 'ABC123');
  expect(stale.output.data.open_contributor_items).toContain('item-4');
  expect(
    stale.output.data.contributor_evidence.find(
      (item: { item_id: string }) => item.item_id === 'item-4',
    ),
  ).toMatchObject({ satisfied: false, limitations: expect.arrayContaining(['earlier_revision']) });
  if (compatibility === 'not_requested') return;
  if (compatibility === 'denied') {
    // The earlier passing run already marked this item complete; a denied reuse
    // must not let those old plan bytes satisfy the current boundary.
    expect(readFileSync(created.planPath, 'utf8')).toMatch(
      /^\| item-4 \| testing \|.*\| complete \|/mu,
    );
    const rejected = await created.invokeWithEnvironment(
      {
        SAFEWORD_REVIEW_FAKE_VERDICT: 'request_changes',
        SAFEWORD_REVIEW_FAKE_FINDING:
          'The earlier proof no longer establishes this boundary after the source delta.',
      },
      'ticket',
      'record-delivery-proof',
      'ABC123',
      'item-4',
      'proof',
      '--receipt',
      receipt,
      '--compatible-reason',
      'Request review of this earlier proof against the current source delta.',
      '--confirm-egress',
    );
    expect(rejected.exitCode, JSON.stringify(rejected.output)).toBe(2);
    expect(rejected.output.findings).toContainEqual(
      expect.objectContaining({ code: 'compatibility_review_denied' }),
    );
    expect(rejected.output.data).not.toHaveProperty('receipt_id');
    return;
  }
  const reused = await created.invoke(
    'ticket',
    'record-delivery-proof',
    'ABC123',
    'item-4',
    'proof',
    '--receipt',
    receipt,
    '--compatible-reason',
    'Documentation-only delta preserves the proof.',
    '--confirm-egress',
  );
  expect(reused.exitCode, JSON.stringify(reused.output)).toBe(0);
  expect(reused.output.data.evidence_class).toBe('reusable_earlier_revision');
}

const compatibilityByKind: Partial<Record<EvidenceKind, CompatibilityReview>> = {
  'compatible earlier': 'approved',
  'incompatible earlier': 'denied',
};

function evidencePlan(kind: EvidenceKind) {
  // Exercise every category for current and missing proof. For the other variants
  // keep a real sibling receipt so it cannot accidentally satisfy item-4.
  const humanPending = kind === 'current' || kind === 'compatible earlier';
  const fullChecklist = kind === 'current' || kind === 'missing';
  const siblings = fullChecklist
    ? categories.map((_, index) => index + 1).filter(id => id !== 4 && !(id === 11 && humanPending))
    : [5];
  let plan = planWithApplicableItems(4, ...siblings);
  if (compatibilityByKind[kind] !== undefined)
    plan = plan.replace('current_required', 'compatible_earlier_allowed');
  else if (kind.startsWith('partial')) {
    const invocation = JSON.stringify({
      type: 'command',
      cwd: '.',
      argv: [process.execPath, '--version'],
    });
    plan = plan.replace(
      '\n\n## Delivery checklist',
      () =>
        `\n| supporting | command | unit | structural proof | partial_or_structural | current_required | ${invocation} |\n\n## Delivery checklist`,
    );
  }
  return { plan: humanPending ? withHumanDependency(plan) : plan, siblings };
}

async function evidenceFixture(kind: EvidenceKind): Promise<CliFixture> {
  const { plan, siblings } = evidencePlan(kind);
  const created = await fixture(plan);
  if (kind !== 'missing') {
    const recorded = await created.invoke(
      'ticket',
      'record-delivery-proof',
      'ABC123',
      'item-4',
      kind.startsWith('partial') ? 'supporting' : 'proof',
    );
    expect(recorded.exitCode, JSON.stringify(recorded.output)).toBe(0);
    expect(recorded.output.data.receipt_id).toEqual(expect.any(String));
    if (kind.startsWith('partial')) {
      // A hand-written complete claim must not upgrade the retained structural receipt.
      const original = readFileSync(created.planPath, 'utf8');
      const upgraded = original.replace(
        '| open | partial_or_structural |',
        '| complete | current_revision_real_boundary |',
      );
      expect(upgraded).not.toBe(original);
      writeFileSync(created.planPath, upgraded);
    }
    if (kind.includes('earlier')) {
      await makeEarlierProof(
        created,
        recorded.output.data.receipt_id,
        compatibilityByKind[kind] ?? 'not_requested',
      );
    }
  }
  for (const id of siblings) {
    const result = await created.invoke(
      'ticket',
      'record-delivery-proof',
      'ABC123',
      `item-${id}`,
      'proof',
    );
    expect(result.exitCode, JSON.stringify(result.output)).toBe(0);
  }
  return created;
}

const evidenceExpectations = {
  current: {
    evidence_class: 'current_revision_real_boundary',
    satisfied: true,
    limitations: [],
    readiness: 'ready_for_human_review',
  },
  missing: {
    evidence_class: 'missing',
    satisfied: false,
    limitations: ['missing'],
    readiness: 'contributor_work_incomplete',
  },
  partial: {
    evidence_class: 'partial_or_structural',
    satisfied: false,
    limitations: ['partial_or_structural'],
    readiness: 'contributor_work_incomplete',
  },
  'compatible earlier': {
    evidence_class: 'reusable_earlier_revision',
    satisfied: true,
    limitations: ['earlier_revision'],
    readiness: 'ready_for_human_review',
  },
  'partial earlier': {
    evidence_class: 'partial_or_structural',
    satisfied: false,
    limitations: ['partial_or_structural', 'earlier_revision'],
    readiness: 'contributor_work_incomplete',
  },
  'incompatible earlier': {
    evidence_class: 'partial_or_structural',
    satisfied: false,
    limitations: ['earlier_revision'],
    readiness: 'contributor_work_incomplete',
  },
} as const;

describe('Delivery Checklist installed command boundary', () => {
  let restoreAcceptedProject: () => string;

  beforeAll(async () => {
    assertTestCliFresh();
    const root = await acceptProject(executionPlan(), false, suiteRoots);
    restoreAcceptedProject = snapshotReviewedProject(root, suiteRoots);
  });

  afterAll(() => {
    for (const root of suiteRoots) rmSync(root, { recursive: true, force: true });
  });

  afterEach(() => {
    cleanupTrustedReviewerDirectories();
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  it('advances past contributor evidence without sending local work to merge approval', async () => {
    const { root, planPath, invoke } = await fixture(planWithApplicableItems(4));
    const folder = nodePath.dirname(planPath);
    writeFileSync(nodePath.join(root, '.safeword/enrolled'), '');
    writeFileSync(
      nodePath.join(folder, 'ticket.md'),
      '---\nid: ABC123\ntype: feature\nphase: implement\nstatus: in_progress\n---\n',
    );
    writeFileSync(
      nodePath.join(folder, 'test-definitions.md'),
      '### Scenario: answer\n- [x] RED\n- [x] GREEN\n- [x] REFACTOR\n',
    );
    git(root, 'add', '.');
    git(root, 'commit', '-qm', 'finish scenarios');
    const status = async () => {
      const { output } = await invoke('ticket', 'delivery-status', 'ABC123');
      return output;
    };
    const missing = await status();
    const proof = await invoke('ticket', 'record-delivery-proof', 'ABC123', 'item-4', 'proof');
    expect(proof.exitCode, JSON.stringify(proof.output)).toBe(0);
    git(root, 'add', '.');
    git(root, 'commit', '-qm', 'save proof');
    const complete = await status();
    expect(complete.data.gap).toMatch(/whole-change review/iu);
    expect(complete.next_actions).toEqual([]);
    expect(missing.data.gap).toMatch(/deliver testing/iu);
    expect(await status()).toEqual(complete);
    expect(git(root, 'status', '--porcelain')).toBe('');
  });

  it.each([false, true])('keeps report approval on refresh (ticket: %s)', async includeTicket => {
    const { root, planPath, invoke } = await fixture(planWithApplicableItems(4));
    const folder = nodePath.dirname(planPath);
    const ticket = nodePath.join(folder, 'ticket.md');
    const report = nodePath.join(folder, 'verify.md');
    const ledger = nodePath.join(root, '.project/skill-invocations.log');
    const commit = (message: string) => {
      git(root, 'add', '.');
      git(root, 'commit', '-qm', message);
      return git(root, 'rev-parse', 'HEAD');
    };
    const refresh = async () => {
      const proof = await invoke('ticket', 'record-delivery-proof', 'ABC123', 'item-4', 'proof');
      expect(proof.exitCode, JSON.stringify(proof.output)).toBe(0);
    };

    appendFileSync(nodePath.join(root, '.gitignore'), '.project/skill-invocations.log*\n');
    git(root, 'rm', '--cached', '.project/skill-invocations.log');
    writeFileSync(
      ticket,
      '---\nid: ABC123\ntype: feature\nphase: verify\nstatus: in_progress\n---\n',
    );
    const base = commit('prepare verification');
    const open = readFileSync(planPath, 'utf8');
    await refresh();
    const head = commit('record passing proof');
    const reviewed = readFileSync(planPath, 'utf8');
    const text = '**Delivery Checklist:** ✅ Complete';
    writeFileSync(report, `${text}\n`);
    const scope = {
      ticket: 'ABC123',
      base,
      head,
      report: hashArtifact(text),
      lines: 1,
      verdict: 'pass',
    };
    appendFileSync(
      ledger,
      `${new Date().toISOString()} test audit-passed ${JSON.stringify(scope)}\n`,
    );
    const approval = await invoke(
      'review',
      'run',
      'quality-review',
      nodePath.relative(root, report),
      '--context',
      nodePath.relative(root, planPath),
      ...(includeTicket ? [nodePath.relative(root, ticket)] : []),
      nodePath.relative(root, nodePath.join(folder, 'spec.md')),
    );
    expect(approval.output.data.status).toBe('approved');
    const status = async () => {
      const { output } = await invoke('review', 'status', approval.output.data.review_id);
      return output.data.status;
    };
    writeFileSync(ticket, '---\nid: ABC123\ntype: feature\nphase: done\nstatus: done\n---\n');
    commit('close the reviewed ticket');
    const priorLedger = readFileSync(ledger);
    await refresh();
    const refreshed = readFileSync(planPath, 'utf8');
    expect(refreshed).not.toBe(reviewed);
    expect(await status()).toBe('stale');
    commit('record the new proof for the closed ticket');
    expect(await status()).toBe('approved');

    const currentLedger = readFileSync(ledger);
    writeFileSync(ledger, priorLedger);
    expect(await status()).toBe('stale');
    writeFileSync(ledger, currentLedger);
    appendFileSync(report, 'A different claim.\n');
    commit('change the report after approval');
    expect(await status()).toBe('stale');
    writeFileSync(report, `${text}\n`);
    writeFileSync(
      planPath,
      refreshed.replace('Deliver testing.', 'Test an additional requirement.'),
    );
    commit('change the testing obligation');
    expect(await status()).toBe('stale');
    writeFileSync(planPath, open);
    commit('reopen testing');
    expect(await status()).toBe('stale');
  });

  it('requires recorded contributor proof for closure and accepts the proof-only commit', async () => {
    const { root, planPath, invoke, invokeWithEnvironment } = await fixture(
      withHumanDependency(planWithApplicableItems(4)),
    );
    const folder = nodePath.dirname(planPath);
    const ledger = nodePath.join(root, '.project/skill-invocations.log');
    const receipt = nodePath.join(root, '.project/readiness-ticket.json');
    const commit = (message: string) => {
      git(root, 'add', '.');
      git(root, 'commit', '--quiet', '-m', message);
      return git(root, 'rev-parse', 'HEAD');
    };
    const verify = () =>
      invokeWithEnvironment({ PATH: process.env.PATH ?? '' }, 'ticket', 'verify-closure', 'ABC123');
    appendFileSync(
      nodePath.join(root, '.gitignore'),
      '.project/readiness-ticket.json\n.project/skill-invocations.log*\n.project/dependency-readiness.json\n',
    );
    git(root, 'rm', '--cached', '.project/skill-invocations.log');
    writeFileSync(
      nodePath.join(folder, 'ticket.md'),
      '---\nid: ABC123\ntype: feature\nphase: verify\nstatus: in_progress\n---\n',
    );
    writeFileSync(
      nodePath.join(folder, 'test-definitions.md'),
      '### Scenario: answer\n- [x] RED\n- [x] GREEN\n- [x] REFACTOR\n',
    );
    writeFileSync(nodePath.join(root, '.safeword/enrolled'), '');
    mkdirSync(nodePath.join(root, 'node_modules'));
    writeFileSync(
      nodePath.join(root, 'package.json'),
      JSON.stringify({ scripts: { test: 'node answer.cjs' } }),
    );
    const base = commit('prepare delivery');
    git(root, 'update-ref', 'refs/remotes/origin/main', base);
    writeFileSync(
      nodePath.join(root, 'answer.cjs'),
      `const fs = require('node:fs');
const log = '.project/skill-invocations.log';
if (fs.existsSync(log + '.previous')) fs.copyFileSync(log + '.previous', log);
module.exports = 42;
`,
    );
    const head = commit('deliver feature');
    const review = await invoke(
      'review',
      'run',
      'quality-review',
      'answer.cjs',
      '--context',
      nodePath.relative(root, nodePath.join(folder, 'spec.md')),
    );
    expect(review.output.data.status).toBe('approved');
    const timestamp = new Date().toISOString();
    appendFileSync(ledger, `${timestamp} test verify\n${timestamp} test audit\n`);
    const audit = { ticket: 'ABC123', base, head, session: 'test', timestamp, verdict: 'pass' };
    const report = nodePath.join(folder, 'verify.md');
    writeFileSync(
      report,
      `**PR Scope:** ✅ Passed\n**Delivery Checklist:** ✅ Complete\nSafeword audit: ${JSON.stringify(audit)}\n`,
    );
    const approval = await invoke(
      'review',
      'run',
      'quality-review',
      nodePath.relative(root, report),
    );
    expect(approval.output.data.status).toBe('approved');
    appendFileSync(
      ledger,
      `${new Date().toISOString()} test review:ABC123-feature:phase@verify author:codex reviewer:claude independence:cross-agent review-id:${approval.output.data.review_id}\n`,
    );
    writeFileSync(
      nodePath.join(folder, 'ticket.md'),
      '---\nid: ABC123\ntype: feature\nphase: done\nstatus: done\n---\n',
    );
    commit('close with an unproven claim');
    const missing = await verify();
    expect(missing.output, JSON.stringify(missing.output)).toMatchObject({
      state: 'action_required',
      data: { gap: expect.stringMatching(/deliver testing/iu) },
    });
    expect(existsSync(receipt)).toBe(false);
    const beforeProof = readFileSync(ledger);
    const proof = await invoke('ticket', 'record-delivery-proof', 'ABC123', 'item-4', 'proof');
    expect(proof.exitCode, JSON.stringify(proof.output)).toBe(0);
    const final = commit('record the checklist evidence');
    const closed = await verify();
    expect(closed.output, JSON.stringify(closed.output)).toMatchObject({
      state: 'changed',
      data: { closure: 'verified', head_sha: final },
    });
    expect(JSON.parse(readFileSync(receipt, 'utf8')).head_sha).toBe(final);
    const checklist = await invoke('ticket', 'delivery-checklist', 'ABC123');
    expect(checklist.output.data.readiness_state).toBe('ready_for_human_review');

    // Simulate a concurrent log restore during project tests. Git still sees a clean tree.
    writeFileSync(`${ledger}.previous`, beforeProof);
    const recheck = await verify();
    expect(readFileSync(ledger)).toEqual(beforeProof);
    expect(recheck.output).toMatchObject({
      state: 'action_required',
      data: { gap: expect.stringMatching(/deliver testing/iu) },
    });
    expect(existsSync(receipt)).toBe(false);
  });

  it('rejects reuse of a supporting receipt as the required proof before requesting review', async () => {
    const plan = planWithApplicableItems(4)
      .replace('current_required', 'compatible_earlier_allowed')
      .replace(/^\| proof .*$/mu, row =>
        [
          row,
          row
            .replace('| proof |', '| supporting |')
            .replace('real_boundary', 'partial_or_structural'),
        ].join('\n'),
      );
    const created = await fixture(plan);
    const { invoke, planPath } = created;
    const record = ['ticket', 'record-delivery-proof', 'ABC123', 'item-4'];
    const partial = await invoke(...record, 'supporting');
    expect(partial.exitCode, JSON.stringify(partial.output)).toBe(0);
    const receipt = partial.output.data.receipt_id;
    await makeEarlierProof(created, receipt, 'not_requested');
    const original = readFileSync(planPath, 'utf8');
    const request = [
      ...record,
      'proof',
      '--receipt',
      receipt,
      '--compatible-reason',
      'Only documentation changed.',
    ];
    for (const flags of [[], ['--confirm-egress']]) {
      const reuse = await invoke(...request, ...flags);
      expect(reuse.output).toMatchObject({
        state: 'action_required',
        findings: [expect.objectContaining({ code: 'proof_receipt_mismatch' })],
      });
    }
    expect(readFileSync(planPath, 'utf8')).toBe(original);
  });

  it('explains one shared evidence gap once and preserves each affected item', async () => {
    const { invoke, root } = projectCommands(restoreAcceptedProject());
    for (const id of ['item-1', 'item-2']) {
      const recorded = await invoke('ticket', 'record-delivery-proof', 'ABC123', id, 'proof');
      expect(recorded.exitCode).toBe(0);
    }
    const inspect = () => invoke('ticket', 'delivery-checklist', 'ABC123');
    writeFileSync(nodePath.join(root, 'answer.js'), 'export default 42;\n');
    const dirty = await inspect();
    expect(dirty.output.findings[0].message).toMatch(/uncommitted/iu);
    git(root, 'add', '.');
    git(root, 'commit', '--quiet', '-m', 'change the implementation');
    const { output } = await inspect();
    expect(output.findings[0].message.match(/earlier revision/giu)).toHaveLength(1);
    expect(output.findings[0].message).toContain('2 items');
    expect(output.data.contributor_evidence.slice(0, 2)).toEqual([
      expect.objectContaining({
        item_id: 'item-1',
        satisfied: false,
        limitations: ['earlier_revision'],
      }),
      expect.objectContaining({
        item_id: 'item-2',
        satisfied: false,
        limitations: ['earlier_revision'],
      }),
    ]);
  });

  it('retains execution approval through reconciliation and rejects a changed decision', async () => {
    const initial = '# Implementation Plan\n\n**Status:** planned\n\nKeep the numeric export.\n';
    const { invoke, planPath } = await fixture(executionPlan(), false, initial);
    const plan = nodePath.join(nodePath.dirname(planPath), 'impl-plan.md');
    const inspect = () => invoke('ticket', 'delivery-checklist', 'ABC123');
    const { output: before } = await inspect();
    expect(before.data).toHaveProperty('readiness_state');
    const reconciled = initial.replace('planned', 'implemented');
    writeFileSync(plan, reconciled);
    const after = await inspect();
    expect(after.output.data).toEqual(before.data);
    writeFileSync(plan, reconciled.replace('numeric', 'text'));
    const changed = await inspect();
    expect(changed.output.findings).toMatchObject([{ code: 'review_required' }]);
  });

  it('keeps a later execution plan objection visible even when the plan is unchanged', async () => {
    const { invoke, invokeWithEnvironment } = projectCommands(restoreAcceptedProject());
    const review = await invokeWithEnvironment(
      {
        SAFEWORD_REVIEW_FAKE_VERDICT: 'request_changes',
        SAFEWORD_REVIEW_FAKE_FINDING: 'The documentation check is required.',
      },
      'review',
      'run',
      'plan-execution',
      '.project/tickets/ABC123-feature/execution-plan.md',
      '--context',
      '.project/tickets/ABC123-feature/impl-plan.md',
      '--context',
      'features/feature.feature',
    );
    expect(review.output.data.status).toBe('changes_requested');
    const inspect = () => invoke('ticket', 'delivery-checklist', 'ABC123');
    const blocked = await inspect();
    expect(blocked.exitCode).toBe(2);
    expect(blocked.output.recovery).toMatchObject([
      {
        command: expect.stringContaining(`review status ${review.output.data.review_id}`),
        requires_human: false,
      },
    ]);
  });

  it('returns the existing review findings until the author corrects the plan', async () => {
    const { planPath, invoke, invokeWithEnvironment } = projectCommands(restoreAcceptedProject());
    const plan = readFileSync(planPath, 'utf8');
    writeFileSync(planPath, `${plan}\nSkip the documentation check.\n`);
    const review = await invokeWithEnvironment(
      {
        SAFEWORD_REVIEW_FAKE_VERDICT: 'request_changes',
        SAFEWORD_REVIEW_FAKE_FINDING: 'The documentation check is required.',
      },
      'review',
      'run',
      'plan-execution',
      '.project/tickets/ABC123-feature/execution-plan.md',
      '--context',
      '.project/tickets/ABC123-feature/impl-plan.md',
      '--context',
      'features/feature.feature',
    );
    expect(review.output.data.status).toBe('changes_requested');
    const inspect = () => invoke('ticket', 'delivery-checklist', 'ABC123');
    const blocked = await inspect();
    expect(blocked.exitCode).toBe(2);
    expect(blocked.output.recovery).toMatchObject([
      {
        command: expect.stringContaining(`review status ${review.output.data.review_id}`),
        requires_human: false,
      },
    ]);

    writeFileSync(planPath, `${plan}\nCheck the documented examples.\n`);
    const corrected = await inspect();
    expect(corrected.output.recovery[0].command).toContain('review run plan-execution');
  });

  it('preserves command operands from Markdown through a recorded native proof', async () => {
    const operands = [
      '--test',
      'one',
      '--test',
      'two',
      '',
      ' ',
      String.raw`C:\tmp\report.json`,
      String.raw`\d+\|pipe`,
    ];
    const invocation = {
      type: 'command',
      cwd: '.',
      argv: [
        process.execPath,
        '-e',
        'process.stdout.write(JSON.stringify(process.argv.slice(1)))',
        '--',
        ...operands,
      ],
    };
    const original = JSON.stringify({
      type: 'command',
      cwd: '.',
      argv: [process.execPath, '--version'],
    });
    const encoded = JSON.stringify(invocation).replaceAll('|', String.raw`\|`);
    const plan = executionPlan()
      .replace(original, () => encoded)
      .replace('| public prerequisite |', '| native child argv transport |');
    const created = await fixture(plan);
    const recorded = await created.invoke(
      'ticket',
      'record-delivery-proof',
      'ABC123',
      'item-4',
      'proof',
    );
    expect(recorded.exitCode, JSON.stringify(recorded.output)).toBe(0);
    const expectedBytes = JSON.stringify(operands);
    const receipt = readDeliveryProof(
      nodePath.join(created.root, '.project/skill-invocations.log'),
      recorded.output.data.receipt_id,
    );
    expect(receipt).toMatchObject({
      method: 'command',
      outcome: 'passed',
      stdout: {
        bytes: Buffer.byteLength(expectedBytes),
        sha256: createHash('sha256').update(expectedBytes).digest('hex'),
      },
    });
    const state = await created.invoke('ticket', 'delivery-checklist', 'ABC123');
    expect(state.output.data.contributor_evidence).toContainEqual(
      expect.objectContaining({
        item_id: 'item-4',
        evidence_class: 'current_revision_real_boundary',
        satisfied: true,
      }),
    );
    expect(state.output.data.merge_authorization).toBe('pending');
  });

  it('presents every default category through the installed CLI', async () => {
    const { invoke } = projectCommands(restoreAcceptedProject());
    const result = await invoke('ticket', 'delivery-checklist', 'ABC123');
    expect(result.exitCode).toBe(2);
    expect(result.output.data).toHaveProperty('checklist_items');
    expect(
      result.output.data.checklist_items.map((item: { category: string }) => item.category),
    ).toEqual(categories);
    expect(result.output.data.open_contributor_items).toEqual(
      categories.map((_category, index) => `item-${index + 1}`),
    );
    expect(result.output.data.merge_authorization).toBe('pending');
  });

  it.each(['testing', 'completion evidence'])(
    'names missing %s with one repair through the installed CLI',
    async category => {
      const { planPath, invoke } = projectCommands(restoreAcceptedProject());
      const content = readFileSync(planPath, 'utf8')
        .split('\n')
        .filter(line => !line.includes(`| ${category} |`))
        .join('\n');
      writeFileSync(planPath, content);
      const result = await invoke('ticket', 'delivery-checklist', 'ABC123');
      expect(result.exitCode).toBe(2);
      expect(result.output.findings).toMatchObject([
        { code: 'missing_categories', message: expect.stringContaining(category) },
      ]);
      expect(result.output.recovery).toMatchObject([
        { command: expect.stringContaining('execution-plan.md') },
      ]);
      expect(result.output.recovery).toHaveLength(1);
      expect(readFileSync(planPath, 'utf8')).toBe(content);
      expect(result.output.data).not.toHaveProperty('readiness_state');
    },
  );

  it.each([
    ['not applicable', 'contributor', 'not_applicable', 'concrete reason'],
    ['pending human', 'human', 'pending_human', 'named human dependency'],
  ])(
    'rejects %s without its required detail through the installed CLI',
    async (_name, owner, disposition, detail) => {
      const created = projectCommands(restoreAcceptedProject());
      const invalidPlan = readFileSync(created.planPath, 'utf8').replace(
        '| item-4 | testing | Deliver testing. | contributor | proof | open | missing |  |  |',
        () => `| item-4 | testing | Deliver testing. | ${owner} | | ${disposition} | missing | | |`,
      );
      writeFileSync(created.planPath, invalidPlan);
      const ledgerPath = nodePath.join(created.root, '.project/skill-invocations.log');
      const ledger = readFileSync(ledgerPath, 'utf8');
      const denied = await created.invoke('ticket', 'delivery-checklist', 'ABC123');
      expect(denied.exitCode).toBe(2);
      expect(denied.output.findings).toMatchObject([
        { code: 'invalid_delivery_checklist', message: expect.stringContaining('item-4') },
      ]);
      expect(denied.output.findings[0].message).toContain(detail);
      expect(denied.output.recovery).toHaveLength(1);
      expect(denied.output.recovery[0]).toMatchObject({
        command: expect.stringContaining('execution-plan.md'),
        description: expect.stringContaining(detail),
      });
      expect(denied.output.data).not.toHaveProperty('readiness_state');
      expect(readFileSync(created.planPath, 'utf8')).toBe(invalidPlan);
      expect(readFileSync(ledgerPath, 'utf8')).toBe(ledger);
    },
  );

  it('rejects an applicability change after admission through the installed CLI', async () => {
    const created = projectCommands(restoreAcceptedProject());
    const before = await created.invoke('ticket', 'delivery-checklist', 'ABC123');
    expect(before.output.data.open_contributor_items).toContain('item-9');
    const changed = readFileSync(created.planPath, 'utf8').replace(
      '| item-9 | documentation | Deliver documentation. | contributor | proof | open | missing |  |  |',
      '| item-9 | documentation | Deliver documentation. | contributor | | not_applicable | missing | | Existing coverage is sufficient. |',
    );
    writeFileSync(created.planPath, changed);
    const ledgerPath = nodePath.join(created.root, '.project/skill-invocations.log');
    const ledger = readFileSync(ledgerPath, 'utf8');
    const refused = await created.invoke('ticket', 'delivery-checklist', 'ABC123');
    expect(refused.exitCode).toBe(2);
    expect(refused.output.findings).toMatchObject([{ code: 'review_required' }]);
    expect(refused.output.recovery).toHaveLength(1);
    expect(refused.output.recovery[0].command).toContain('review run plan-execution');
    expect(refused.output.data).not.toHaveProperty('readiness_state');
    expect(readFileSync(created.planPath, 'utf8')).toBe(changed);
    expect(readFileSync(ledgerPath, 'utf8')).toBe(ledger);
  });

  it('rejects a contributor human handoff through the installed CLI', async () => {
    const { root, planPath, invoke } = projectCommands(restoreAcceptedProject());
    const ledgerPath = nodePath.join(root, '.project/skill-invocations.log');
    const ledger = readFileSync(ledgerPath, 'utf8');
    const invalidPlan = readFileSync(planPath, 'utf8').replace(
      '| item-4 | testing | Deliver testing. | contributor | proof | open | missing |  |  |',
      '| item-4 | testing | Deliver testing. | contributor | proof | pending_human | missing |  | security-team |',
    );
    writeFileSync(planPath, invalidPlan);
    const result = await invoke('ticket', 'delivery-checklist', 'ABC123');
    expect(result.exitCode).toBe(2);
    expect(result.output.findings).toMatchObject([
      {
        code: 'invalid_owner_disposition',
        message: expect.stringMatching(/contributor-owned.*complete.*proof/u),
      },
    ]);
    expect(result.output.recovery).toHaveLength(1);
    expect(result.output.data).not.toHaveProperty('readiness_state');
    expect(result.output.data).not.toHaveProperty('receipt_id');
    expect(readFileSync(planPath, 'utf8')).toBe(invalidPlan);
    const recording = await invoke('ticket', 'record-delivery-proof', 'ABC123', 'item-4', 'proof');
    expect(recording.exitCode).toBe(2);
    expect(recording.output.data).not.toHaveProperty('receipt_id');
    expect(recording.output.findings).toEqual(result.output.findings);
    expect(recording.output.recovery).toEqual(result.output.recovery);
    expect(readFileSync(planPath, 'utf8')).toBe(invalidPlan);
    expect(readFileSync(ledgerPath, 'utf8')).toBe(ledger);
  });

  it('refreshes a shared command once per revision and catches a broken README', async () => {
    const script = [
      "const fs = require('node:fs')",
      "fs.appendFileSync('.safeword/state/count', 'x')",
      "if (fs.readFileSync('README.md', 'utf8').trim() !== 'Result: 42') process.exit(1)",
    ].join('; ');
    const plan = withHumanDependency(executionPlan()).replace(
      '"--version"',
      () => `"-e",${JSON.stringify(script)}`,
    );
    const { root, planPath, invoke } = await fixture(plan);
    const report = nodePath.join(nodePath.dirname(planPath), 'verify.md');
    const readme = nodePath.join(root, 'README.md');
    const count = () => readFileSync(nodePath.join(root, '.safeword/state/count'), 'utf8');
    const commit = () => {
      git(root, 'add', '.');
      git(root, 'commit', '--quiet', '-m', 'advance fixture');
    };
    const record = (item: string) =>
      invoke('ticket', 'record-delivery-proof', 'ABC123', item, 'proof');
    const openItems = async () => {
      const { output } = await invoke('ticket', 'delivery-checklist', 'ABC123');
      return output.data.open_contributor_items;
    };
    mkdirSync(nodePath.join(root, '.safeword/state'), { recursive: true });
    writeFileSync(readme, 'Result: 42\n');
    commit();
    for (const id of ['item-4', 'item-9']) {
      const result = await record(id);
      expect(result.exitCode, JSON.stringify(result.output)).toBe(0);
    }
    expect(count()).toBe('x');
    const ticket = nodePath.join(nodePath.dirname(planPath), 'ticket.md');
    writeFileSync(
      ticket,
      readFileSync(ticket, 'utf8').replace('phase: implement', 'phase: verify'),
    );
    commit();
    expect(await openItems()).not.toContain('item-4');
    writeFileSync(report, '# Verification\n');
    commit();
    expect(await openItems()).toEqual(expect.arrayContaining(['item-4', 'item-9']));
    const stale = await invoke('ticket', 'delivery-checklist', 'ABC123');
    const instruction = stale.output.findings[0].message;
    expect(instruction.match(/record-delivery-proof/gu)).toHaveLength(1);
    expect(instruction).toContain('item-4');
    const refresh = await record('item-4');
    expect(refresh.exitCode).toBe(0);
    expect(refresh.output.data.also_refreshed).toEqual([
      { item_id: 'item-9', receipt_id: expect.any(String) },
    ]);
    expect(refresh.output.data.also_refreshed[0].receipt_id).not.toBe(
      refresh.output.data.receipt_id,
    );
    expect(await openItems()).toEqual([
      'item-1',
      'item-2',
      'item-3',
      'item-5',
      'item-6',
      'item-7',
      'item-8',
      'item-10',
    ]);
    const receipts = readFileSync(planPath, 'utf8')
      .matchAll(/receipt:([^ ]+)/gu)
      .map(match => match[1]);
    expect(new Set(receipts).size).toBe(2);
    expect(count()).toBe('xx');
    writeFileSync(readme, 'Result:42\n');
    commit();
    const previous = readFileSync(planPath, 'utf8');
    const failed = await record('item-9');
    expect(failed.exitCode).toBe(2);
    expect(count()).toBe('xxx');
    expect(readFileSync(planPath, 'utf8')).toBe(previous);
    expect(await openItems()).toEqual(expect.arrayContaining(['item-4', 'item-9']));
  });

  it('names monitoring and documentation after recording testing through the installed CLI', async () => {
    const plan = planWithApplicableItems(4, 6, 9);
    const { invoke } = await fixture(plan);
    const recorded = await invoke('ticket', 'record-delivery-proof', 'ABC123', 'item-4', 'proof');
    expect(recorded.exitCode).toBe(0);
    expect(recorded.output.data.next_open_obligation).toBe(
      'Deliver monitoring and failure signals.',
    );
    const readiness = await invoke('ticket', 'delivery-checklist', 'ABC123');
    expect(readiness.exitCode).toBe(2);
    expect(readiness.output.data.readiness_state).toBe('contributor_work_incomplete');
    expect(readiness.output.data.open_contributor_items).toEqual(['item-6', 'item-9']);
    expect(readiness.output.data).toHaveProperty('checklist_items');
    expect(
      readiness.output.data.checklist_items
        .filter((item: { id: string }) => ['item-6', 'item-9'].includes(item.id))
        .map((item: { obligation: string }) => item.obligation),
    ).toEqual(['Deliver monitoring and failure signals.', 'Deliver documentation.']);
    expect(readiness.output.data.contributor_evidence).toContainEqual(
      expect.objectContaining({
        item_id: 'item-4',
        status: 'complete',
        evidence_class: 'current_revision_real_boundary',
      }),
    );
  });

  it.each([
    'current',
    'missing',
    'partial',
    'compatible earlier',
    'incompatible earlier',
    'partial earlier',
  ] as const)('records %s evidence through the installed CLI', async kind => {
    const { invoke } = await evidenceFixture(kind);
    const expected = evidenceExpectations[kind];
    const result = await invoke('ticket', 'delivery-checklist', 'ABC123');
    expect(result.exitCode).toBe(2);
    expect(result.output.data.readiness_state).toBe(expected.readiness);
    expect(result.output.data.open_contributor_items).toEqual(expected.satisfied ? [] : ['item-4']);
    expect(
      result.output.data.contributor_evidence.find(
        (item: { item_id: string }) => item.item_id === 'item-4',
      ),
    ).toMatchObject({
      evidence_class: expected.evidence_class,
      satisfied: expected.satisfied,
      limitations: expected.limitations,
    });
    expect(result.output.data.contributor_evidence).toContainEqual(
      expect.objectContaining({ item_id: 'item-5', status: 'complete', satisfied: true }),
    );
    expect(result.output.data.pending_human_items).toEqual(expected.satisfied ? ['item-11'] : []);
    if (expected.satisfied)
      expect(result.output.data.human_dependencies).toContainEqual(
        expect.objectContaining({
          item_id: 'item-11',
          dependency: 'security-approval',
          status: 'pending',
        }),
      );
    expect(result.output.data.merge_authorization).toBe('pending');
  });

  it.each(['not applicable', 'human-owned'] as const)(
    'retains an honest %s disposition while updating proof through the installed CLI',
    async disposition => {
      const plan =
        disposition === 'human-owned'
          ? withHumanDependency(planWithApplicableItems(4))
          : planWithApplicableItems(4);
      const created = await fixture(plan);
      const expectedRow = plan
        .split('\n')
        .find(line =>
          line.startsWith(disposition === 'human-owned' ? '| item-11 |' : '| item-1 |'),
        );
      expect(expectedRow).toEqual(expect.any(String));
      const recorded = await created.invoke(
        'ticket',
        'record-delivery-proof',
        'ABC123',
        'item-4',
        'proof',
      );
      expect(recorded.exitCode).toBe(0);
      expect(readFileSync(created.planPath, 'utf8')).toContain(expectedRow);
      const state = await created.invoke('ticket', 'delivery-checklist', 'ABC123');
      expect(state.output.data.open_contributor_items).toEqual([]);
      if (disposition === 'human-owned') {
        expect(state.output.data.pending_human_items).toEqual(['item-11']);
        expect(state.output.data.human_dependencies).toContainEqual(
          expect.objectContaining({ dependency: 'security-approval', status: 'pending' }),
        );
      } else {
        expect(state.output.data.contributor_evidence).toContainEqual(
          expect.objectContaining({ item_id: 'item-1', status: 'not_applicable', satisfied: true }),
        );
        expect(expectedRow).toContain('No applicable work in this fixture.');
      }
    },
  );

  it('reports satisfied human approval without merge authority through the installed CLI', async () => {
    const digest = createHash('sha256').update('# Implementation Plan\n').digest('hex');
    const plan = withHumanDependency(
      planWithApplicableItems(4),
      `design-approval:ABC123:${digest}`,
    );
    const created = await fixture(plan, true);
    const recorded = await created.invoke(
      'ticket',
      'record-delivery-proof',
      'ABC123',
      'item-4',
      'proof',
    );
    expect(recorded.exitCode).toBe(0);
    expect(
      appendDesignDecision(nodePath.join(created.root, '.project/skill-invocations.log'), {
        ticket: 'ABC123',
        planDigest: digest,
        decision: 'approved',
        authorityRef: 'human:fixture',
      }),
    ).toEqual({ status: 'written' });
    const readiness = await created.invoke('ticket', 'delivery-checklist', 'ABC123');
    expect(readiness.exitCode).toBe(2);
    expect(readiness.output.data).toMatchObject({
      readiness_state: 'human_approval_satisfied_merge_pending',
      pending_human_items: [],
      human_dependencies: [{ item_id: 'item-11', status: 'satisfied' }],
      merge_authorization: 'pending',
    });
  });

  it('keeps human approval pending when a contributor records proof through the installed CLI', async () => {
    const created = await fixture(withHumanDependency(planWithApplicableItems(4)));
    const recorded = await created.invoke(
      'ticket',
      'record-delivery-proof',
      'ABC123',
      'item-4',
      'proof',
    );
    expect(recorded.exitCode).toBe(0);
    const before = readFileSync(created.planPath, 'utf8');
    const ledgerPath = nodePath.join(created.root, '.project/skill-invocations.log');
    const ledger = readFileSync(ledgerPath, 'utf8');
    const attempted = await created.invoke(
      'ticket',
      'record-delivery-proof',
      'ABC123',
      'item-11',
      'proof',
    );
    expect(attempted.exitCode).toBe(2);
    expect(attempted.output.findings).toMatchObject([{ code: 'human_owned_item' }]);
    expect(attempted.output.recovery).toMatchObject([{ requires_human: true }]);
    expect(readFileSync(created.planPath, 'utf8')).toBe(before);
    expect(readFileSync(ledgerPath, 'utf8')).toBe(ledger);
    const readiness = await created.invoke('ticket', 'delivery-checklist', 'ABC123');
    expect(readiness.output.data).toMatchObject({
      readiness_state: 'ready_for_human_review',
      pending_human_items: ['item-11'],
      merge_authorization: 'pending',
    });
  });

  it('runs one shared proof and retains separate item receipts on the same commit', async () => {
    const program = "require('node:fs').appendFileSync('.safeword/state/probe-count', 'x')";
    const plan = executionPlan().replace('"--version"', () => `"-e",${JSON.stringify(program)}`);
    const created = await fixture(plan);
    const count = () =>
      readFileSync(nodePath.join(created.root, '.safeword/state/probe-count'), 'utf8');
    const record = async (item: string) => {
      const result = await created.invoke(
        'ticket',
        'record-delivery-proof',
        'ABC123',
        item,
        'proof',
      );
      expect(result.exitCode, JSON.stringify(result.output)).toBe(0);
      return readDeliveryProof(
        nodePath.join(created.root, '.project/skill-invocations.log'),
        result.output.data.receipt_id,
      );
    };

    const first = await record('item-4');
    expect(first).toMatchObject({ itemId: 'item-4', outcome: 'passed' });
    const before = await created.invoke('ticket', 'delivery-checklist', 'ABC123');
    expect(before.output.data.open_contributor_items).toContain('item-5');
    const second = await record('item-5');
    expect(count()).toBe('x');
    expect(second?.id).not.toBe(first?.id);
    expect(second).toMatchObject({
      itemId: 'item-5',
      sourceReceiptId: first?.id,
      stdout: first?.stdout,
      stderr: first?.stderr,
    });
    const after = await created.invoke('ticket', 'delivery-checklist', 'ABC123');
    for (const item of ['item-4', 'item-5']) {
      expect(after.output.data.open_contributor_items).not.toContain(item);
    }
    expect(after.output.data.open_contributor_items).toContain('item-6');

    writeFileSync(nodePath.join(created.root, 'implementation.ts'), 'export const changed = true;');
    git(created.root, 'add', 'implementation.ts');
    git(created.root, 'commit', '--quiet', '-m', 'change implementation');
    const fresh = await record('item-6');
    expect(count()).toBe('xx');
    expect(fresh).not.toHaveProperty('sourceReceiptId');
    const refreshed = await record('item-4');
    expect(refreshed).toMatchObject({ sourceReceiptId: fresh?.id });
    expect(count()).toBe('xx');
    await record('item-4');
    expect(count()).toBe('xxx');
  });

  it('reports a failing explicit rerun after a checklist-only commit even when a sibling passed', async () => {
    const program = "if (require('node:fs').existsSync('.safeword/state/fail')) process.exit(1)";
    const created = await fixture(
      executionPlan().replace('"--version"', () => `"-e",${JSON.stringify(program)}`),
    );
    const record = (item: string) =>
      created.invoke('ticket', 'record-delivery-proof', 'ABC123', item, 'proof');

    const initial = await record('item-4');
    expect(initial.exitCode).toBe(0);
    git(created.root, 'add', created.planPath);
    git(created.root, 'commit', '--quiet', '-m', 'record checklist progress');
    const sibling = await record('item-5');
    expect(sibling.exitCode).toBe(0);
    const checklist = await created.invoke('ticket', 'delivery-checklist', 'ABC123');
    expect(checklist.output.data.open_contributor_items).not.toContain('item-4');

    writeFileSync(nodePath.join(created.root, '.safeword/state/fail'), 'fail');
    const rerun = await record('item-4');
    expect(rerun.output.findings).toContainEqual(
      expect.objectContaining({ code: 'proof_command_failed' }),
    );
    expect(rerun.output.data).not.toHaveProperty('receipt_id');
  });

  it('runs a distinct proof, a retry and a command whose sibling lost its receipt', async () => {
    const program =
      "const fs = require('node:fs'); fs.appendFileSync('.safeword/state/count', 'x'); if (fs.existsSync('.safeword/state/fail')) process.exit(1)";
    const base = executionPlan().replace('"--version"', () => `"-e",${JSON.stringify(program)}`);
    const row = base.split('\n').find(line => line.startsWith('| proof | command |'));
    if (!row) throw new Error('Missing proof in fixture');
    const plan = base
      .replace(row, () => `${row}\n${row.replace('| proof |', '| separate |')}`)
      .replace(
        '| item-5 | data and compatibility | Deliver data and compatibility. | contributor | proof |',
        '| item-5 | data and compatibility | Deliver data and compatibility. | contributor | separate |',
      );
    const created = await fixture(plan);
    const record = (item: string, proof = 'proof') =>
      created.invoke('ticket', 'record-delivery-proof', 'ABC123', item, proof);
    const state = nodePath.join(created.root, '.safeword/state');
    const fail = nodePath.join(state, 'fail');
    writeFileSync(fail, 'fail');
    const failed = await record('item-4');
    expect(failed.output.findings).toContainEqual(
      expect.objectContaining({ code: 'proof_command_failed' }),
    );
    expect(failed.output.data).not.toHaveProperty('receipt_id');
    rmSync(fail);
    const retry = await record('item-6');
    expect(retry.exitCode).toBe(0);
    const distinct = await record('item-5', 'separate');
    expect(distinct.exitCode).toBe(0);
    const ledger = nodePath.join(created.root, '.project/skill-invocations.log');
    writeFileSync(
      ledger,
      readFileSync(ledger, 'utf8')
        .split('\n')
        .filter(line => !line.includes(' cli delivery-proof:v1:'))
        .join('\n'),
    );
    const missing = await record('item-4');
    expect(missing.exitCode).toBe(0);
    expect(readFileSync(nodePath.join(state, 'count'), 'utf8')).toBe('xxxx');
  });
});
