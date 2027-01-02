import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createResult } from '../../src/cli-protocol/result.js';
import * as durable from '../../src/codex-plugin/durable-write.js';
import {
  cancelReviewJob,
  completeReviewJob,
  reviewJobStatus,
  scenarioDecisionTag,
  scenarioEvidenceRepairFiles,
  startReviewJob,
} from '../../src/review/job.js';
import * as packet from '../../src/review/packet.js';
import { phaseReviewAdmission } from '../../src/review/phase-admission.js';
import { updateSessionState } from '../../templates/hooks/lib/quality-state.js';
import { spoolDrafts, spoolSiblingPath } from '../../templates/hooks/lib/retro-draft-spool.js';
import { formatReviewStamp } from '../../templates/hooks/lib/review-ledger.js';
import { resolveRunIdentity } from '../../templates/hooks/lib/run-identity.js';
import { appendWorkLogEntry } from '../../templates/hooks/lib/work-log-stamp.js';
import { expectHookAllow, expectHookDeny, initGitRepo, retroDraft } from '../helpers.js';
import { candidatePlugin } from '../helpers/claude-candidate.js';
import { writePlanningInventories } from '../planning-fixtures.js';

type HandoffAction = 'prepare' | 'stop' | 'reply';

const { join } = nodePath;
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

function runScenarioPhaseGate(root: string, ticket: string) {
  const plugin = mkdtempSync(join(tmpdir(), 'safeword-test-plugin-'));
  roots.push(plugin);
  mkdirSync(join(plugin, 'runtime'), { recursive: true });
  writeFileSync(
    join(plugin, 'runtime/cli.js'),
    `import ${JSON.stringify(nodePath.resolve(__dirname, '../../dist/cli.js'))};`,
  );
  return spawnSync(
    'bun',
    [nodePath.resolve(__dirname, '../../templates/hooks/pre-tool-quality.ts')],
    {
      cwd: root,
      input: JSON.stringify({
        tool_name: 'Edit',
        tool_input: {
          file_path: join(root, ticket),
          old_string: 'phase: scenario-gate',
          new_string: 'phase: plan-implementation',
        },
      }),
      encoding: 'utf8',
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: root,
        CLAUDE_PLUGIN_ROOT: plugin,
        CLAUDE_SESSION_ID: 'first',
      },
    },
  );
}

function setupReviewProject(
  root: string,
  contextStyle = 'relative',
  host: 'claude' | 'codex' = 'claude',
  reviewLedger = true,
  supportingEvidence = false,
) {
  const reviewer = host === 'claude' ? 'codex' : 'claude';
  vi.stubEnv('SAFEWORD_CLI_ENTRYPOINT', join(root, 'worker.mjs'));
  vi.stubEnv('SAFEWORD_REVIEW_FOREGROUND_MS', '0');
  writeFileSync(join(root, 'worker.mjs'), 'setTimeout(() => {}, 1500);');
  mkdirSync(join(root, 'features'));
  if (supportingEvidence) {
    mkdirSync(join(root, 'src'));
    mkdirSync(join(root, 'tests'));
    mkdirSync(join(root, 'docs'));
    writeFileSync(join(root, 'src/scores.sql'), 'SELECT 1;\n');
    writeFileSync(join(root, 'docs/rules.md'), 'Show the result once.\n');
    writeFileSync(join(root, 'features/related.feature'), 'Feature: Related behavior\n');
    writeFileSync(join(root, 'src/scorer.ts'), 'original scorer\n');
    writeFileSync(join(root, 'tests/scorer.test.ts'), 'original test\n');
  }
  const session = (id: string) => resolveRunIdentity({ session_id: id }, { runtime: host });
  const ticket = '.project/tickets/AAA111-first/ticket.md';
  const ledger = '.project/tickets/AAA111-first/test-definitions.md';
  const feature = 'features/first.feature';
  for (const [id, slug] of [
    ['AAA111', 'first'],
    ['BBB222', 'second'],
  ] as const) {
    const dir = join(root, '.project/tickets', `${id}-${slug}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'ticket.md'),
      `---\nid: ${
        id
      }\nstatus: in_progress\ntype: feature\nphase: scenario-gate\n---\n\n## Work Log\n`,
    );
    writeFileSync(join(dir, 'spec.md'), '# Scope\nReport the result.\n');
    writeFileSync(
      join(dir, 'test-definitions.md'),
      `Feature source: \`features/${slug}.feature\`\n`,
    );
    writeFileSync(
      join(root, 'features', `${slug}.feature`),
      `Feature: ${slug}\n  Scenario: Reviewed example\n    Then the result is shown\n`,
    );
    updateSessionState(root, session(slug), state => {
      state.activeTicket = id;
    });
  }
  if (supportingEvidence) {
    writePlanningInventories(root);
    writeFileSync(
      join(root, ticket),
      `---\nid: AAA111\nstatus: in_progress\ntype: feature\nphase: scenario-gate\nproduct_plan_contract: v1\nscope: preserve approved behavior\nout_of_scope: new behavior\ndone_when: the result is shown\nphase_anchors:\n  - scenario-gate: ${feature}\n---\n\n## Work Log\n`,
    );
    writeFileSync(
      join(root, ticket.replace('ticket.md', 'spec.md')),
      `# Product Plan: Show the result\n\n<!-- safeword:product-plan-contract:v1 -->\n\n## Product Bet\n\n- **Expected outcome:** The builder sees the result.\n- **Persona outcome inventory:** The builder sees the result or a refusal.\n- **Known facts:** Results are available.\n- **Assumptions:** none\n- **Unresolved product decisions:** none\n- **Success threshold:** The result is shown.\n- **Project non-goals:** New behavior.\n\n## Jobs To Be Done\n\n### result.BU1 — Show the result\n\n**Persona:** Builder (BU)\n\n> When I request the result, I want to see it, so I can use it.\n\n#### result.BU1.R1 — Show the result\n\nThe result is shown.\n\n## Surfaces\n\nAffected:\n- Safeword CLI\n`,
    );
  }
  const ticketContext = {
    relative: ticket,
    absolute: join(realpathSync(root), ticket),
    symlink: join(realpathSync(root), ticket),
    target: ticket,
    dot: `./${ticket}`,
  };
  function reviewPacket(kind: 'quality-review' | 'scenario-gate') {
    const targets =
      kind === 'scenario-gate' && !reviewLedger
        ? [feature]
        : [feature, ledger, ...(contextStyle === 'target' ? [ticket] : [])];
    const contexts = [ticket.replace('ticket.md', 'spec.md')];
    if (supportingEvidence)
      contexts.push(
        'src/scorer.ts',
        'src/scores.sql',
        'tests/scorer.test.ts',
        'docs/rules.md',
        'features/related.feature',
      );
    if (contextStyle !== 'target')
      contexts.push(ticketContext[contextStyle as keyof typeof ticketContext]);
    return { targets, context: contexts };
  }
  async function review(
    kind: 'quality-review' | 'scenario-gate',
    verdict = 'approve',
    independence: 'cross-agent' | 'reduced' = 'cross-agent',
  ) {
    const actualReviewer = ({ 'cross-agent': reviewer, reduced: host } as const)[independence];
    const pending = await startReviewJob({ cwd: root, kind, ...reviewPacket(kind) });
    const id = (pending.data as { review_id: string }).review_id;
    if (verdict === 'cancel') {
      cancelReviewJob(root, id);
      return id;
    }
    if (verdict === 'continue') {
      const { targets } = JSON.parse(
        readFileSync(join(root, '.safeword/state/reviews', `${id}.json`), 'utf8'),
      ) as { targets: string[] };
      completeReviewJob(
        root,
        id,
        createResult({
          state: 'action_required',
          data: {
            command: 'review run',
            status: 'continuation_required',
            author_agent: host,
            review_policy: 'prefer',
            independence: 'none',
            continuation: {
              tier: 'fresh-context',
              instructions: 'Review only the bounded files in this packet.',
              packet: {
                schema_version: 1,
                dispatch_id: 'fixture',
                kind,
                logical_files: targets.map(path => ({ path, content: 'reviewed\n' })),
              },
            },
            review_routes: [],
          },
        }),
      );
      return id;
    }
    completeReviewJob(
      root,
      id,
      createResult({
        state: verdict === 'approve' ? 'healthy' : 'action_required',
        data: {
          command: 'review run',
          status: verdict === 'approve' ? 'approved' : 'changes_requested',
          author_agent: host,
          actual_reviewer: actualReviewer,
          reviewer_model: 'fixture-model',
          independence,
          reviewer_output: {
            schema_version: 1,
            dispatch_id: 'fixture',
            reviewer_agent: actualReviewer,
            verdict,
            summary: 'Reviewed.',
            findings:
              verdict === 'approve' ? [] : [{ severity: 'error', message: 'Boundary missing.' }],
            evidence_records: { schema_version: 1, records: [] },
          },
        },
      }),
    );
    if (verdict === 'approve') {
      expect(reviewJobStatus(root, id).data).toMatchObject({ status: 'approved' });
      const phase = kind === 'scenario-gate' ? kind : 'define-behavior';
      appendFileSync(
        join(root, '.project/skill-invocations.log'),
        `now session ${formatReviewStamp(
          `AAA111-first:phase@${phase}`,
          undefined,
          'fixture-model',
          host,
          actualReviewer,
          independence,
          id,
        )}\n`,
      );
    }
    return id;
  }
  return { review, ticket, session };
}

