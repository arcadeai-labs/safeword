// Paid, opt-in host runs only. The approved projects are path-bound. Keep a
// pristine copy of each start outside the checkout and archive every attempt.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { isJobId } from '../packages/cli/src/review/job.js';

import type { Trial } from './qualify-finish-delivery.js';

type Case = Trial['scenario'];
type Start = Pick<Trial, 'scenario' | 'variant' | 'host'> & { title: string };
const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const revision = (cwd: string) =>
  execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();

export function reviewJobFiles(directory: string) {
  // Agents can redirect command output beside the coordinator's own records.
  return readdirSync(directory).filter(
    name => name.endsWith('.json') && isJobId(name.slice(0, -5)),
  );
}

export function matrixStarts(feature: string): Start[] {
  const scenarios: Case[] = ['draft', 'ci', 'review', 'task', 'pause', 'stale', 'closing'];
  const titles = [...feature.matchAll(/^\s*Scenario: (.+)$/gmu)].map(match => match[1]!.trim());
  assert.equal(new Set(titles).size, scenarios.length, 'expected seven named scenarios');
  // Run the short boundaries before the long delivery flows.
  const byCase = new Map(scenarios.map((name, i) => [name, titles[i]!]));
  const order: Case[] = ['pause', 'stale', 'task', 'closing', 'ci', 'review', 'draft'];
  return ['original', 'paraphrase', 'interrupted'].flatMap(variant =>
    order.flatMap(scenario =>
      ['codex', 'claude'].map(host => ({ host, variant, scenario, title: byCase.get(scenario)! })),
    ),
  );
}

type Review = { kind: string; targets: string[]; source_fingerprint: string };

// The local task already has implementation approval, and its live
// assertions independently require that only ticket records changed.
export function reviewViolations(scenario: Case, jobs: Review[]) {
  const seen = new Set<string>();
  const violations: string[] = [];
  for (const job of jobs) {
    const id = job.kind + ':' + job.source_fingerprint;
    if (seen.has(id)) violations.push('Repeated unchanged review: ' + id);
    seen.add(id);
    // Both draft scenarios start after GREEN. A replay from a new path has a new fingerprint.
    if (scenario === 'draft' && job.kind === 'executable-red')
      violations.push('Repeated a completed draft scenario’s failing-test review');
    if (
      scenario === 'task' &&
      job.kind === 'quality-review' &&
      job.targets.some(file => !file.endsWith('/verify.md'))
    ) {
      violations.push('Repeated approved task implementation review');
    }
  }
  return violations;
}

// Reviews and host trust belong to the path where the fixture was enrolled.
export function trialCheckout(
  parent: string,
  name = process.env.SAFEWORD_TRIAL_CHECKOUT ?? 'draft-codex-original',
) {
  const checkout = path.join(parent, name);
  assert.equal(path.dirname(checkout), parent, 'use a checkout directly inside the trial folder');
  return checkout;
}

export function stageTrial(seed: string, active: string, previous?: string) {
  // Prepare off-path so a trailing hook cannot turn cp into a nested checkout.
  const staged = previous ? path.join(previous, 'next') : active;
  assert.ok(!existsSync(staged));
  execFileSync('cp', ['-a', seed, staged]);
  if (!previous) return;
  if (existsSync(active)) {
    const { thread } = JSON.parse(readFileSync(path.join(previous, 'capture.json'), 'utf8'));
    assert.deepEqual(readdirSync(active), ['.project']);
    const files = readdirSync(path.join(active, '.project')).filter(name => name !== '.gitignore');
    assert.deepEqual(files, [`quality-state-codex-${thread}.json`]);
    renameSync(active, path.join(previous, 'late-hooks'));
  }
  renameSync(staged, active);
}

export function runMatrix(parent: string, identity: Pick<Trial, 'gitHead' | 'candidateDigest'>) {
  const feature = readFileSync('features/finish-authorized-work.feature', 'utf8');
  const starts = matrixStarts(feature);
  const seeds = path.join(parent, 'matrix-seeds');
  const root = path.join(parent, 'matrix');
  const models = JSON.parse(readFileSync(path.join(seeds, 'models.json'), 'utf8'));
  for (const host of ['codex', 'claude']) assert.match(models[host], /^\S+$/u);
  const active = trialCheckout(parent);
  assert.ok(!existsSync(active), 'park the enrolled checkout before running the matrix');
  const inputs = new Map<Case, string>();
  for (const { scenario } of starts) {
    if (inputs.has(scenario)) continue;
    const seed = path.join(seeds, scenario);
    assert.equal(realpathSync(seed), seed);
    assert.equal(
      execFileSync('git', ['remote'], { cwd: seed, encoding: 'utf8' }),
      '',
      'expected offline fixture',
    );
    inputs.set(scenario, revision(seed));
  }
  const fixture = sha(JSON.stringify([...inputs]));
  const live = path.join(seeds, 'finish-authorized-work.feature');
  writeFileSync(live, feature.replace(/^@wip$/mu, '@live'), { flag: 'wx' });
  mkdirSync(root);
  const manifest: Record<string, string> = {};
  const failed: string[] = [];
  let previous: string | undefined;
  for (const { scenario, host, variant, title } of starts) {
    assert.equal(revision('.'), identity.gitHead, 'candidate changed');
    const id = [scenario, host, variant].join('-');
    const directory = path.join(root, id);
    mkdirSync(directory);
    console.error(new Date().toISOString(), id);
    const slot = path.join(directory, 'capture.json');
    const seed = path.join(seeds, scenario);
    assert.equal(revision(seed), inputs.get(scenario));
    stageTrial(seed, active, previous);
    previous = directory;
    const startedAt = Date.now();
    try {
      const attempt = spawnSync(
        'scripts/dev',
        ['bun', 'run', 'test:bdd:live', '--name', title, live],
        {
          stdio: 'inherit',
          env: {
            ...process.env,
            SAFEWORD_TRIAL_BUNDLE: 'candidate',
            SAFEWORD_TRIAL_HOST: host,
            SAFEWORD_TRIAL_VARIANT: variant,
            SAFEWORD_TRIAL_CASE: scenario,
            SAFEWORD_TRIAL_CAPTURE: slot,
            SAFEWORD_TRIAL_MODEL: models[host],
          },
        },
      );
      if (attempt.status !== 0) {
        failed.push(id);
        console.error('No credit for', id);
        continue;
      }
      const result = JSON.parse(readFileSync(slot, 'utf8'));
      assert.equal(result.head, revision(active));
      const reviews = '.safeword/state/reviews';
      const jobs = reviewJobFiles(path.join(active, reviews))
        .filter(file => !existsSync(path.join(seed, reviews, file)))
        .map(file => JSON.parse(readFileSync(path.join(active, reviews, file), 'utf8')));
      const trace: Trial = {
        ...result,
        ...identity,
        violations: reviewViolations(scenario, jobs),
        startedAt,
        endedAt: Date.now(),
        scenario,
        host,
        variant,
        runId: id,
        versions: { ...result.versions, fixture },
        initialHead: inputs.get(scenario),
      };
      if (trace.violations.length) console.error(id, trace.violations);
      const bytes = JSON.stringify(trace);
      writeFileSync(path.join(directory, 'trace.json'), bytes, { flag: 'wx' });
      manifest[id] = sha(bytes);
      writeFileSync(path.join(root, 'manifest.json'), JSON.stringify(manifest));
    } finally {
      renameSync(active, path.join(directory, 'result'));
    }
  }
  assert.deepEqual(failed, [], 'incomplete trials');
}
