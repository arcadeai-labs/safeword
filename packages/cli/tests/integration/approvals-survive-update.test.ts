/**
 * A Safeword update can change the reviewer's instructions. An approval from an earlier release
 * still counts while the files it read are unchanged.
 *
 * `plugin/` is the released build: it changes only on a version bump. Between releases these tests
 * therefore approve with the last release and check with the current source.
 */

import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { EXECUTION_PLAN_SAMPLES } from '../fixtures/execution-plan-samples.js';
import { createConfiguredProject, createTemporaryDirectory } from '../helpers.js';
import { candidatePlugin } from '../helpers/claude-candidate.js';
import { writePlanningInventories } from '../planning-fixtures.js';
import {
  cleanupTrustedReviewerDirectories,
  createTrustedReviewerDirectory,
  REVIEWER_CAPABILITIES,
} from '../review-fixtures.js';

const sample = EXECUTION_PLAN_SAMPLES.find(candidate => candidate.id === 'one-coherent-change');
if (sample === undefined) throw new Error('Missing canonical Execution Plan fixture');

const releasedPlugin = nodePath.resolve(import.meta.dirname, '../../../../plugin');
const ticketFolder = 'OWN123-owned-product';
const folder = `.project/tickets/${ticketFolder}`;
const scenarios = 'features/owned-product.feature';

const FILES: Readonly<Record<string, string>> = {
  [`${folder}/ticket.md`]: `---
id: OWN123
type: feature
phase: plan-execution
status: in_progress
product_plan_contract: v1
scope: preserve authenticated approval
out_of_scope: anonymous approval
done_when: current approval advances
phase_anchors:
  - scenario-gate: ${scenarios}
---
`,
  [`${folder}/spec.md`]: `# Product Plan: Preserve approval

<!-- safeword:product-plan-contract:v1 -->

## Product Bet

- **Expected outcome:** Builders advance with current approval.
- **Persona outcome inventory:** Builder receives approval or a named refusal.
- **Known facts:** Approval authenticates the current source.
- **Assumptions:** Review latency is acceptable.
- **Unresolved product decisions:** none
- **Success threshold:** Current approval advances.
- **Project non-goals:** No new approval authority.

## Jobs To Be Done

### approval.BU1 — Trust approval

**Persona:** Builder (BU)

> When I request approval, I want current evidence, so I can trust advancement.

#### approval.BU1.R1 — Preserve approval

Only current approval advances.

## Surfaces

Affected:
- Safeword CLI
`,
  [`${folder}/impl-plan.md`]: `# Impl Plan

**Status:** planned

## Approach

Preserve authenticated approval.

## Architecture applicability

skip: No durable architecture records apply.

## Data applicability

skip: No product data is stored.
`,
  [`${folder}/execution-plan.md`]: sample.execution_plan,
  [`${folder}/test-definitions.md`]: `Feature source: \`${scenarios}\`

### Scenario: Current approval

- [ ] RED
- [ ] GREEN
- [ ] REFACTOR
`,
  [scenarios]: `@approval.BU1.R1 @surface.safeword-cli
Feature: Trust approval
  Scenario: Current approval
    Given an authenticated approval
    When the Builder requests advancement
    Then current approval advances
`,
};

const REVIEWS = [
  { kind: 'quality-review', targets: [`${folder}/spec.md`], context: [] },
  {
    kind: 'scenario-gate',
    targets: [scenarios, `${folder}/test-definitions.md`],
    context: [`${folder}/spec.md`, `${folder}/ticket.md`],
  },
  {
    kind: 'plan-implementation',
    targets: [`${folder}/impl-plan.md`],
    context: [scenarios, `${folder}/spec.md`],
  },
  {
    kind: 'plan-execution',
    targets: [`${folder}/execution-plan.md`],
    context: [`${folder}/impl-plan.md`, scenarios],
  },
] as const;
type Kind = (typeof REVIEWS)[number]['kind'];

const projects: string[] = [];

afterEach(() => {
  for (const project of projects) rmSync(project, { recursive: true, force: true });
  projects.length = 0;
  cleanupTrustedReviewerDirectories();
});

/** An independent reviewer that approves whatever packet it is given. */
function approvingReviewer(): string {
  const directory = createTrustedReviewerDirectory('safeword-update-reviewer-');
  writeFileSync(
    nodePath.join(directory, 'claude'),
    String.raw`#!${process.execPath}
if (process.argv.includes('--version')) { console.log('claude 1.0.0'); process.exit(0); }
if (process.argv.includes('--help')) { console.log(${JSON.stringify(REVIEWER_CAPABILITIES.claude)}); process.exit(0); }
let input = ''; process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { input += chunk; });
process.stdin.on('end', () => {
  const packet = JSON.parse(input.trim().split('\n').pop());
  const output = { schema_version: 1, dispatch_id: packet.dispatch_id, evidence_records: { schema_version: 1, records: [] },
    reviewer_agent: 'claude', verdict: 'approve', summary: 'Approved.', findings: [] };
  if (packet.kind === 'plan-execution') Object.assign(output, { planning_destination: 'plan-execution',
    execution_plan_record: { slicing_decision: 'one_pull_request', rationale: 'One coherent change.',
      slices: [{ name: 'Complete delivery', purpose: 'Deliver the reviewed plan.', boundary: 'The accepted CLI boundary.', prerequisites: [], proof: 'The installed CLI review passes.', completion_signal: 'The review is approved.', relies_on_unmerged_successor: false }],
      obligation_owners: [{ obligation: 'Accepted behavior', slices: ['Complete delivery'] }],
      decision_statuses: [{ decision: 'Keep the accepted approach.', status: 'unchanged' }],
      accepted_scenarios_covered: true, accepted_approach_preserved: true,
      normalized_plan_digest: packet.execution_plan_normalized_digest, delivery_definition: packet.execution_plan_delivery_definition } });
  console.log(JSON.stringify({ structured_output: output }));
});
`,
    { mode: 0o755 },
  );
  return directory;
}