it('permits repair of signed test evidence only when the accepted behavior is unchanged', async () => {
  const root = mkdtempSync(join(tmpdir(), 'safeword-evidence-repair-'));
  roots.push(root);
  vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', join(root, 'keys'));
  const { review, session, ticket } = setupReviewProject(root, 'relative', 'claude', true, true);
  const { scenarioHandoff } = await import('../../src/review/scenario-handoff.js');
  const act = (action: HandoffAction, text = '') =>
    scenarioHandoff(root, session('first'), action, text);
  const id = await review('scenario-gate');
  const scorer = join(root, 'src/scorer.ts');
  const reviewedScorer = readFileSync(scorer, 'utf8');
  writeFileSync(scorer, 'changed before the scenarios were accepted\n');
  expect(reviewJobStatus(root, id).data).toMatchObject({ status: 'stale' });
  writeFileSync(scorer, reviewedScorer);
  expect(scenarioEvidenceRepairFiles(root, id)).toEqual([]);
  expect(act('stop', act('prepare').question).status).toBe('presented');
  expect(act('reply', 'yes').status).toBe('accepted');
  const ticketFile = join(root, ticket);
  writeFileSync(ticketFile, readFileSync(ticketFile, 'utf8').replace('scenario-gate', 'implement'));
  expect(reviewJobStatus(root, id).data).toMatchObject({ status: 'approved' });
  expect(scenarioEvidenceRepairFiles(root, id)).toEqual([]);
  writeFileSync(scorer, 'updated scorer\n');
  writeFileSync(join(root, 'src/scores.sql'), 'SELECT 2;\n');
  expect(reviewJobStatus(root, id).data).toMatchObject({ status: 'approved' });
  // A newer review that asks for changes withholds the approval; only the repair remains.
  const objection = await review('scenario-gate', 'request_changes');
  const repairFiles = [join('tests', 'scorer.test.ts')];
  expect(scenarioEvidenceRepairFiles(root, id)).toEqual(repairFiles);
  // Exercise different packet and signed filesystem separators even on a POSIX runner.
  const packetPath = vi.spyOn(packet, 'toReviewPath');
  if (nodePath.sep === '/') packetPath.mockImplementation(nodePath.win32.normalize);
  try {
    expect(scenarioEvidenceRepairFiles(root, id)).toEqual(repairFiles);
  } finally {
    packetPath.mockRestore();
  }
  const ledgerContents = readFileSync(join(root, '.project/skill-invocations.log'), 'utf8');
  const admission = () =>
    phaseReviewAdmission({
      cwd: root,
      ticketDirectory: join(root, '.project/tickets/AAA111-first'),
      kind: 'scenario-gate',
      target: join(root, 'features/first.feature'),
      ledger: ledgerContents,
      label: 'Scenario',
    });
  expect(admission()).toEqual({ kind: 'not_admitted', repairFiles });
  writeFileSync(join(root, 'tests/scorer.test.ts'), 'repaired test\n');
  expect(scenarioEvidenceRepairFiles(root, id)).toEqual(repairFiles);
  expect(reviewJobStatus(root, id).data).toMatchObject({
    status: 'superseded',
    superseded_by: objection,
  });
  expect(scenarioEvidenceRepairFiles(root, '00000000-0000-4000-8000-000000000000')).toEqual([]);
  const implementing = readFileSync(ticketFile, 'utf8');
  writeFileSync(
    ticketFile,
    implementing.replace('scope: preserve approved behavior', 'scope: expand behavior'),
  );
  expect(reviewJobStatus(root, id).data).toMatchObject({ status: 'stale' });
  expect(admission()).toEqual({
    kind: 'not_admitted',
    repairFiles: [],
    retry: expect.stringContaining('--context tests/scorer.test.ts '),
  });
  expect(scenarioEvidenceRepairFiles(root, id)).toEqual([]);
  writeFileSync(ticketFile, implementing);
  rmSync(join(root, 'tests/scorer.test.ts'));
  expect(scenarioEvidenceRepairFiles(root, id)).toEqual([]);
  writeFileSync(join(root, 'tests/scorer.test.ts'), 'repaired test\n');
  expect(scenarioEvidenceRepairFiles(root, id)).toEqual(repairFiles);
  const feature = join(root, 'features/first.feature');
  const original = readFileSync(feature, 'utf8');
  writeFileSync(
    feature,
    `${original}  Scenario: Changed requirement\n    Then another result is shown\n`,
  );
  expect(reviewJobStatus(root, id).data).toMatchObject({ status: 'stale' });
  expect(scenarioEvidenceRepairFiles(root, id)).toEqual([]);
  writeFileSync(feature, original);
  const spec = join(root, ticket.replace('ticket.md', 'spec.md'));
  const originalSpec = readFileSync(spec, 'utf8');
  writeFileSync(spec, '# Changed scope\n');
  expect(reviewJobStatus(root, id).data).toMatchObject({ status: 'stale' });
  expect(scenarioEvidenceRepairFiles(root, id)).toEqual([]);
  writeFileSync(spec, originalSpec);
  for (const attached of ['docs/rules.md', 'features/related.feature']) {
    const document = join(root, attached);
    const reviewed = readFileSync(document, 'utf8');
    appendFileSync(document, 'Show the result twice.\n');
    expect(reviewJobStatus(root, id).data, attached).toMatchObject({ status: 'stale' });
    writeFileSync(document, reviewed);
  }
  const ledger = join(root, ticket.replace('ticket.md', 'test-definitions.md'));
  appendFileSync(ledger, '\nNew scenario requirement\n');
  expect(reviewJobStatus(root, id).data).toMatchObject({ status: 'stale' });
  expect(scenarioEvidenceRepairFiles(root, id)).toEqual([]);
});

it('requires the saved ledger and a fresh specialist even when a general review exists', async () => {
  const root = mkdtempSync(join(tmpdir(), 'safeword-missing-ledger-'));
  roots.push(root);
  vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', join(root, 'keys'));
  const { review, session } = setupReviewProject(root, 'relative', 'claude', false);
  const { scenarioHandoff } = await import('../../src/review/scenario-handoff.js');
  const prepare = () => scenarioHandoff(root, session('first'), 'prepare').status;
  await review('quality-review');
  expect(prepare()).toBe('review-needed');
  await review('scenario-gate');
  await review('quality-review');
  expect(prepare()).toBe('review-needed');
});

it('invalidates the pending question when a binding ledger check changes', async () => {
  const root = mkdtempSync(join(tmpdir(), 'safeword-ledger-repair-'));
  roots.push(root);
  vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', join(root, 'keys'));
  const { review, session, ticket } = setupReviewProject(root);
  const { scenarioHandoff } = await import('../../src/review/scenario-handoff.js');
  const act = (action: HandoffAction, text = '') =>
    scenarioHandoff(root, session('first'), action, text);
  await review('scenario-gate');
  expect(act('stop', act('prepare').question).status).toBe('presented');
  appendFileSync(
    join(root, ticket.replace('ticket.md', 'test-definitions.md')),
    'Check order on reload.\n',
  );
  expect(act('reply', 'yes').status).not.toBe('accepted');
  expect(act('prepare').status).toBe('review-needed');
  await review('scenario-gate', 'request_changes');
  expect(act('prepare').status).toBe('review-needed');
  await review('scenario-gate');
  expect(act('prepare').status).toBe('ready');
});

function progressFixture() {
  const directory = mkdtempSync(join(tmpdir(), 'safeword-reviewed-progress-'));
  const root = realpathSync(directory);
  const keyRoot = mkdtempSync(join(tmpdir(), 'safeword-review-keys-'));
  roots.push(root, keyRoot);
  vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', keyRoot);
  vi.stubEnv('XDG_STATE_HOME', keyRoot);
  initGitRepo(root);
  const { review, ticket, session } = setupReviewProject(root, 'relative', 'claude', true);
  writePlanningInventories(root);
  const file = join(root, ticket);
  const ticketBody = readFileSync(file, 'utf8');
  writeFileSync(
    file,
    ticketBody.replace(
      'type: feature',
      'type: feature\nproduct_plan_contract: v1\nphase_anchors:\n  - scenario-gate: features/first.feature',
    ),
  );
  appendFileSync(
    join(root, nodePath.dirname(ticket), 'spec.md'),
    [
      '',
      '## Product Bet',
      '',
      '- Expected outcome: Report the result.',
      '- Persona outcome inventory: Builder sees the result.',
      '- Known facts: One local run.',
      '- Assumptions: none',
      '- Unresolved product decisions: none',
      '- Success threshold: One report.',
      '- Project non-goals: Cloud execution.',
    ].join('\n'),
  );
  const ledger = join(root, nodePath.dirname(ticket), 'test-definitions.md');
  return { root, review, ticket, session, ledger, file };
}

