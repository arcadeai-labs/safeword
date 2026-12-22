import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createConfiguredProject, createTemporaryDirectory, runCli } from '../helpers.js';
import { writePlanningInventories } from '../planning-fixtures.js';
import { PLANNING_ROLE_PRODUCT } from '../planning-role-fixtures.js';
import {
  cleanupTrustedReviewerDirectories,
  createTrustedReviewerDirectory,
  REVIEWER_CAPABILITIES,
} from '../review-fixtures.js';

const projects: string[] = [];
const ticket = '.project/tickets/CTX982-review-context';
const spec = `${ticket}/spec.md`;
const feature = 'features/review-context.feature';
const inventories = [
  'knowledge/principles.md',
  '.project/personas.md',
  '.project/surfaces.md',
] as const;

async function fixture(author: 'claude' | 'codex') {
  const project = createTemporaryDirectory();
  projects.push(project);
  await createConfiguredProject(project);
  writePlanningInventories(project);
  const reviewerAgent = author === 'claude' ? 'codex' : 'claude';
  const configPath = nodePath.join(project, '.safeword/config.json');
  const config = JSON.parse(readFileSync(configPath, 'utf8'));
  writeFileSync(
    configPath,
    JSON.stringify({
      ...config,
      paths: { ...config.paths, principles: inventories[0] },
      crossAgentReview: 'prefer',
      crossAgentReviewRoutes: { [author]: [{ reviewer: reviewerAgent }] },
    }),
  );
  mkdirSync(nodePath.join(project, 'knowledge'), { recursive: true });
  writeFileSync(nodePath.join(project, inventories[0]), '# Current configured principles\n');
  mkdirSync(nodePath.join(project, ticket), { recursive: true });
  writeFileSync(
    nodePath.join(project, `${ticket}/ticket.md`),
    `---\nid: CTX982\ntype: feature\nphase: scenario-gate\nstatus: in_progress\nproduct_plan_contract: v1\nphase_anchors:\n  - scenario-gate: ${feature}\n---\n`,
  );
  writeFileSync(nodePath.join(project, spec), PLANNING_ROLE_PRODUCT);
  mkdirSync(nodePath.join(project, 'features'), { recursive: true });
  writeFileSync(nodePath.join(project, feature), 'Feature: Project context is reviewed\n');

  const reviewer = createTrustedReviewerDirectory('safeword-quality-context-');
  const capture = nodePath.join(reviewer, 'packet.json');
  writeFileSync(
    nodePath.join(reviewer, reviewerAgent),
    String.raw`#!${process.execPath}
const { writeFileSync } = require('node:fs');
if (process.argv.includes('--version')) { console.log('${reviewerAgent} 1.0.0'); process.exit(0); }
if (process.argv.includes('--help')) { console.log(${JSON.stringify(REVIEWER_CAPABILITIES[reviewerAgent])}); process.exit(0); }
let input = ''; process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { input += chunk; });
process.stdin.on('end', () => {
  const packet = JSON.parse(input.trim().split('\n').pop());
  writeFileSync(${JSON.stringify(capture)}, JSON.stringify(packet));
  const output = { schema_version: 1, dispatch_id: packet.dispatch_id, evidence_records: { schema_version: 1, records: [] }, reviewer_agent: '${reviewerAgent}', verdict: 'approve', summary: 'Captured review context.', findings: [] };
  console.log(JSON.stringify('${reviewerAgent}' === 'codex' ? { type: 'item.completed', item: { type: 'agent_message', text: JSON.stringify(output) } } : { structured_output: output }));
});
`,
    { mode: 0o755 },
  );
  const review = () =>
    runCli(
      [
        'review',
        'run',
        'quality-review',
        feature,
        '--context',
        spec,
        '--cwd',
        project,
        '--json',
        '--no-input',
      ],
      {
        cwd: project,
        env: {
          PATH: `${reviewer}:/usr/bin:/bin`,
          SAFEWORD_AGENT_RUNTIME: author,
          SAFEWORD_NO_UPDATE_CHECK: '1',
        },
      },
    );
  return { project, capture, review, reviewerAgent };
}

afterEach(() => {
  for (const project of projects) rmSync(project, { recursive: true, force: true });
  projects.length = 0;
  cleanupTrustedReviewerDirectories();
});

describe('generic BDD quality review dispatch', () => {
  it.each(['claude', 'codex'] as const)(
    'supplies the current inventories to the opposite reviewer when %s omits them',
    async author => {
      const { project, capture, review, reviewerAgent } = await fixture(author);
      const result = await review();
      expect(result.exitCode, `${result.stdout}\n${result.stderr}`).toBe(0);
      expect(JSON.parse(result.stdout).data).toMatchObject({
        status: 'approved',
        actual_reviewer: reviewerAgent,
        independence: 'cross-agent',
      });
      const packet = JSON.parse(readFileSync(capture, 'utf8'));
      expect(packet.planning_phase).toBeUndefined();
      expect(packet.logical_files).toEqual([
        { path: feature, content: 'Feature: Project context is reviewed\n' },
      ]);
      expect(packet.context_files).toEqual(
        [spec, ...inventories].map(path => ({
          path,
          content: readFileSync(nodePath.join(project, path), 'utf8'),
        })),
      );
    },
  );

  it('refuses a missing required source before invoking the reviewer', async () => {
    const { project, capture, review } = await fixture('claude');
    rmSync(nodePath.join(project, inventories[0]));
    const result = await review();
    expect(result.exitCode).not.toBe(0);
    expect(JSON.parse(result.stdout).findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'missing_planning_context',
          metadata: { context_role: 'principles', context_path: inventories[0] },
        }),
      ]),
    );
    expect(existsSync(capture)).toBe(false);
  });
});
