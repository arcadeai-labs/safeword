import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { describe, expect, it, onTestFinished } from 'vitest';
import { parse } from 'yaml';

import { createTemporaryDirectory, removeTemporaryDirectory } from './helpers.js';

interface Job {
  name?: string;
  if?: string;
  needs?: string[];
  steps: { run?: string; env?: Record<string, string> }[];
}

function workflow(name: string) {
  const file = nodePath.resolve(import.meta.dirname, '../../../.github/workflows', name);
  return parse(readFileSync(file, 'utf8')) as {
    on: { pull_request: { types: string[] }; merge_group: { types: string[] } };
    jobs: Record<string, Job>;
  };
}

const ci = workflow('ci.yml');
const common = ['dogfood-parity', 'cli-contract', 'opencode-conformance'];
const full = [
  'dependency-audit',
  'go-lint-context',
  'host-contract-tests',
  'test',
  'lint',
  'relay-inputs',
  'collector-inputs',
  'worker-inputs',
];
const queue = ['queue-tests'];

describe('merge queue', () => {
  it('retains full CI for stacked PRs and checks ticket closure again on promotion', () => {
    const tickets = workflow('ticket-closure.yml');
    const types = ['opened', 'synchronize', 'reopened'];
    expect(ci.on.pull_request).toEqual({ types });
    expect(tickets.on.pull_request).toEqual({ types: [...types, 'ready_for_review'] });
    for (const source of [ci, tickets]) {
      expect(source.on.merge_group).toEqual({ types: ['checks_requested'] });
    }
    expect(tickets.jobs.ticket?.name).toBe('Ticket closure');
    expect(
      tickets.jobs.ticket?.steps.some(step => step.run?.includes('check-pr-ticket-done.ts')),
    ).toBe(true);
  });

  it('accepts an archived ticket but blocks unfinished verification on the combined tree', () => {
    const cwd = createTemporaryDirectory();
    onTestFinished(() => {
      removeTemporaryDirectory(cwd);
    });
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        [
          '-c',
          'user.name=Tester',
          '-c',
          'user.email=test@example.org',
          '-c',
          'commit.gpgsign=false',
          ...args,
        ],
        { cwd, encoding: 'utf8' },
      ).trim();
    const ticket = '.project/tickets/ABC123-demo';
    mkdirSync(nodePath.join(cwd, ticket), { recursive: true });
    mkdirSync(nodePath.join(cwd, 'scripts'));
    copyFileSync(
      nodePath.resolve(import.meta.dirname, '../../../scripts/check-pr-ticket-done.ts'),
      nodePath.join(cwd, 'scripts/check-pr-ticket-done.ts'),
    );
    git('init', '-q');
    writeFileSync(nodePath.join(cwd, ticket, 'ticket.md'), '---\nstatus: done\n---\n');
    git('add', '.');
    git('commit', '-qm', 'base');
    const base = git('rev-parse', 'HEAD');
    mkdirSync(nodePath.join(cwd, '.project/tickets/completed'));
    git('mv', ticket, '.project/tickets/completed/');
    git('commit', '-qm', 'archive');
    const step = workflow('ticket-closure.yml').jobs.ticket?.steps.at(-1);
    expect(step?.env?.BASE).toBe(
      '${{ github.event.pull_request.base.sha || github.event.merge_group.base_sha }}',
    );
    const check = () =>
      spawnSync('bash', ['-e', '-c', step?.run ?? 'exit 1'], {
        cwd,
        encoding: 'utf8',
        env: { ...process.env, BASE: base, RUNNER_TEMP: cwd },
      });
    expect(check().status).toBe(0);
    const active = nodePath.join(cwd, '.project/tickets/DEF456-next');
    mkdirSync(active);
    writeFileSync(nodePath.join(active, 'ticket.md'), '---\nstatus: in_progress\n---\n');
    writeFileSync(nodePath.join(active, 'verify.md'), 'unfinished');
    git('add', '.project');
    git('commit', '-qm', 'verify');
    const blocked = check();
    expect(blocked.status).toBe(1);
    expect(blocked.stderr).toContain('verify.md changed');
  });

  it('requires every applicable job and keeps long builds and deployments off the queue', () => {
    for (const id of common) expect(ci.jobs[id]?.if).toBeUndefined();
    for (const id of full) expect(ci.jobs[id]?.if).toBe("github.event_name != 'merge_group'");
    expect(ci.jobs['queue-tests']?.if).toBe("github.event_name == 'merge_group'");
    expect(ci.jobs['queue-tests']?.steps.some(step => step.run === 'bun run typecheck')).toBe(true);
    const gate = ci.jobs['merge-ready'];
    expect(gate).toMatchObject({ name: 'Merge ready', if: 'always()' });
    const jobs = Object.keys(ci.jobs).filter(
      id => id !== 'merge-ready' && !id.startsWith('deploy-'),
    );
    expect(new Set(gate?.needs)).toEqual(new Set(jobs));
    for (const [id, job] of Object.entries(ci.jobs)) {
      if (id.startsWith('deploy-')) expect(job.if).toContain("github.ref == 'refs/heads/main'");
    }
  });

  it('runs the main suite alongside the host contract tests but deploys only after both pass', () => {
    expect(ci.jobs.test?.needs).not.toContain('host-contract-tests');
    // GitHub skips a job when a job it needs fails, so each deploy must name both suites itself.
    for (const [id, job] of Object.entries(ci.jobs)) {
      if (!id.startsWith('deploy-')) continue;
      expect(job.needs, id).toEqual(expect.arrayContaining(['host-contract-tests', 'test']));
    }
  });

  it.each(['pull_request', 'push', 'merge_group'])(
    'rejects missing, failed, cancelled and unexpectedly skipped %s jobs',
    event => {
      const step = ci.jobs['merge-ready']?.steps[0];
      expect(step?.env?.RESULTS).toBe('${{ toJSON(needs) }}');
      const required = new Set([...common, ...(event === 'merge_group' ? queue : full)]);
      const results = Object.fromEntries(
        [...common, ...full, ...queue].map(id => [
          id,
          { result: required.has(id) ? 'success' : 'skipped' },
        ]),
      );
      const check = (jobs: typeof results) =>
        spawnSync('bash', ['-e', '-c', step?.run ?? 'exit 1'], {
          env: { ...process.env, GITHUB_EVENT_NAME: event, RESULTS: JSON.stringify(jobs) },
        }).status;
      expect(check(results)).toBe(0);
      const checked = event === 'merge_group' ? queue : ['host-contract-tests', 'test'];
      for (const id of checked) {
        const { [id]: missing, ...incomplete } = results;
        expect(missing).toBeDefined();
        expect(check(incomplete)).not.toBe(0);
        for (const result of ['failure', 'cancelled', 'skipped']) {
          expect(check({ ...results, [id]: { result } })).not.toBe(0);
        }
      }
    },
  );
});