it('keeps a reviewed refactor assessment and scenario activation together during implementation', async () => {
  const { root, review, file, ledger } = progressFixture();
  const feature = join(root, 'features/first.feature');
  const active = readFileSync(feature, 'utf8');
  writeFileSync(feature, `@wip\n${active}`);
  execFileSync('git', ['add', 'features/first.feature'], { cwd: root });
  execFileSync('git', ['commit', '--no-gpg-sign', '-qm', 'reviewed'], { cwd: root });
  appendFileSync(ledger, '### Scenario: Reviewed example\n- [ ] REFACTOR\n');
  const id = await review('scenario-gate');
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace('phase: scenario-gate', 'phase: implement'),
  );

  const status = () => reviewJobStatus(root, id).data;
  writeFileSync(feature, active);
  expect(status()).toMatchObject({ status: 'approved' });
  writeFileSync(
    ledger,
    readFileSync(ledger, 'utf8').replace('[ ] REFACTOR', '[x] REFACTOR skip: one expression'),
  );
  expect(status()).toMatchObject({ status: 'approved' });
  writeFileSync(feature, active.replace('is shown', 'is hidden'));
  expect(status()).toMatchObject({ status: 'stale' });
});

it('keeps scenario approval when a refactor needs no change', async () => {
  const { root, review, file, ledger } = progressFixture();
  const original = [
    '### Scenario: Reviewed example',
    '- [ ] GREEN',
    '- [ ] REFACTOR',
    '## Feature-level cross-scenario refactor',
    '- [ ] cross-scenario',
    '',
  ].join('\n');
  writeFileSync(ledger, original);
  const id = await review('scenario-gate');
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace('phase: scenario-gate', 'phase: implement'),
  );
  function check(content: string) {
    writeFileSync(ledger, content);
    return reviewJobStatus(root, id).data;
  }

  const assessed = original.replace('[ ] REFACTOR', '[x] REFACTOR skip: one expression');
  const complete = assessed.replace('[ ] cross-scenario', '[x] cross-scenario skip: no overlap');
  expect(check(assessed)).toMatchObject({ status: 'approved' });
  expect(check(complete)).toMatchObject({ status: 'approved' });
  for (const changed of [
    complete.replace('one expression', ''),
    complete.replace('no overlap', ''),
    complete.replace('[ ] GREEN', '[x] GREEN skip: no change'),
    complete.replace('Reviewed example', 'Different expectation'),
  ]) {
    expect(check(changed)).toMatchObject({ status: 'stale' });
  }
});

it.each([true, false])(
  'preserves only valid implementation progress without a native handoff (v1: %s)',
  async v1 => {
    const { root, review, ledger, file } = progressFixture();
    if (!v1) {
      writeFileSync(file, readFileSync(file, 'utf8').replace('product_plan_contract: v1\n', ''));
    }
    const commit = (name: string) => {
      execFileSync('git', ['commit', '--no-gpg-sign', '--allow-empty', '-qm', name], { cwd: root });
      return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
        cwd: root,
        encoding: 'utf8',
      }).trim();
    };
    const first = commit('first');
    const next = commit('next');
    appendFileSync(ledger, `### Scenario: Reviewed example\n- [x] RED ${first}\n- [ ] GREEN\n`);
    const id = await review('scenario-gate');
    const status = () => reviewJobStatus(root, id).data;
    const before = readFileSync(ledger, 'utf8');
    const progress = before.replace('- [ ] GREEN', () => `- [x] GREEN ${next}`);
    writeFileSync(ledger, progress);
    expect(status()).toMatchObject({ status: 'stale' });
    writeFileSync(
      file,
      appendWorkLogEntry(
        readFileSync(file, 'utf8').replace('phase: scenario-gate', 'phase: implement'),
        '- 2026-12-20T01:00:00Z Phase: plan-execution → implement',
      ),
    );
    expect(status()).toMatchObject({ status: 'approved' });
    const implementing = readFileSync(file, 'utf8');
    writeFileSync(file, implementing.replace('type: feature', 'type: feature\nscope: Other work'));
    expect(status()).toMatchObject({ status: 'stale' });
    writeFileSync(file, implementing);
    for (const changed of [
      progress.replace(first, () => next),
      progress.replace(next, 'invalid'),
      `${progress}Extra obligation\n`,
    ]) {
      writeFileSync(ledger, changed);
      expect(status()).toMatchObject({ status: 'stale' });
    }
  },
);

it.each([
  [false, false, false],
  [true, false, false],
  [false, true, false],
  [false, true, true],
])(
  'preserves signed scenario approval when recording progress (RED already recorded: %s, named: %s, CRLF: %s)',
  async (recorded, named, crlf) => {
    const { root, review, ticket, session, ledger, file } = progressFixture();
    appendFileSync(
      ledger,
      '### Scenario: Reviewed example\n\n- [ ] RED\n- [ ] GREEN\n- [ ] REFACTOR\n',
    );
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
    if (recorded) {
      git('commit', '--no-gpg-sign', '--allow-empty', '-qm', 'RED');
      const sha = git('rev-parse', '--short', 'HEAD');
      writeFileSync(
        ledger,
        readFileSync(ledger, 'utf8').replace('- [ ] RED', () => `- [x] RED ${sha}`),
      );
    }
    appendFileSync(ledger, '### Scenario: Another example\n\n- [ ] RED\n- [ ] GREEN\n');
    // A note that names the cleanup section is not the section itself.
    appendFileSync(ledger, '<!-- ## Feature-level cross-scenario refactor: later -->\n');
    if (named)
      writeFileSync(
        ledger,
        readFileSync(ledger, 'utf8').replace(
          '- [ ] RED',
          '- Named RED: `node test.js` must fail.\n- [ ] RED — node test.js',
        ),
      );
    if (crlf) writeFileSync(ledger, readFileSync(ledger, 'utf8').replaceAll('\n', '\r\n'));
    const original = readFileSync(ledger, 'utf8');
    const specialist = await review('scenario-gate');
    const { scenarioHandoff, nativeScenarioEvent } =
      await import('../../src/review/scenario-handoff.js');
    const act = (action: HandoffAction, text = '') =>
      scenarioHandoff(root, session('first'), action, text);
    expect(act('stop', act('prepare').question).status).toBe('presented');
    expect(act('reply', 'go').status).toBe('accepted');
    const accepted = () =>
      nativeScenarioEvent(
        root,
        { hook_event_name: 'ScenarioAcceptanceCheck', ticket_path: ticket },
        'claude',
      ).status;
    expectHookAllow(runScenarioPhaseGate(root, ticket));
    const expectStillAccepted = (content: string) => {
      writeFileSync(ledger, content);
      expect(reviewJobStatus(root, specialist).data).toMatchObject({ status: 'approved' });
      expect(accepted()).toBe('accepted');
      expectHookAllow(runScenarioPhaseGate(root, ticket));
    };
    let progress = original;
    const steps = ['RED', 'GREEN'];
    for (const step of steps) {
      git('commit', '--no-gpg-sign', '--allow-empty', '-qm', step);
      progress = progress.replace(
        named && step === 'RED' ? '- [ ] RED — node test.js' : `- [ ] ${step}`,
        () => `- [x] ${step} ${git('rev-parse', '--short', 'HEAD')}`,
      );
      expectStillAccepted(progress);
    }
    progress = progress.replace('- [ ] REFACTOR', '- [x] REFACTOR skip: nothing to restructure');
    expectStillAccepted(progress);
    const eol = crlf ? '\r\n' : '\n';
    for (const row of [
      '[ ] cross-scenario',
      `[x] cross-scenario ${git('rev-parse', '--short', 'HEAD')}`,
      '[x] cross-scenario skip: no shared cleanup',
    ])
      expectStillAccepted(
        [progress, '## Feature-level cross-scenario refactor', '', `- ${row}`, ''].join(eol),
      );
    const implementing = readFileSync(file, 'utf8').replace(
      'phase: scenario-gate',
      'phase: implement',
    );
    writeFileSync(file, implementing);
    writeFileSync(ledger, original);
    expect(reviewJobStatus(root, specialist).data).toMatchObject({ status: 'approved' });
    writeFileSync(ledger, progress);
    expect(reviewJobStatus(root, specialist).data).toMatchObject({ status: 'approved' });
    writeFileSync(file, implementing.replace('type: feature', 'type: feature\nscope: Other work'));
    expect(reviewJobStatus(root, specialist).data).toMatchObject({ status: 'stale' });
    writeFileSync(file, implementing);
    if (named) {
      writeFileSync(ledger, progress.replace('node test.js', 'node different.js'));
      expect(reviewJobStatus(root, specialist).data).toMatchObject({ status: 'stale' });
      writeFileSync(ledger, progress);
    }
    appendFileSync(ledger, 'Then a different result is expected\n');
    expect(accepted()).toBe('unbound');
    expect(reviewJobStatus(root, specialist).data).toMatchObject({ status: 'stale' });
  },
);