/** A build whose scenario instructions differ and which recognizes no earlier release. */
function unreleasedPlugin(): string {
  const plugin = createTemporaryDirectory();
  projects.push(plugin);
  cpSync(candidatePlugin, plugin, { recursive: true });
  const cli = nodePath.join(plugin, 'runtime/cli.js');
  let bundle = readFileSync(cli, 'utf8');
  for (const [before, after] of [
    ['return RELEASED_INSTRUCTIONS.filter(', 'return [].filter('],
    ['var SCENARIO_REVIEW_RUBRIC = `', 'var SCENARIO_REVIEW_RUBRIC = `Revised judgment. '],
  ] as const) {
    expect(bundle).toContain(before);
    bundle = bundle.replace(before, () => after);
  }
  writeFileSync(cli, bundle);
  return plugin;
}

async function featureApprovedByRelease() {
  const project = createTemporaryDirectory();
  projects.push(project);
  await createConfiguredProject(project);
  writePlanningInventories(project);
  for (const [path, content] of Object.entries(FILES)) {
    mkdirSync(nodePath.dirname(nodePath.join(project, path)), { recursive: true });
    writeFileSync(nodePath.join(project, path), content);
  }
  const reviewer = approvingReviewer();
  const keys = createTrustedReviewerDirectory('safeword-update-keys-');
  const run = (plugin: string, script: string, args: readonly string[]) =>
    spawnSync('bun', [nodePath.join(plugin, 'runtime', script), ...args], {
      cwd: project,
      encoding: 'utf8',
      timeout: 30_000,
      env: {
        ...process.env,
        NODE_ENV: 'test',
        PATH: `${reviewer}:${process.env.PATH ?? ''}`,
        CLAUDE_PLUGIN_ROOT: plugin,
        CLAUDE_PROJECT_DIR: project,
        CODEX_THREAD_ID: 'approvals-survive-update',
        SAFEWORD_AGENT_RUNTIME: 'codex',
        SAFEWORD_NO_UPDATE_CHECK: '1',
        SAFEWORD_REVIEW_KEY_ROOT: keys,
      },
    });
  const ids = {} as Record<Kind, string>;
  for (const { kind, targets, context } of REVIEWS) {
    const reviewed = run(releasedPlugin, 'cli.js', [
      'review',
      'run',
      kind,
      ...context.flatMap(path => ['--context', path]),
      '--cwd',
      project,
      '--json',
      '--no-input',
      '--',
      ...targets,
    ]);
    expect(reviewed.status, `${kind}\n${reviewed.stdout}\n${reviewed.stderr}`).toBe(0);
    ids[kind] = JSON.parse(reviewed.stdout).data.review_id;
    if (kind === 'quality-review') continue;
    const stamped = run(releasedPlugin, 'hooks/write-review-stamp.ts', [
      '--ticket',
      ticketFolder,
      '--phase',
      kind,
      '--author-agent',
      'codex',
      '--reviewer-agent',
      'claude',
      '--independence',
      'cross-agent',
      '--review-id',
      ids[kind],
    ]);
    expect(stamped.status, `${kind}\n${stamped.stdout}\n${stamped.stderr}`).toBe(0);
  }
  const ask = (plugin: string, args: readonly string[]) => {
    const answered = run(plugin, 'cli.js', [...args, '--cwd', project, '--json', '--no-input']);
    return JSON.parse(answered.stdout);
  };
  return {
    project,
    status: (plugin: string, kind: Kind) => ask(plugin, ['review', 'status', ids[kind]]),
    coding: (plugin: string) => ask(plugin, ['ticket', 'coding-authorization', 'OWN123']),
  };
}

describe('approvals survive a Safeword update', () => {
  it(
    'keeps every planning approval and coding authorized when no reviewed file changed',
    { timeout: 120_000 },
    async () => {
      const feature = await featureApprovedByRelease();
      const authorized = { data: { coding_authorization: 'authorized' } };
      expect(feature.coding(releasedPlugin)).toMatchObject(authorized);

      for (const { kind } of REVIEWS)
        expect(feature.status(candidatePlugin, kind).data.status, kind).toBe('approved');
      expect(feature.coding(candidatePlugin)).toMatchObject(authorized);
    },
  );

  it(
    'still refuses an earlier approval once a file it read changes',
    { timeout: 120_000 },
    async () => {
      const feature = await featureApprovedByRelease();
      appendFileSync(
        nodePath.join(feature.project, folder, 'impl-plan.md'),
        '\n## Known deviations\n\nAllow anonymous approval.\n',
      );
      expect(feature.status(candidatePlugin, 'plan-implementation').data.status).toBe('stale');
      expect(feature.status(candidatePlugin, 'plan-execution').data.status).toBe('stale');
      expect(feature.coding(candidatePlugin)).toMatchObject({
        data: { coding_authorization: 'denied' },
      });
    },
  );

  it(
    'says another build ran the review when no reviewed file changed',
    { timeout: 120_000 },
    async () => {
      const feature = await featureApprovedByRelease();
      const { data, findings } = feature.status(unreleasedPlugin(), 'scenario-gate');
      expect(data.status).toBe('stale');
      expect(findings[0].message).toContain(
        'No reviewed file changed, but another Safeword build ran this review',
      );
    },
  );
});