it.each([
  ['\n', ''],
  ['\r\n', ''],
  ['\n', '\n'],
  ['\r\n', '\r\n\r\n'],
  ['\n', 'Notes: '],
])(
  'keeps scenario approval when cleanup is recorded as the guide says (%j, ending %j)',
  async (eol, ending) => {
    const { root, review, ledger, file } = progressFixture();
    appendFileSync(
      ledger,
      '### Scenario: Reviewed example\n\n- [ ] RED\n- [ ] GREEN\n- [ ] REFACTOR\n',
    );
    const open = readFileSync(ledger, 'utf8').replaceAll('\n', () => eol) + ending;
    writeFileSync(ledger, open);
    const id = await review('scenario-gate');
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace('phase: scenario-gate', 'phase: implement'),
    );
    const status = (content: string) => {
      writeFileSync(ledger, content);
      return (reviewJobStatus(root, id).data as { status: string }).status;
    };
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
    git('commit', '--no-gpg-sign', '--allow-empty', '-qm', 'step');
    const sha = git('rev-parse', '--short', 'HEAD');
    const done = open
      .replace('[ ] RED', () => `[x] RED ${sha}`)
      .replace('[ ] GREEN', () => `[x] GREEN ${sha}`)
      .replace('[ ] REFACTOR', '[x] REFACTOR skip: nothing to restructure');
    expect(status(done)).toBe('approved');

    // The guide has the author add this section once every scenario is done.
    const cleanup = (row: string) =>
      [done, '## Feature-level cross-scenario refactor', '', `- ${row}`, ''].join(eol);
    expect(status(cleanup('[ ] cross-scenario'))).toBe('approved');
    expect(status(cleanup(`[x] cross-scenario ${sha}`))).toBe('approved');
    expect(status(cleanup('[x] cross-scenario skip: no shared cleanup'))).toBe('approved');

    // The template Safeword installs has a divider above the heading and a sentence above the row.
    const template = readFileSync(
      new URL('../../templates/doc-templates/test-definitions-feature.md', import.meta.url),
      'utf8',
    );
    const lastRow = '- [ ] REFACTOR\n';
    const section = template.slice(template.lastIndexOf(lastRow) + lastRow.length);
    const shipped = (row: string) =>
      [done, section.replace('[ ] cross-scenario', () => row).replaceAll('\n', () => eol)].join(
        eol,
      );
    expect(section).toMatch(/^\n---\n\n## Feature-level [\s\S]+At implement-exit/u);
    expect(status(shipped('[ ] cross-scenario'))).toBe('approved');
    expect(status(shipped(`[x] cross-scenario ${sha}`))).toBe('approved');
    expect(status(shipped('[x] cross-scenario skip: no shared cleanup'))).toBe('approved');

    // The checklist stays approved while the ticket is checked and closed.
    const implementing = readFileSync(file, 'utf8');
    for (const [phase, expected] of [
      ['verify', 'approved'],
      ['done', 'approved'],
      ['plan-execution', 'stale'],
    ] as const) {
      writeFileSync(
        file,
        implementing.replace('phase: implement', () => `phase: ${phase}`),
      );
      expect(status(done)).toBe(expected);
      expect(status(shipped('[x] cross-scenario skip: no shared cleanup'))).toBe(expected);
      expect(status(`${done}${eol}Extra obligation${eol}`)).toBe('stale');
    }
    writeFileSync(file, implementing);

    // Without a line break first, it joins the last line of text and is not a section.
    const joined = done + cleanup('[ ] cross-scenario').slice(done.length + eol.length);
    expect(status(joined)).toBe(ending === 'Notes: ' ? 'stale' : 'approved');

    // RED and GREEN still need a commit, and any other text is a change.
    for (const changed of [
      open.replace('[ ] RED', '[x] RED skip: not run'),
      open.replace('[ ] GREEN', '[x] GREEN skip: not run'),
      done.replace('skip: nothing to restructure', 'skip:'),
      done.replace('skip: nothing to restructure', '0000000'),
      cleanup('[x] cross-scenario skip:'),
      cleanup('[x] cross-scenario 0000000'),
      shipped('[ ] cross-scenario').replace('two or more', 'nine or more'),
      shipped('[ ] cross-scenario').replace('---', () => `---${eol}${eol}---`),
      shipped('[ ] cross-scenario').replace('---', '--- Extra'),
      shipped('[ ] cross-scenario').replace('- [ ]', () => `Extra obligation${eol}${eol}- [ ]`),
      `${cleanup('[ ] cross-scenario')}${eol}### Scenario: Unreviewed example${eol}`,
      `${cleanup('[ ] cross-scenario')}## Feature-level cross-scenario refactor${eol}Extra${eol}`,
    ])
      expect(status(changed)).toBe('stale');
  },
);

it('shows the reviewed scope and exclusions before asking to start planning', async () => {
  const root = mkdtempSync(join(tmpdir(), 'safeword-scope-question-'));
  roots.push(root);
  vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', join(root, 'keys'));
  const { ticket, review, session } = setupReviewProject(root);
  const file = join(root, ticket);
  writeFileSync(
    file,
    readFileSync(file, 'utf8').replace('type: feature', () =>
      [
        'type: feature',
        'scope: Failed local jobs can be retried once.',
        'out_of_scope:',
        '  - Cloud jobs',
        '  - Scheduled jobs',
      ].join('\n'),
    ),
  );
  appendFileSync(
    join(root, 'features/first.feature'),
    [
      '  Scenario: Second example',
      '  Scenario: Third example',
      '  Scenario: Fourth example',
      '  Scenario: Fifth example',
      '',
    ].join('\n'),
  );
  await review('scenario-gate');
  await review('quality-review');
  const { scenarioHandoff } = await import('../../src/review/scenario-handoff.js');
  const act = (action: HandoffAction, text = '') =>
    scenarioHandoff(root, session('first'), action, text);
  const question = act('prepare').question;
  expect(question).toBe(
    [
      'Failed local jobs can be retried once.',
      'Out of scope:\n- Cloud jobs\n- Scheduled jobs',
      '[Reviewed scenarios](features/first.feature)',
      'Approve these scenarios and start planning?',
    ].join('\n\n'),
  );
  expect(act('stop', question?.replace('- Cloud jobs\n', '')).status).toBe('ordinary');
  expect(act('reply', 'go').status).toBe('ordinary');
  const fresh = act('prepare').question;
  expect(act('stop', fresh).status).toBe('presented');
  expect(act('reply', 'go').status).toBe('accepted');
});

it.each(['relative', 'absolute', 'dot', 'symlink', 'target'])(
  'only accepts a presented current revision in its own ticket and session (%s context)',
  async contextStyle => {
    const created = mkdtempSync(join(tmpdir(), 'safeword-handoff-'));
    const temporary = realpathSync(created);
    const root = contextStyle === 'symlink' ? `${temporary}-alias` : temporary;
    if (contextStyle === 'symlink') symlinkSync(temporary, root, 'dir');
    roots.push(root);
    if (root !== temporary) roots.push(temporary);
    const keyRoot = mkdtempSync(join(tmpdir(), 'safeword-review-keys-'));
    roots.push(keyRoot);
    vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', keyRoot);
    vi.stubEnv('XDG_STATE_HOME', keyRoot);
    const { review, ticket, session } = setupReviewProject(root, contextStyle);
    const specialist = await review('scenario-gate');
    const { scenarioHandoff } = await import('../../src/review/scenario-handoff.js');
    const act = (action: HandoffAction, text = '', who = 'first') =>
      scenarioHandoff(root, session(who), action, text);
    const config = join(root, '.safeword/config.json');
    expect(act('prepare').status).toBe('ready');
    writeFileSync(config, JSON.stringify({ reviewGate: ['scenario-gate'] }));
    expect(act('prepare').question).toContain('Approve these scenarios and start planning?');
    writeFileSync(config, '{}');
    const reply = `Approve scenarios ${specialist}`;
    expect(act('prepare', '', 'second').status).toBe('review-needed');
    const prepared = act('prepare');
    expect(prepared.status).toBe('ready');
    expect(act('reply', reply).status).toBe('unbound');
    expect(act('prepare')).toEqual(prepared);
    expect(act('reply', 'Which boundary do we want?').status).toBe('ordinary');
    expect(act('prepare')).toEqual(prepared);
    const original = readFileSync(join(root, ticket), 'utf8');
    appendFileSync(join(root, ticket), 'A product decision changed.\n');
    expect(act('prepare').status).toBe('review-needed');
    writeFileSync(join(root, ticket), original);
    expect(act('prepare')).toEqual(prepared);
    expect(act('stop', prepared.question).status).toBe('presented');
    expect(act('reply', 'Can you explain the boundary?').status).toBe('ordinary');
    expect(act('prepare')).toEqual(prepared);
    expect(act('stop', prepared.question).status).toBe('presented');
    expect(act('reply', reply, 'second').status).toBe('unbound');
    updateSessionState(root, session('first'), state => {
      state.activeTicket = 'BBB222';
    });
    expect(act('reply', reply).status).toBe('unbound');
    updateSessionState(root, session('first'), state => {
      state.activeTicket = 'AAA111';
    });
    appendFileSync(join(root, ticket), 'Changed after presentation.\n');
    expect(act('reply', reply).status).toBe('unbound');
    writeFileSync(join(root, ticket), original);
    const write = durable.writeDurableFile;
    const interrupted = vi
      .spyOn(durable, 'writeDurableFile')
      .mockImplementation((file, content, options) => {
        if (
          file.endsWith('decision.json') &&
          JSON.parse(JSON.parse(String(content)).body).stage === 'accepted'
        )
          throw new Error('Interrupted after ticket rename');
        write(file, content, options);
      });
    try {
      expect(act('reply', reply).status).toBe('accepted');
    } finally {
      interrupted.mockRestore();
    }
    expect(act('prepare').status).toBe('accepted');
    expect(act('reply', reply).status).toBe('accepted');
    expect(act('prepare').status).toBe('accepted');
    expect(readFileSync(join(root, ticket), 'utf8').slice(original.length)).toContain(
      `Specialist ${specialist}.`,
    );
    expect(readFileSync(join(root, ticket), 'utf8').match(/Human decision:/g)).toHaveLength(1);
    expect(reviewJobStatus(root, specialist).data).toMatchObject({ status: 'approved' });
    const gate = runScenarioPhaseGate(root, ticket);
    expectHookAllow(gate);
    const key = createHash('sha256').update(ticket).digest('hex');
    const decision = join(root, '.safeword/state/scenario-handoff', key, 'decision.json');
    const signed = readFileSync(decision, 'utf8');
    const { nativeScenarioEvent } = await import('../../src/review/scenario-handoff.js');
    const checkAcceptance = () =>
      nativeScenarioEvent(
        root,
        { hook_event_name: 'ScenarioAcceptanceCheck', ticket_path: ticket },
        'claude',
      );
    expect(checkAcceptance().status).toBe('accepted');
    writeFileSync(decision, signed.replace('accepted', 'recording'));
    expect(checkAcceptance().status).toBe('unbound');
    expect(reviewJobStatus(root, specialist).data).toMatchObject({ status: 'stale' });
    expectHookDeny(runScenarioPhaseGate(root, ticket), 'no independent review stamp');
    writeFileSync(decision, signed);
    const feature = join(root, 'features/first.feature');
    const reviewedFeature = readFileSync(feature, 'utf8');
    appendFileSync(feature, '# Changed after acceptance\n');
    expect(checkAcceptance().status).toBe('unbound');
    expect(reviewJobStatus(root, specialist).data).toMatchObject({ status: 'stale' });
    writeFileSync(feature, reviewedFeature);
    appendFileSync(join(root, ticket), 'A later product decision changed.\n');
    expect(reviewJobStatus(root, specialist).data).toMatchObject({ status: 'stale' });
    await review('scenario-gate', 'request_changes');
    expect(act('prepare').status).toBe('review-needed');
  },
);

it('preserves a recorded decision across @wip removal without changing a pending decision', async () => {
  const root = mkdtempSync(join(tmpdir(), 'safeword-activation-'));
  roots.push(root);
  vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', join(root, 'keys'));
  const { review, ticket, session } = setupReviewProject(root);
  const file = join(root, 'features/first.feature');
  const active = readFileSync(file, 'utf8');
  const original = `@wip\n${active}`;
  writeFileSync(file, original);
  initGitRepo(root);
  execFileSync('git', ['add', 'features/first.feature'], { cwd: root });
  execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-qm', 'reviewed'], { cwd: root });
  const specialist = await review('scenario-gate');
  const { scenarioHandoff } = await import('../../src/review/scenario-handoff.js');
  const act = (action: HandoffAction, text = '') =>
    scenarioHandoff(root, session('first'), action, text);
  const approve = `Approve scenarios ${specialist}`;
  expect(act('stop', act('prepare').question).status).toBe('presented');
  writeFileSync(file, active);
  expect(act('reply', approve).status).toBe('unbound');
  writeFileSync(file, original);
  expect(act('stop', act('prepare').question).status).toBe('presented');
  expect(act('reply', approve).status).toBe('accepted');
  const logged = readFileSync(join(root, ticket), 'utf8');
  writeFileSync(file, active);
  expect(act('prepare').status).toBe('accepted');
  expect(reviewJobStatus(root, specialist).data).toMatchObject({ status: 'approved' });
  expect(readFileSync(join(root, ticket), 'utf8')).toBe(logged);
  writeFileSync(file, `@live\n${active}`);
  expect(act('prepare').status).toBe('review-needed');
  expect(reviewJobStatus(root, specialist).data).toMatchObject({ status: 'stale' });
});

it('keeps the accepted scenarios when recording test progress and activating them together', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'safeword-activate-progress-'));
  const root = realpathSync(directory);
  roots.push(root);
  vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', join(root, 'keys'));
  const { review, ticket, session } = setupReviewProject(root);
  const feature = join(root, 'features/first.feature');
  const ledger = join(root, nodePath.dirname(ticket), 'test-definitions.md');
  const active = readFileSync(feature, 'utf8');
  writeFileSync(feature, `@wip\n${active}`);
  appendFileSync(ledger, '### Scenario: Reviewed example\n\n- [ ] RED\n');
  initGitRepo(root);
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  git('add', 'features/first.feature');
  git('commit', '--no-gpg-sign', '-qm', 'reviewed');
  const specialist = await review('scenario-gate');
  const { scenarioHandoff } = await import('../../src/review/scenario-handoff.js');
  const act = (action: HandoffAction, text = '') =>
    scenarioHandoff(root, session('first'), action, text);
  expect(act('stop', act('prepare').question).status).toBe('presented');
  expect(act('reply', 'go').status).toBe('accepted');

  git('commit', '--no-gpg-sign', '--allow-empty', '-qm', 'RED');
  const sha = git('rev-parse', '--short', 'HEAD');
  writeFileSync(
    ledger,
    readFileSync(ledger, 'utf8').replace('[ ] RED', () => `[x] RED ${sha}`),
  );
  writeFileSync(feature, active);
  expect(act('prepare').status).toBe('accepted');
  expect(reviewJobStatus(root, specialist).data).toMatchObject({ status: 'approved' });
  writeFileSync(feature, active.replace('is shown', 'is hidden'));
  expect(act('prepare').status).toBe('review-needed');
  expect(reviewJobStatus(root, specialist).data).toMatchObject({ status: 'stale' });
});

async function interruptApproval(interruption: string) {
  const root = mkdtempSync(join(tmpdir(), 'safeword-approval-recovery-'));
  roots.push(root);
  vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', join(root, 'keys'));
  const { review, ticket } = setupReviewProject(root);
  const specialist = await review('scenario-gate');
  const { nativeScenarioEvent } = await import('../../src/review/scenario-handoff.js');
  const event = (fields: Parameters<typeof nativeScenarioEvent>[1]) =>
    nativeScenarioEvent(root, { session_id: 'first', ...fields }, 'claude');
  const check = () => event({ hook_event_name: 'ScenarioAcceptanceCheck', ticket_path: ticket });
  const status = () =>
    event({
      hook_event_name: 'PostToolUse',
      tool_input: { command: `safeword review status ${specialist}` },
    });
  const show = () => {
    const result = status();
    expect(result.status).toBe('ready');
    const question = result.context?.split('End with this exact block:\n\n', 2)[1];
    expect(event({ hook_event_name: 'Stop', last_assistant_message: question }).status).toBe(
      'presented',
    );
  };
  const answer = () => event({ hook_event_name: 'UserPromptSubmit', prompt: 'yes' });
  show();
  const write = durable.writeDurableFile;
  let restoreRecord: (() => void) | undefined;
  const fault = vi.spyOn(durable, 'writeDurableFile').mockImplementation((file, bytes, options) => {
    if (file.includes('scenario-handoff')) {
      if (interruption === 'pending write') throw new Error('pending state is read-only');
      if (interruption === 'after pending rename') {
        write(file, bytes, options);
        throw new Error('sync failed after rename');
      }
    }
    if (interruption === 'before ticket write' && file === join(root, ticket))
      throw new Error('ticket write failed');
    if (
      file.endsWith('decision.json') &&
      JSON.parse(JSON.parse(String(bytes)).body).stage === 'accepted'
    ) {
      if (interruption === 'after ticket write') throw new Error('final write failed');
      if (interruption === 'unreadable decision') {
        write(file, 'unreadable', options);
        restoreRecord = () => {
          write(file, bytes, options);
        };
        return;
      }
    }
    write(file, bytes, options);
  });
  let result;
  try {
    result = answer();
  } finally {
    fault.mockRestore();
  }
  const contents = () => readFileSync(join(root, ticket), 'utf8');
  return { result, contents, check, status, restoreRecord, event, answer };
}

it.each(['before ticket write', 'after ticket write', 'unreadable decision'])(
  'rechecks the actual approval after an interruption: %s',
  async interruption => {
    const { result, contents, check, status, restoreRecord } =
      await interruptApproval(interruption);
    const saved = contents();
    expect(saved.split('Human decision:').length - 1).toBe(
      interruption === 'before ticket write' ? 0 : 1,
    );
    if (interruption === 'before ticket write') {
      expect(result.context).toContain("couldn't save");
      expect(result.context).toContain('Approve these scenarios and start planning?');
      expect(check().status).toBe('unbound');
      return;
    }
    if (interruption === 'unreadable decision') {
      expect(result.context).toContain("couldn't verify");
      expect(check().status).toBe('unbound');
      expect(status().status).toBe('verification-needed');
      restoreRecord?.();
    } else {
      expect(result.status).toBe('accepted');
      expect(result.context).toContain('Confirm which reviewed behavior');
      expect(result.context).toContain('what was explicitly excluded');
    }
    expect(status().status).toBe('accepted');
    expect(check().status).toBe('accepted');
    expect(contents()).toBe(saved);
  },
);

it('reports a paused approval when consuming the pending reply fails', async () => {
  const { result, contents, check, answer } = await interruptApproval('pending write');
  expect(result.status).toBe('verification-needed');
  expect(result.context).toContain('Planning is paused');
  expect(contents()).not.toContain('Human decision:');
  expect(check().status).toBe('unbound');
  expect(answer().status).toBe('accepted');
  expect(contents().match(/Human decision:/g)).toHaveLength(1);
});

it('reports the hold if the pending rename succeeds before a sync error', async () => {
  const { result, contents, check, status, answer } =
    await interruptApproval('after pending rename');
  expect(result.status).toBe('verification-needed');
  expect(result.context).toContain('Planning is paused');
  expect(answer().status).toBe('ordinary');
  expect(contents()).not.toContain('Human decision:');
  expect(check().status).toBe('unbound');
  expect(status().status).toBe('ready');
});

it('accepts one fresh answer after restoring ticket writes', async () => {
  const { result, contents, check, status, event, answer } =
    await interruptApproval('before ticket write');
  expect(contents()).not.toContain('Human decision:');
  expect(check().status).toBe('unbound');
  const retry = result.context?.split('End with this exact block:\n\n', 2)[1];
  expect(retry).toContain("couldn't save");
  expect(event({ hook_event_name: 'Stop', last_assistant_message: retry }).status).toBe(
    'presented',
  );
  expect(answer().status).toBe('accepted');
  expect(status().status).toBe('accepted');
  expect(check().status).toBe('accepted');
  expect(contents().match(/Human decision:/g)).toHaveLength(1);
});

it.each(['yes', 'different review', 'matching review'])(
  'checks the reply to an older request: %s',
  async reply => {
    const root = mkdtempSync(join(tmpdir(), 'safeword-legacy-presentation-'));
    const keyRoot = mkdtempSync(join(tmpdir(), 'safeword-review-keys-'));
    roots.push(root, keyRoot);
    vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', keyRoot);
    vi.stubEnv('XDG_STATE_HOME', keyRoot);
    const { review, ticket, session } = setupReviewProject(root);
    const specialist = await review('scenario-gate');
    const general = await review('quality-review');
    const { scenarioHandoff } = await import('../../src/review/scenario-handoff.js');
    const act = (action: HandoffAction, text = '') =>
      scenarioHandoff(root, session('first'), action, text);
    const { question } = act('prepare');
    expect(act('stop', question).status).toBe('presented');
    // A request presented by the original writer has no direct-reply field.
    const ticketHash = createHash('sha256').update(ticket).digest('hex');
    const ownerHash = createHash('sha256')
      .update(JSON.stringify(['claude', session('first').sessionKey]))
      .digest('hex');
    const pendingFile = join(
      root,
      '.safeword/state/scenario-handoff',
      ticketHash,
      `${ownerHash}.json`,
    );
    const pending = JSON.parse(JSON.parse(readFileSync(pendingFile, 'utf8')).body);
    delete pending.directReply;
    const body = JSON.stringify(pending);
    writeFileSync(pendingFile, JSON.stringify({ body, tag: scenarioDecisionTag(root, body) }));
    const matching = reply === 'matching review';
    const phrase = matching ? specialist : general;
    const result = act('reply', reply === 'yes' ? 'yes' : `Approve scenarios ${phrase}`);
    const refusal = reply === 'yes' ? 'ordinary' : 'unbound';
    expect(result.status).toBe(matching ? 'accepted' : refusal);
    const entries = readFileSync(join(root, ticket), 'utf8').split('Human decision:').length - 1;
    expect(entries).toBe(matching ? 1 : 0);
    const gate = runScenarioPhaseGate(root, ticket);
    if (matching) expectHookAllow(gate);
    else expectHookDeny(gate, 'acceptance');
  },
);

async function reviewedChat(host: 'claude' | 'codex') {
  const root = mkdtempSync(join(tmpdir(), 'safeword-direct-reply-'));
  roots.push(root);
  vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', join(root, 'keys'));
  const { review, ticket, session } = setupReviewProject(root, 'relative', host);
  updateSessionState(root, session('second'), state => {
    state.activeTicket = 'AAA111';
  });
  const specialist = await review('scenario-gate');
  const { nativeScenarioEvent } = await import('../../src/review/scenario-handoff.js');
  const event = (fields: Parameters<typeof nativeScenarioEvent>[1], owner = 'first') =>
    nativeScenarioEvent(root, { session_id: owner, ...fields }, host);
  const readyContext = () => {
    const result = event({
      hook_event_name: 'PostToolUse',
      tool_input:
        host === 'codex'
          ? { cmd: `safeword review status ${specialist}` }
          : { command: `safeword review status ${specialist}` },
    });
    expect(result.status).toBe('ready');
    return result.context;
  };
  const present = () => {
    const question = readyContext()?.split('End with this exact block:\n\n', 2)[1];
    if (!question) throw new Error('Missing reviewed scenario question');
    return question;
  };
  const stop = (message: string) =>
    event({ hook_event_name: 'Stop', last_assistant_message: message });
  const submit = (prompt: string, owner?: string) =>
    event({ hook_event_name: 'UserPromptSubmit', prompt }, owner);
  const count = () => readFileSync(join(root, ticket), 'utf8').split('Human decision:').length - 1;
  const admission = () =>
    event({ hook_event_name: 'ScenarioAcceptanceCheck', ticket_path: ticket }).status;
  return { root, readyContext, present, stop, submit, count, admission };
}

describe.each(['claude', 'codex'] as const)('%s handoff', host => {
  it('keeps review context separate so a direct yes approves only the standalone brief', async () => {
    const { readyContext, present, stop, submit, count, admission } = await reviewedChat(host);
    const summary = 'A dry run lists files without writing them. Review found no blockers.';
    for (const prefix of [summary, 'Open the review report?']) {
      stop(`${prefix}\n\n${present()}`);
      submit('yes');
      expect(count()).toBe(0);
      expect(admission()).toBe('unbound');
    }

    const [instructions, brief] = (readyContext() ?? '').split('End with this exact block:\n\n', 2);
    // Progress updates do not end the turn. Only the final message reaches Stop.
    stop(brief ?? '');
    expect(submit('yes').status).toBe('accepted');
    expect(count()).toBe(1);
    expect(admission()).toBe('accepted');
    expect(instructions).toMatch(/separate progress update/iu);
    expect(instructions).toMatch(/only the supplied message as your entire final reply/iu);
  });

  it.each(['presentation', 'through reply', 'after reply rename'])(
    'holds a short reply when the presentation write fails during %s',
    async duration => {
      const { present, stop, submit, count, admission } = await reviewedChat(host);
      const question = present();
      const write = durable.writeDurableFile;
      const fault = vi
        .spyOn(durable, 'writeDurableFile')
        .mockImplementation((file, bytes, options) => {
          if (
            file.includes('scenario-handoff') &&
            (duration === 'through reply' ||
              JSON.parse(JSON.parse(String(bytes)).body).stage === 'presented')
          )
            throw new Error('cannot save presentation');
          write(file, bytes, options);
          if (duration === 'after reply rename' && file.includes('scenario-handoff'))
            throw new Error('sync failed after rename');
        });
      try {
        stop(question);
        if (duration === 'presentation') fault.mockRestore();
        const answer = submit('yes');
        expect(answer.status).toBe('verification-needed');
        expect(answer.context).toContain('Planning is paused');
      } finally {
        fault.mockRestore();
      }
      expect(count()).toBe(0);
      expect(admission()).toBe('unbound');
      stop(present());
      expect(submit('yes').status).toBe('accepted');
      expect(count()).toBe(1);
      expect(admission()).toBe('accepted');
    },
  );

  it('rejects a quoted approval question', async () => {
    const { present, stop, submit, count, admission } = await reviewedChat(host);
    for (const answer of ['yes', 'GO!', 'do it', 'approved', 'Approve.']) {
      stop(`Previously asked:\n${present()}`);
      submit(answer);
      expect(count()).toBe(0);
      expect(admission()).toBe('unbound');
    }
  });

  it.each(['intervening question', 'conditional answer', 'changed file', 'another chat'])(
    'rejects the short answer when %s',
    async condition => {
      const { root, present, stop, submit, count, admission } = await reviewedChat(host);
      const feature = join(root, 'features/first.feature');
      const reviewed = readFileSync(feature, 'utf8');
      function showQuestion() {
        const question = present();
        stop(question);
        switch (condition) {
          case 'intervening question': {
            stop('Open the review report?');
            break;
          }
          case 'conditional answer': {
            submit('yes, but change the examples');
            break;
          }
          case 'changed file': {
            appendFileSync(feature, '# changed after presentation\n');
            break;
          }
        }
      }
      for (const answer of ['yes', 'GO!', 'do it', 'approved', 'Approve.']) {
        showQuestion();
        submit(answer, condition === 'another chat' ? 'second' : 'first');
        expect(count()).toBe(0);
        expect(admission()).toBe('unbound');
        if (condition === 'another chat') submit('please wait');
        else if (condition === 'changed file') {
          writeFileSync(feature, reviewed);
          submit(answer);
          expect(count()).toBe(0);
          expect(admission()).toBe('unbound');
        }
      }
    },
  );

  it.each(['yes', 'GO!', 'do it', 'approved', 'Approve.'])(
    'accepts "%s" only as the direct answer to the reviewed question',
    async answer => {
      const { present, stop, submit, count, admission } = await reviewedChat(host);
      stop(present());
      submit(answer, 'second');
      expect(count()).toBe(0);
      expect(submit(answer).status).toBe('accepted');
      submit(answer);
      expect(count()).toBe(1);
      expect(admission()).toBe('accepted');
    },
  );
});

it('records one decision when two chats each present the same reviewed revision', async () => {
  const root = mkdtempSync(join(tmpdir(), 'safeword-two-presentations-'));
  const keyRoot = mkdtempSync(join(tmpdir(), 'safeword-review-keys-'));
  roots.push(root, keyRoot);
  vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', keyRoot);
  vi.stubEnv('XDG_STATE_HOME', keyRoot);
  const { review, ticket, session } = setupReviewProject(root);
  updateSessionState(root, session('second'), state => {
    state.activeTicket = 'AAA111';
  });
  await review('scenario-gate');
  const { scenarioHandoff } = await import('../../src/review/scenario-handoff.js');
  for (const owner of ['first', 'second']) {
    const identity = session(owner);
    const { question } = scenarioHandoff(root, identity, 'prepare');
    expect(scenarioHandoff(root, identity, 'stop', question).status).toBe('presented');
  }
  expect(scenarioHandoff(root, session('first'), 'reply', 'yes').status).toBe('accepted');
  const accepted = readFileSync(join(root, ticket), 'utf8');
  expect(accepted.match(/Human decision:/g)).toHaveLength(1);
  expect(scenarioHandoff(root, session('second'), 'reply', 'yes').status).toBe('accepted');
  expect(readFileSync(join(root, ticket), 'utf8')).toBe(accepted);
  expectHookAllow(runScenarioPhaseGate(root, ticket));
});

it('withholds a stale stamped final status while other review polls and product questions pass', async () => {
  const root = mkdtempSync(join(tmpdir(), 'safeword-final-signoff-'));
  roots.push(root);
  vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', join(root, 'keys'));
  const { review, ticket } = setupReviewProject(root);
  const { nativeScenarioEvent } = await import('../../src/review/scenario-handoff.js');
  const shell = (command: string, hookEvent = 'PostToolUse') =>
    nativeScenarioEvent(
      root,
      {
        session_id: 'first',
        hook_event_name: hookEvent,
        tool_name: 'Bash',
        tool_input: { command },
      },
      'claude',
    );
  const status = (id: string) => `safeword review status ${id} --json`;
  const poll = (id: string, hookEvent = 'PostToolUse') => shell(status(id), hookEvent);
  const general = await review('quality-review');
  expect(poll(general).status).toBe('review-needed');
  const specialist = await review('scenario-gate');
  expect(poll(specialist, 'PreToolUse')).toEqual({});
  expect(poll(specialist).status).toBe('ready');
  appendFileSync(join(root, ticket), 'Edited after stamping.\n');
  expect(shell(`cd . && echo "${status(specialist)}"`, 'PreToolUse')).toEqual({});
  expect(shell(`cd . && ${status(specialist)}`, 'PreToolUse').status).toBe('withheld');
  expect(shell(`${status(general)} && ${status(specialist)}`).status).toBe('withheld');
  expect(poll(specialist, 'PreToolUse').status).toBe('withheld');
  expect(poll(specialist).status).toBe('withheld');
  expect(poll(general).status).toBe('review-needed');
  expect(
    nativeScenarioEvent(
      root,
      {
        session_id: 'first',
        hook_event_name: 'UserPromptSubmit',
        prompt: 'Use the local weekday.',
      },
      'claude',
    ).status,
  ).toBe('ordinary');
});

it('opens scenario approval however the status check was launched', async () => {
  const root = mkdtempSync(join(tmpdir(), 'safeword-status-launchers-'));
  roots.push(root);
  vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', join(root, 'keys'));
  const { review } = setupReviewProject(root);
  const { nativeScenarioEvent } = await import('../../src/review/scenario-handoff.js');
  const id = await review('scenario-gate');
  const status = (command: string) =>
    nativeScenarioEvent(
      root,
      {
        session_id: 'first',
        hook_event_name: 'PostToolUse',
        tool_name: 'Bash',
        tool_input: { command },
      },
      'claude',
    ).status;

  expect(status(`echo safeword review status ${id}`)).toBeUndefined();
  for (const launcher of [
    'safeword',
    'npx safeword',
    'pnpm exec safeword',
    // An npm-installed Bun is named bun.exe, and Safeword prints this command itself.
    '/usr/local/lib/node_modules/bun/bin/bun.exe /plugin/runtime/cli.js',
  ])
    expect(status(`${launcher} review status ${id} 2>&1 | tail -3`), launcher).toBe('ready');
});

it.each(['claude', 'codex'] as const)(
  'tells %s to review scenarios again after its own fallback review, then records approval',
  async host => {
    const root = mkdtempSync(join(tmpdir(), 'safeword-fallback-signoff-'));
    roots.push(root);
    vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', join(root, 'keys'));
    const { review, session, ticket } = setupReviewProject(root, 'relative', host);
    const { nativeScenarioEvent, scenarioHandoff } =
      await import('../../src/review/scenario-handoff.js');
    const act = (action: HandoffAction, text = '') =>
      scenarioHandoff(root, session('first'), action, text);
    const poll = (id: string, hookEvent: string) =>
      nativeScenarioEvent(
        root,
        {
          session_id: 'first',
          hook_event_name: hookEvent,
          tool_name: 'Bash',
          tool_input: { command: `safeword review status ${id} --json` },
        },
        host,
      );

    const fallback = await review('scenario-gate', 'approve', 'reduced');

    const result = reviewJobStatus(root, fallback);
    expect(result).toMatchObject({
      state: 'action_required',
      data: { status: 'approved', independence: 'reduced' },
      findings: [{ code: 'SCENARIO_INDEPENDENT_REVIEW_REQUIRED' }],
    });
    expect(result.nextActions).toEqual([
      expect.objectContaining({
        command: expect.stringMatching(/review run scenario-gate .*features\/first\.feature/u),
      }),
    ]);
    // The status call carries that instruction, so the hook must let it through.
    expect(poll(fallback, 'PreToolUse')).toEqual({});
    expect(poll(fallback, 'PostToolUse').status).toBe('review-needed');

    const independent = await review('scenario-gate');

    expect(reviewJobStatus(root, independent)).toMatchObject({ state: 'healthy', findings: [] });
    expect(act('stop', act('prepare').question).status).toBe('presented');
    expect(act('reply', 'yes').status).toBe('accepted');

    // Later phases accept a fallback review of repaired scenarios.
    writeFileSync(
      join(root, ticket),
      readFileSync(join(root, ticket), 'utf8').replace('phase: scenario-gate', 'phase: implement'),
    );
    const later = await review('scenario-gate', 'approve', 'reduced');
    expect(reviewJobStatus(root, later)).toMatchObject({ state: 'healthy', findings: [] });
  },
);

it('leaves a fallback scenario review alone when the project turned that check off', async () => {
  const root = mkdtempSync(join(tmpdir(), 'safeword-fallback-optout-'));
  roots.push(root);
  vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', join(root, 'keys'));
  const { review } = setupReviewProject(root);
  mkdirSync(join(root, '.safeword'), { recursive: true });
  writeFileSync(join(root, '.safeword/config.json'), JSON.stringify({ reviewGate: ['intake'] }));

  const fallback = await review('scenario-gate', 'approve', 'reduced');

  expect(reviewJobStatus(root, fallback)).toMatchObject({ state: 'healthy', findings: [] });
});

it('defers a launch-checkout reminder while Claude presents approval in a linked worktree', async () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'safeword-handoff-worktree-'));
  roots.push(sandbox);
  const launch = join(sandbox, 'launch');
  const active = join(sandbox, 'active');
  mkdirSync(launch);
  initGitRepo(launch);
  execFileSync('git', ['-c', 'commit.gpgSign=false', 'commit', '--allow-empty', '-m', 'fixture'], {
    cwd: launch,
  });
  execFileSync('git', ['worktree', 'add', '--quiet', '--detach', active], { cwd: launch });
  for (const project of [launch, active]) {
    mkdirSync(join(project, '.safeword'));
    writeFileSync(join(project, '.safeword/enrolled'), '');
  }
  writeFileSync(
    join(launch, '.safeword/config.json'),
    JSON.stringify({ selfReport: { file: true } }),
  );

  vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', join(sandbox, 'state'));
  vi.stubEnv('XDG_STATE_HOME', join(sandbox, 'state'));
  const { review, ticket } = setupReviewProject(active);
  const specialist = await review('scenario-gate');
  spoolDrafts(launch, 'first', [retroDraft('retro:aaaaaaaaaaaa', 'Launch feedback')]);
  const attempts = spoolSiblingPath(launch, 'first', '.filing-attempts');

  const hooks = nodePath.join(candidatePlugin, 'runtime/hooks');
  function hook(script: string, fields: Record<string, unknown>): string {
    return execFileSync('bun', [join(hooks, script)], {
      cwd: launch,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: launch,
        SAFEWORD_PLUGIN_CLI: join(hooks, '../cli.js'),
      },
      input: JSON.stringify({ ...fields, cwd: active, session_id: 'first' }),
      encoding: 'utf8',
    }).trim();
  }
  const status = () =>
    JSON.parse(
      hook('scenario-handoff.ts', {
        hook_event_name: 'PostToolUse',
        tool_input: { command: `safeword review status ${specialist}` },
      }),
    ).hookSpecificOutput.additionalContext as string;
  const prepared = status();
  const brief = prepared.split('End with this exact block:\n\n', 2)[1] ?? '';
  const reply = `Approve scenarios ${specialist}`;
  expect(brief).toContain('Approve these scenarios and start planning?');
  const stop = (message: string) =>
    hook('stop-retro-filing.ts', {
      hook_event_name: 'Stop',
      last_assistant_message: message,
    });
  expect(stop(brief)).toBe('');
  expect(existsSync(attempts)).toBe(false);
  expect(status()).toContain('already presented');
  expect(
    hook('scenario-handoff.ts', { hook_event_name: 'UserPromptSubmit', prompt: reply }),
  ).toContain('already accepted');
  expect(readFileSync(join(active, ticket), 'utf8').match(/Human decision:/g)).toHaveLength(1);
  expect(status()).toContain('already accepted');

  const reminder = JSON.parse(stop('Approval recorded.'));
  expect(reminder.decision).toBe('block');
  expect(reminder.reason).toContain(join(launch, '.safeword/retro-drafts'));
  expect(JSON.parse(readFileSync(attempts, 'utf8')).attempts).toBe(1);
});

it('admits planning only from the newest finished scenario review', async () => {
  const root = mkdtempSync(join(tmpdir(), 'safeword-newest-admission-'));
  roots.push(root);
  vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', join(root, 'keys'));
  const { review } = setupReviewProject(root);
  const admission = () =>
    phaseReviewAdmission({
      cwd: root,
      ticketDirectory: join(root, '.project/tickets/AAA111-first'),
      kind: 'scenario-gate',
      target: join(root, 'features/first.feature'),
      ledger: readFileSync(join(root, '.project/skill-invocations.log'), 'utf8'),
      label: 'Scenario',
    });
  await review('scenario-gate');
  expect(admission().kind).toBe('admitted');

  await review('scenario-gate', 'request_changes');

  expect(admission().kind).not.toBe('admitted');
});

it('lets a newer scenario objection overturn an approval the builder already accepted', async () => {
  const root = mkdtempSync(join(tmpdir(), 'safeword-accepted-superseded-'));
  roots.push(root);
  vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', join(root, 'keys'));
  const { review, session } = setupReviewProject(root);
  const { scenarioHandoff } = await import('../../src/review/scenario-handoff.js');
  const act = (action: HandoffAction, text = '') =>
    scenarioHandoff(root, session('first'), action, text);
  const approval = await review('scenario-gate');
  expect(act('stop', act('prepare').question).status).toBe('presented');
  expect(act('reply', 'yes').status).toBe('accepted');
  expect(reviewJobStatus(root, approval).data).toMatchObject({ status: 'approved' });

  const objection = await review('scenario-gate', 'request_changes');

  expect(reviewJobStatus(root, approval).data).toMatchObject({
    status: 'superseded',
    superseded_by: objection,
  });
});

it.each([
  ['accepted', 'is cancelled', 'cancel'],
  ['accepted', 'waits on a host continuation', 'continue'],
  ['unbound', 'requests changes', 'request_changes'],
])(
  'reads an accepted sign-off as %s when a newer scenario review %s',
  async (expected, _, outcome) => {
    const root = mkdtempSync(join(tmpdir(), 'safeword-accepted-undecided-'));
    roots.push(root);
    vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', join(root, 'keys'));
    const { review, session, ticket } = setupReviewProject(root);
    const { nativeScenarioEvent, scenarioHandoff } =
      await import('../../src/review/scenario-handoff.js');
    const act = (action: HandoffAction, text = '') =>
      scenarioHandoff(root, session('first'), action, text);
    const acceptance = () =>
      nativeScenarioEvent(
        root,
        { session_id: 'first', hook_event_name: 'ScenarioAcceptanceCheck', ticket_path: ticket },
        'claude',
      ).status;
    await review('scenario-gate');
    expect(act('stop', act('prepare').question).status).toBe('presented');
    expect(act('reply', 'yes').status).toBe('accepted');
    expect(acceptance()).toBe('accepted');

    await review('scenario-gate', outcome);

    expect(acceptance()).toBe(expected);
  },
);

it.each([
  ['was cancelled', 'cancel'],
  ['waits on a host continuation', 'continue'],
])('offers sign-off on the newest approval when a newer scenario review %s', async (_, outcome) => {
  const root = mkdtempSync(join(tmpdir(), 'safeword-undecided-signoff-'));
  roots.push(root);
  vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', join(root, 'keys'));
  const { review } = setupReviewProject(root);
  const { nativeScenarioEvent } = await import('../../src/review/scenario-handoff.js');
  const poll = (id: string) =>
    nativeScenarioEvent(
      root,
      {
        session_id: 'first',
        hook_event_name: 'PostToolUse',
        tool_name: 'Bash',
        tool_input: { command: `safeword review status ${id} --json` },
      },
      'claude',
    );
  await review('quality-review');
  const approval = await review('scenario-gate');
  expect(poll(approval).status).toBe('ready');

  await review('scenario-gate', outcome);

  expect(poll(approval).status).toBe('ready');
});

it('blocks planning until the reviewed scenarios are accepted', async () => {
  const created = mkdtempSync(join(tmpdir(), 'safeword-no-acceptance-'));
  const root = realpathSync(created);
  const keyRoot = mkdtempSync(join(tmpdir(), 'safeword-review-keys-'));
  roots.push(root, keyRoot);
  vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', keyRoot);
  vi.stubEnv('XDG_STATE_HOME', keyRoot);
  const { review, ticket } = setupReviewProject(root);
  await review('scenario-gate');
  expectHookDeny(runScenarioPhaseGate(root, ticket), 'acceptance');
});

it('blocks Codex planning without a recorded acceptance', async () => {
  const created = mkdtempSync(join(tmpdir(), 'safeword-codex-no-acceptance-'));
  const root = realpathSync(created);
  const keyRoot = mkdtempSync(join(tmpdir(), 'safeword-review-keys-'));
  roots.push(root, keyRoot);
  vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', keyRoot);
  vi.stubEnv('XDG_STATE_HOME', keyRoot);
  vi.stubEnv('SAFEWORD_AGENT_RUNTIME', 'codex');
  const { review, ticket } = setupReviewProject(root);
  await review('scenario-gate');
  expectHookDeny(runScenarioPhaseGate(root, ticket), 'acceptance');
});

it.each(['cursor', 'grok', 'opencode'])(
  'preserves the existing %s phase exit until native handoff is available',
  async runtime => {
    const created = mkdtempSync(join(tmpdir(), 'safeword-host-compat-'));
    const root = realpathSync(created);
    const keyRoot = mkdtempSync(join(tmpdir(), 'safeword-review-keys-'));
    roots.push(root, keyRoot);
    vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', keyRoot);
    vi.stubEnv('XDG_STATE_HOME', keyRoot);
    vi.stubEnv('SAFEWORD_AGENT_RUNTIME', runtime);
    const { review, ticket } = setupReviewProject(root);
    await review('scenario-gate');
    await review('quality-review');
    expectHookAllow(runScenarioPhaseGate(root, ticket));
  },
);

it('preserves the scenario review gate opt-out', () => {
  const created = mkdtempSync(join(tmpdir(), 'safeword-acceptance-optout-'));
  const root = realpathSync(created);
  roots.push(root);
  const { ticket } = setupReviewProject(root);
  mkdirSync(join(root, '.safeword'), { recursive: true });
  writeFileSync(join(root, '.safeword/config.json'), JSON.stringify({ reviewGate: false }));
  expectHookAllow(runScenarioPhaseGate(root, ticket));
});

it('preserves an explicit skip of the scenario and general reviews', () => {
  const created = mkdtempSync(join(tmpdir(), 'safeword-acceptance-skip-'));
  const root = realpathSync(created);
  roots.push(root);
  const { ticket } = setupReviewProject(root);
  writeFileSync(
    join(root, '.project/skill-invocations.log'),
    'now review:AAA111-first:phase@scenario-gate skip: approved exception for this fixture\n' +
      'now review:AAA111-first:phase@define-behavior skip: approved exception for this fixture\n',
  );
  expectHookAllow(runScenarioPhaseGate(root, ticket));
});

it('blocks planning when the accepted ticket changes', async () => {
  const created = mkdtempSync(join(tmpdir(), 'safeword-later-edit-'));
  const root = realpathSync(created);
  const keyRoot = mkdtempSync(join(tmpdir(), 'safeword-review-keys-'));
  roots.push(root, keyRoot);
  vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', keyRoot);
  vi.stubEnv('XDG_STATE_HOME', keyRoot);
  const { review, ticket, session } = setupReviewProject(root);
  const specialist = await review('scenario-gate');
  const { scenarioHandoff } = await import('../../src/review/scenario-handoff.js');
  const act = (action: HandoffAction, text = '') =>
    scenarioHandoff(root, session('first'), action, text);
  const prepared = act('prepare');
  expect(prepared.status).toBe('ready');
  expect(act('stop', prepared.question).status).toBe('presented');
  expect(act('reply', `Approve scenarios ${specialist}`).status).toBe('accepted');
  appendFileSync(join(root, ticket), 'A later product decision changed.\n');
  const gate = runScenarioPhaseGate(root, ticket);
  expectHookDeny(gate, 'no independent review stamp');
});
