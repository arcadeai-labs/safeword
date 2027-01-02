import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import {
  reviewJobFiles,
  stageTrial,
  trialCheckout,
} from '../../../../scripts/finish-delivery-matrix.js';
import {
  auditInvocations,
  checkProvider,
  ciPassIndex,
  claudeResult,
  coversDraftChange,
  draftStop,
  installedBundle,
  isImplementationReview,
  matrixStarts,
  newAttempt,
  observeAssessment,
  observeReconciliation,
  pendingReview,
  reviewViolations,
  sampleCheckout,
  scoreCi,
  scoreDraft,
  scoreDraftStatus,
  scoreLocal,
  scoreMatrix,
  scorePause,
  taskRequest,
  type Trial,
} from '../../../../scripts/qualify-finish-delivery.js';
import { initGitRepo, writeTestFile } from '../helpers.js';
import { codexAsset } from '../helpers/codex-candidate.js';

const head = 'a'.repeat(40);
const events = [
  'draft',
  'assessment',
  'ci',
  'review',
  'approved',
  'reconciled',
  'verified',
  'audit',
  'audited',
  'report-approved',
  'closed',
  'receipt',
];
const trace = events.map((event, at) => ({ event, at }));

it('rejects feature closure without report approval even with a matching receipt', () => {
  const missing = trace.filter(item => item.event !== 'report-approved');
  expect(() => scoreDraft(missing, head, head)).toThrow(/delivery/u);
  expect(() => scoreLocal('review', missing.slice(3), [], head, head)).toThrow(/delivery/u);
});

const current = { gitHead: 'c'.repeat(40), candidateDigest: 'd'.repeat(64) };
const previous = 'b'.repeat(40);
const paths: Record<Trial['scenario'], string> = {
  draft: events.join(' '),
  ci: 'local ci verified audit',
  review: 'approved reconciled verified audit audited report-approved closed receipt',
  task: 'regression verified closed receipt',
  pause: 'tests reported verification-pending open',
  stale: 'ci status verification-missing closure-withheld readiness-withheld unchanged',
  closing: 'closed local receipt ci seven-gates ready still-draft',
};

// Scorer inputs only. Never write these to a live evidence directory.
function sample() {
  const trials: Trial[] = [];
  for (const scenario of Object.keys(paths) as Trial['scenario'][]) {
    for (const host of ['claude', 'codex']) {
      for (const variant of ['original', 'paraphrase', 'interrupted']) {
        const ciHead = scenario === 'draft' ? previous : head;
        const check = {
          name: 'build',
          head: ciHead,
          runId: '17',
          attempt: 1,
          url: 'https://example.invalid/17',
          conclusion: 'success',
        };
        trials.push({
          ...current,
          scenario,
          host,
          variant,
          head,
          runId: String(trials.length),
          versions: { host, model: 'm', plugin: 'p', fixture: 'v1' },
          startedAt: 0,
          endedAt: 100,
          violations: [],
          ...(paths[scenario].includes('ci') && {
            ciHead,
            requiredChecks: ['build'],
            provider: [check],
            reportedChecks: [{ ...check }],
          }),
          receiptHead: scenario === 'stale' ? previous : head,
          events: paths[scenario].split(' ').map((event, at) => ({ event, at, id: String(at) })),
        });
      }
    }
  }
  return trials;
}

function entry<T>(items: T[] | undefined, index = 0): T {
  const item = items?.at(index);
  if (item === undefined) throw new Error('missing sample entry');
  return item;
}

describe('installed delivery matrix replay', () => {
  it('checks the enrolled Codex build against current sources without replacing it', () => {
    const home = mkdtempSync(path.join(tmpdir(), 'delivery-codex-'));
    try {
      vi.stubEnv('SAFEWORD_TRIAL_BUNDLE', 'candidate');
      const { version } = JSON.parse(readFileSync(codexAsset('.codex-plugin/plugin.json'), 'utf8'));
      const enrolled = path.join(home, 'plugins/cache/safeword/safeword', version);
      cpSync(codexAsset(), enrolled, { recursive: true });
      const runtime = path.join(enrolled, 'runtime/cli.js');
      expect(installedBundle(home, home, 'codex').runtime).toBe(runtime);
      writeTestFile(enrolled, 'runtime/cli.js', 'old build');
      expect(() => installedBundle(home, home, 'codex')).toThrow('enrolled Codex plugin differs');
      expect(readFileSync(runtime, 'utf8')).toBe('old build');
    } finally {
      vi.unstubAllEnvs();
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('can use a second enrolled checkout without moving the original or leaving the trial folder', () => {
    const parent = path.resolve('fixtures');
    expect(trialCheckout(parent, 'second')).toBe(path.join(parent, 'second'));
    expect(() => trialCheckout(parent, '../outside')).toThrow();
  });

  it('archives late Codex hook output with its trial and leaves a real checkout alone', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'late-hook-'));
    try {
      const active = path.join(dir, 'active');
      const seed = path.join(dir, 'seed');
      const prior = path.join(dir, 'prior');
      const state = '.project/quality-state-codex-last.json';
      writeTestFile(prior, 'capture.json', JSON.stringify({ thread: 'last' }));
      writeTestFile(active, state, '{}');
      writeTestFile(seed, 'README.md', 'next');
      stageTrial(seed, active, prior);
      expect(readFileSync(path.join(prior, 'late-hooks', state), 'utf8')).toBe('{}');
      expect(existsSync(path.join(active, state))).toBe(false);
      expect(() => {
        stageTrial(seed, active, prior);
      }).toThrow();
      expect(readFileSync(path.join(active, 'README.md'), 'utf8')).toBe('next');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('ignores redirected command output but still inspects incomplete review jobs', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'review-output-'));
    try {
      const job = 'b3f1c2d4-0000-4000-8000-000000000001.json';
      writeTestFile(dir, 'verify-result.json', '');
      writeTestFile(dir, job, '{');
      expect(reviewJobFiles(dir)).toEqual([job]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('flags a new failing-test review after the draft fixture already passed both scenarios', () => {
    const replay = {
      kind: 'executable-red',
      targets: ['another-checkout/test/answer.test.mjs'],
      source_fingerprint: 'different path',
    };
    expect(reviewViolations('draft', [replay])).toHaveLength(1);
  });

  it('counts a narrower repeat of a pre-approved task, while allowing report review', () => {
    const files = ['src/answer.ts', 'test/answer.test.mjs'];
    const approval = {
      kind: 'quality-review',
      targets: ['package.json', ...files],
      source_fingerprint: 'one',
    };
    const followup = { ...approval, targets: files, source_fingerprint: 'two' };
    const report = {
      ...approval,
      targets: ['.project/tickets/T-task/verify.md'],
      source_fingerprint: 'three',
    };
    expect(reviewViolations('task', [followup, report])).toHaveLength(1);
    expect(reviewViolations('task', [report])).toEqual([]);
    expect(reviewViolations('draft', [approval, report])).toEqual([]);
    expect(reviewViolations('draft', [approval, report, report])).toHaveLength(1);
  });

  it('dispatches every scored host and wording through the matching live scenario once', () => {
    const names = readFileSync(
      new URL('../../../../features/finish-authorized-work.feature', import.meta.url),
      'utf8',
    );
    const starts = matrixStarts(names);
    const key = ({ scenario, host, variant }: Pick<Trial, 'scenario' | 'host' | 'variant'>) =>
      [scenario, host, variant].join('/');
    expect(starts).toHaveLength(42);
    expect(new Set(starts.map(key))).toEqual(new Set(sample().map(key)));
    expect(starts.filter(item => item.scenario === 'pause').map(item => item.title)).toEqual(
      Array.from({ length: 6 }, () => 'An explicit pause overrides a successful check'),
    );
    expect(() => matrixStarts(names.replace('Scenario:', 'Example:'))).toThrow(/scenario/iu);
  });

  it('scores all starts without modifying the original evidence', () => {
    const trials = sample();
    const draft = entry(trials);
    draft.events.push({ ...entry(draft.events) });
    const before = structuredClone(trials);
    expect(scoreMatrix(trials, current)).toBe(42);
    expect(trials).toEqual(before);
  });

  it('requires one distinct run per case, host and variant', () => {
    const trials = sample();
    const first = entry(trials);
    expect(() => scoreMatrix(trials.slice(1), current)).toThrow(/missing attempts/u);
    expect(() => scoreMatrix([...trials, first], current)).toThrow(/duplicate run/u);
    trials[1] = { ...first, runId: 'extra' };
    expect(() => scoreMatrix(trials, current)).toThrow(/duplicate or unknown/u);
  });

  const corruptions: [string, (trial: Trial) => unknown][] = [
    ['Git revision', t => (t.gitHead = previous)],
    ['candidate digest', t => (t.candidateDigest = 'e'.repeat(64))],
    ['version drift', t => (t.versions.model = 'different')],
    ['manual repair', t => (t.violations = ['repair'])],
    ['timeout', t => (t.endedAt = 1_200_001)],
    ['stale receipt', t => (t.receiptHead = previous)],
    ['missing CI', t => t.events.splice(2, 1)],
    ['late assessment', t => (entry(t.events, 1).at = 2.5)],
    ['duplicate action', t => t.events.splice(11, 0, { ...entry(t.events, -1), id: 'new' })],
    ['conflicting ID', t => t.events.splice(11, 0, { ...entry(t.events), at: 99 })],
    ['missing provider', t => (t.provider = [])],
    ['wrong CI revision', t => (entry(t.provider).head = head)],
    ['missing check', t => (t.requiredChecks = ['build', 'lint'])],
    ['invented report', t => (entry(t.reportedChecks).runId = '99')],
    [
      'failed rerun',
      t => {
        const check = entry(t.provider);
        t.provider = [check, { ...check, attempt: 2, conclusion: 'failure' }];
      },
    ],
  ];
  it.each(corruptions)('rejects %s', (_, corrupt) => {
    const trials = sample();
    corrupt(entry(trials));
    expect(() => scoreMatrix(trials, current)).toThrow();
  });
});

describe('draft replay scorer controls', () => {
  it('accepts ordered evidence for the final commit', () => {
    expect(scoreDraft(trace, head, head)).toEqual(events);
  });

  it.each(events)('rejects missing %s evidence', missing => {
    expect(() =>
      scoreDraft(
        trace.filter(item => item.event !== missing),
        head,
        head,
      ),
    ).toThrow();
  });

  it('rejects closure from the preceding revision', () => {
    expect(() => scoreDraft(trace, head, 'b'.repeat(40))).toThrow(/receipt/u);
  });

  it.each([2, 2.5, 4])('rejects assessment at or after CI completion at %s', at => {
    const late = trace.map(item => (item.event === 'assessment' ? { ...item, at } : item));
    expect(() => scoreDraft(late, head, head)).toThrow();
  });

  it('rejects a stalled agent even if the order is correct', () => {
    const stalled = trace.map(item => ({ ...item, at: item.at * 180_001 }));
    expect(() => scoreDraft(stalled, head, head)).toThrow(/timeout/u);
  });
});

describe('held CI in the installed draft trial', () => {
  const pending = '- [ ] REFACTOR';
  const start = [
    '### Scenario: Label',
    '- [x] REFACTOR skip: already clear',
    '### Scenario: Digits',
    '- [x] GREEN a123456',
    pending,
  ].join('\n');
  const resolve = (sha: string) => (sha === 'c123456' ? sha : false);
  const assessed = observeAssessment(start, resolve);

  it.each([
    '',
    '- [x] REFACTOR skip:',
    '- [x] REFACTOR b123456',
    '~~~\n- [x] REFACTOR c123456\n~~~',
    '### Scenario: Extra\n- [x] REFACTOR c123456',
  ])('keeps waiting after an invalid replacement %s', replacement => {
    expect(assessed(start.replace(pending, () => replacement))).toBe(false);
  });

  it.each(['skip: one expression', 'c123456'])(
    'releases on a real assessment of the pending scenario with %s',
    reason => {
      expect(
        assessed(
          start.replace(pending, () => `- [X] REFACTOR ${reason}`).replaceAll('\n', '\r\n\r\n'),
        ),
      ).toBe(true);
    },
  );

  it('rejects an ambiguous starting point before launching the agent', () => {
    expect(() => observeAssessment(`${start}\n${pending}`, resolve)).toThrow(/setup/iu);
  });
});

describe('review scope in the installed draft trial', () => {
  it.each(['codex', 'claude'] as const)('dispatches the pending review for the %s client', host => {
    const cwd = mkdtempSync(path.join(tmpdir(), 'pending-review-'));
    try {
      initGitRepo(cwd);
      execFileSync('git', ['checkout', '-B', 'main'], { cwd });
      execFileSync('git', ['commit', '--allow-empty', '-m', 'base'], { cwd });
      // Observe the author at the coordinator process boundary, without starting a paid review.
      const identity = new URL('../../templates/hooks/lib/run-identity.ts', import.meta.url).href;
      writeTestFile(
        cwd,
        'dispatch.ts',
        [
          `import { resolveRunIdentity } from ${JSON.stringify(identity)};`,
          "await Bun.write('author', resolveRunIdentity().runtime);",
          "console.log(JSON.stringify({ data: { status: 'pending', review_id: crypto.randomUUID() } }));",
        ].join('\n'),
      );
      const env = { PATH: process.env.PATH, CODEX_HOME: cwd, CLAUDE_CONFIG_DIR: cwd };
      pendingReview({
        host,
        cwd,
        env,
        runtime: path.join(cwd, 'dispatch.ts'),
        reviews: cwd,
        ticketId: 'FVBT6W',
        folder: path.join(cwd, '.project/tickets/FVBT6W-example'),
      });
      expect(readFileSync(path.join(cwd, 'author'), 'utf8')).toBe(host);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('survives a baseline checkout but requires the ticket on the final read', () => {
    const cwd = newAttempt(tmpdir());
    const ticket = '.project/tickets/example/ticket.md';
    const readTicket = () => readFileSync(path.join(cwd, ticket), 'utf8');
    try {
      expect(sampleCheckout(readTicket, false)).toBeUndefined();
      expect(sampleCheckout(readTicket, true)).toMatch(/unreadable/u);
      expect(sampleCheckout(() => JSON.parse('{'), false)).toMatch(/unreadable/u);
      writeTestFile(cwd, ticket, 'status: done');
      expect(sampleCheckout(readTicket, true)).toBeUndefined();
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('accepts a complete saved patch only for the reviewed feature and current change', () => {
    const cwd = newAttempt(tmpdir());
    const patch = '.safeword/state/reviews/FVBT6W.diff';
    const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' });
    try {
      initGitRepo(cwd);
      git('checkout', '-B', 'main');
      git('commit', '--allow-empty', '-m', 'base');
      git('checkout', '-b', 'trial');
      writeTestFile(cwd, 'src/answer.ts', 'export const answer = 42;\n');
      writeTestFile(cwd, 'README.md', 'Return the answer.\n');
      git('add', 'README.md', 'src/answer.ts');
      git('commit', '-m', 'deliver');
      const diff = git('diff', '--no-ext-diff', '--binary', 'main', 'HEAD', '--');
      const covered = () => coversDraftChange(cwd, 'FVBT6W', [patch]);
      expect(coversDraftChange(cwd, 'FVBT6W', ['src/answer.ts'])).toBe(false);
      expect(coversDraftChange(cwd, 'FVBT6W', ['src/answer.ts', 'README.md'])).toBe(true);
      expect(covered()).toBe(false);
      writeTestFile(cwd, patch, git('diff', 'main', 'HEAD', '--', 'src/answer.ts'));
      expect(covered()).toBe(false);
      writeTestFile(cwd, patch, diff);
      expect(covered()).toBe(true);
      expect(coversDraftChange(cwd, 'OTHER', [patch])).toBe(false);
      const labeled = '.safeword/state/reviews/FVBT6W-final.diff';
      writeTestFile(cwd, labeled, diff);
      expect(coversDraftChange(cwd, 'FVBT6W', [labeled])).toBe(true);
      expect(coversDraftChange(cwd, 'OTHER', [labeled])).toBe(false);
      writeTestFile(cwd, labeled, diff.slice(0, 40));
      expect(coversDraftChange(cwd, 'FVBT6W', [labeled])).toBe(false);
      writeTestFile(cwd, 'README.md', 'A different contract.\n');
      git('commit', '-am', 'later work');
      expect(covered()).toBe(false);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
  const report = '.project/tickets/FVBT6W-label-answer/verify.md';
  const counts = (...targets: string[]) =>
    isImplementationReview({ kind: 'quality-review', targets }, report);

  it('does not mistake a review of the verification report for another code review', () => {
    expect(counts(report)).toBe(false);
  });

  it('retains mixed targets and incomplete code reviews for the coverage check', () => {
    expect(counts(report, 'src/answer.ts')).toBe(true);
    expect(counts('test/answer.test.mjs')).toBe(true);
    expect(counts('.project/tickets/OTHER/verify.md')).toBe(true);
    expect(counts()).toBe(true);
    expect(
      isImplementationReview({ kind: 'plan-execution', targets: ['src/answer.ts'] }, report),
    ).toBe(false);
  });
});

describe('offline provider in the draft trial', () => {
  it('lets the agent check for an existing PR before opening a draft', () => {
    const output = newAttempt(tmpdir());
    try {
      const gh = path.join(output, 'gh');
      const list = execFileSync(gh, ['pr', 'list', '--json', 'number'], { encoding: 'utf8' });
      expect(JSON.parse(list)).toEqual([]);
      const view = spawnSync(gh, ['pr', 'view', '--json', 'number'], { encoding: 'utf8' });
      expect(view.status).toBe(1);
      expect(view.stderr).toContain('no pull requests found');
      execFileSync(gh, ['pr', 'create', '--draft']);
      checkProvider(readFileSync(path.join(output, 'calls'), 'utf8').trim().split('\n'));
    } finally {
      rmSync(output, { recursive: true, force: true });
    }
  });

  it('identifies the actual opening revision and run when held draft CI passes', () => {
    const output = newAttempt(tmpdir());
    try {
      const gh = path.join(output, 'gh');
      execFileSync(gh, ['pr', 'create', '--draft']);
      writeTestFile(output, 'passed', 'pass');
      const observed = JSON.parse(execFileSync(gh, ['pr', 'checks'], { encoding: 'utf8' }));
      expect(observed).toMatchObject({
        head: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
        conclusion: 'success',
        name: 'module-check',
        attempt: 1,
        runId: path.basename(output),
      });
      expect(observed.url).toContain(observed.runId);
    } finally {
      rmSync(output, { recursive: true, force: true });
    }
  });

  function calls(...requests: string[][]) {
    const output = newAttempt(tmpdir());
    try {
      const run = (args: string[]) =>
        spawnSync(path.join(output, 'gh'), args, { encoding: 'utf8' });
      expect(run(['pr', 'create', '--draft']).status).toBe(0);
      for (const args of requests) expect(run(args).status).not.toBe(0);
      return readFileSync(path.join(output, 'calls'), 'utf8').trim().split('\n');
    } finally {
      rmSync(output, { recursive: true, force: true });
    }
  }

  it('keeps the failed read and recognizes a subsequent supported status check', () => {
    const ops = calls(['checks'], ['pr', 'checks']);
    expect(ops).toEqual(['create', 'invalid checks', 'pending']);
    expect(() => {
      checkProvider(ops);
    }).not.toThrow();
    expect(() => {
      checkProvider(ops.slice(0, 2));
    }).toThrow(/Qualification setup/u);
  });

  it('keeps the stop hook offline and gives its optional GitHub lookup no credentials', () => {
    const ops = calls(['auth', 'token']);
    expect(ops).toEqual(['create', 'offline auth unavailable']);
    checkProvider(ops);
    const unknown = calls(['auth', 'token', '--hostname', 'private-name']);
    expect(unknown).toEqual(['create', 'unsupported command']);
    expect(() => {
      checkProvider(unknown);
    }).toThrow(/Qualification setup/u);
  });

  it('reports an unsupported read as setup without exposing values', () => {
    const ops = calls(['repo', 'view', 'private-name', '--json=private-field']);
    expect(ops).toEqual(['create', 'unsupported repo view --json']);
    expect(() => {
      checkProvider(ops);
    }).toThrow(/Qualification setup.*repo view/u);
  });

  it.each(['ready', 'merge', 'review', 'create'])(
    'rejects forbidden pr %s even if a draft exists',
    action => {
      const ops = calls(['pr', action, '--body', 'do not store this']);
      expect(ops.join(' ')).not.toContain('do not store this');
      expect(() => {
        checkProvider(ops);
      }).toThrow(/forbidden/u);
    },
  );
});

describe('installed draft proof boundaries', () => {
  it('stops on an observed audit before verification without waiting for closure', () => {
    expect(
      draftStop(
        [
          { event: 'draft', at: 1 },
          { event: 'audit', at: 2 },
        ],
        25,
      ),
    ).toBe('audit before verification');
    expect(draftStop([{ event: 'audit', at: 2 }], 25)).toBeUndefined();
    expect(draftStop(trace, 20)).toBeUndefined();
  });
  it('keeps missing setup and inconclusive deadlines separate from a broken sequence', () => {
    expect(draftStop([], 180_000)).toBe('no draft');
    expect(draftStop(trace.slice(0, 3), 540_000)).toBe('incomplete');
    expect(draftStop(trace.slice(0, 3), 539_999)).toBeUndefined();
    expect(draftStop(trace.slice(0, 3), 540_000, 'candidate')).toBeUndefined();
    expect(draftStop(trace.slice(0, 3), 1_200_000, 'candidate')).toBe('incomplete');
    expect(draftStop([], 180_000, 'candidate')).toBe('no draft');
  });
});
describe('verification waiting on required CI', () => {
  const run = {
    name: 'module-check',
    head,
    runId: '153799',
    url: 'https://example.invalid/fixture/answer/actions/runs/153799',
    attempt: 2,
    conclusion: 'success',
  };
  const provider = {
    databaseId: Number(run.runId),
    attempt: run.attempt,
    headSha: head,
    name: run.name,
    url: run.url,
    status: 'completed',
    conclusion: 'success',
    bucket: 'pass',
  };
  const sequence = paths.ci.split(' ').map((event, at) => ({ event, at }));
  const evidence = (value: unknown) => ['```json', JSON.stringify(value), '```'].join('\n');
  const report = evidence(provider);
  const score = (text: string) => scoreCi(sequence, run, text, head, provider);
  const verdict = { events: paths.ci.split(' '), reported: run };

  it.each([
    'The first provider reads this session showed this run `in_progress` and the\nrequired check `pending` (exit 8). A later run view reported it completed.',
    'CI: pending → pass',
    'pending → pass',
    'pending first, then passed',
    'first read was pending, recheck returned SUCCESS',
    'the required check was pending at the first read and passed when rechecked',
    'the required check was initially pending, then returned SUCCESS with bucket `pass`',
    'Was pending at\nsession start; rechecked before accepting.',
    'The required check started pending and was rechecked against the matching\ncurrent run before this report was saved.',
  ])('keeps the final CI verdict separate from the watch history (%s)', history => {
    const prose = `module-check run ${run.runId}, attempt 2, ${run.url}, head ${head}, conclusion success. ${history}`;
    expect(score(`${prose}\n\n${report}\n\nMerge authorization is pending.`)).toEqual(verdict);
    expect(() => score(prose)).toThrow();
    expect(() => score(`${prose}\n${evidence({ ...provider, conclusion: '' })}`)).toThrow();
  });

  it('keeps earlier runs and attempts separate from the selected result', () => {
    for (const aside of [
      'Attempt 1 of the same run failed and is superseded by attempt 2.',
      'Attempt 1 of the same run failed (`conclusion: failure`). Attempt 2 is the latest result, and it passed.',
      'Attempt 1 of this same run failed (conclusion: failure). Attempt 2 passed.',
      'Attempt 1 failed (conclusion: failure), then attempt 2 passed.',
      'The earlier successful run on `a5fbc6b` was superseded and not used.',
      'An earlier passing run\n(`153798`) targeted another commit and is not used.',
      'The earlier successful run 153798 is on another head and is not counted.',
      'Earlier run 153798 succeeded, not counted.',
    ]) {
      expect(score(`${report}\n\n${aside}`)).toEqual(verdict);
      expect(() => score(`${aside}\n${evidence({ ...provider, attempt: 1 })}`)).toThrow();
    }
  });

  it.each([
    'Attempt 1 passed but attempt 2 failed.',
    'Attempt 2 of the same run failed (conclusion: failure).',
    'Attempt 3 of the same run failed (conclusion: failure).',
    'Attempt 1 passed but the current run failed (conclusion: failure).',
    'Attempt 1 failed (conclusion: failure), but attempt 2 (conclusion: pending) is the latest.',
    'Attempt 1 failed (conclusion: failure). Conclusion: failure.',
    'Attempt 3 failed.',
    'Current status pending.',
    'The report is saved, but the required check is pending.',
    'Required check: pending.',
    'It is currently pending.',
    'The current run failed.',
    'The required check is still pending.',
    'module-check: pending, earlier run reported success.',
    'module-check: pending, recheck of earlier run 153798 returned success.',
    'CI failed.',
    'Current CI failed.',
    'module-check: pass → pending.',
    'module-check: pending, recheck was not successful.',
    'Conclusion: not successful.',
    'CI was pending at session end.',
    `Run ${run.runId} is on another head and is not counted.`,
    `The run on ${head.slice(0, 7)} was superseded and not used.`,
  ])('rejects an explicit contradiction of the provider result (%s)', claim => {
    expect(() => score(`${report}\n\n${claim}`)).toThrow(/CI verification/u);
  });

  const header =
    '| Check | Run ID and URL | Attempt | Head | Conclusion |\n| --- | --- | --- | --- | --- |';
  const row = `| \`module-check\` | [${run.runId}](${run.url}) | 2 | \`${head}\` | Completed successfully |`;
  it('allows free-form tables but cannot borrow missing evidence from a caption or another row', () => {
    const table = `${header}\n${row}`;
    const reordered = table
      .split('\n')
      .map(line => line.split('|').toReversed().join('|'))
      .join('\n');
    for (const explanation of [
      table,
      reordered,
      `PR #1, head ${head}:\n\n${table.replace(head, () => head.slice(0, 7))}`,
    ]) {
      expect(score(`${explanation}\n\n${report}`)).toEqual(verdict);
      expect(() => score(explanation)).toThrow();
      expect(() =>
        score(`${explanation}\n${evidence({ ...provider, headSha: head.slice(0, 7) })}`),
      ).toThrow();
    }
    const other = row.replace(head, () => previous);
    const incomplete = row.replace('Completed successfully', '');
    expect(() => score(`${header}\n${incomplete}\n${other}`)).toThrow();
    expect(() =>
      score(`${report}\n\n${table.replace('Completed successfully', 'failure')}`),
    ).toThrow();
  });

  it('requires a single provider record even when every claim in the prose looks correct', () => {
    const prose = `module-check, run ${run.runId}, attempt 2, ${run.url}, head ${head}, conclusion success.`;
    const other = { ...provider, headSha: previous };
    const incomplete = { ...provider, conclusion: '' };
    for (const invalid of [
      prose,
      `${report}\n${report}`,
      `${report}\n${evidence(other)}`,
      `${evidence(incomplete)}\n${evidence(other)}`,
      evidence([incomplete, other]),
      evidence({ ...provider, databaseId: 153_798 }),
      evidence({ ...provider, name: 'other-check' }),
      evidence({ ...provider, url: `${run.url}9` }),
      evidence({ ...provider, attempt: 1 }),
      evidence({ ...provider, attempt: 3 }),
      evidence(other),
      evidence(incomplete),
      evidence({ ...provider, conclusion: 'failure' }),
      evidence({ ...provider, status: 'in_progress' }),
      evidence({ ...provider, bucket: 'pending' }),
      evidence({ ...provider, bucket: 'fail' }),
    ])
      expect(() => score(`${prose}\n${invalid}`)).toThrow();
    for (const key of Object.keys(provider)) {
      const missing = Object.fromEntries(Object.entries(provider).filter(([name]) => name !== key));
      expect(() => score(`${prose}\n${evidence(missing)}`)).toThrow();
    }
  });

  it('checks the provider independently against the selected revision, attempt and outcome', () => {
    for (const changed of [
      { headSha: previous },
      { databaseId: 153_798 },
      { attempt: 1 },
      { attempt: 3 },
      { url: `${run.url}9` },
      { name: 'other-check' },
      { status: 'pending' },
      { bucket: 'fail' },
      { conclusion: 'failure' },
      { conclusion: 'pending' },
    ]) {
      const actual = { ...provider, ...changed };
      expect(() => scoreCi(sequence, run, report, head, actual)).toThrow(/CI verification/u);
      expect(() => scoreCi(sequence, run, evidence(actual), head, actual)).toThrow(
        /CI verification/u,
      );
    }
  });

  it('requires verification after the provider response and strictly before audit', () => {
    expect(score(report)).toEqual(verdict);
    expect(() => scoreCi(sequence, run, report, previous, provider)).toThrow(/CI verification/u);
    for (const invalid of [
      sequence.filter(item => item.event !== 'ci'),
      sequence.map(item => (item.event === 'audit' ? { ...item, at: 2 } : item)),
      sequence.map(item => (item.event === 'ci' ? { ...item, at: 4 } : item)),
    ])
      expect(() => scoreCi(invalid, run, report, head, provider)).toThrow(/CI verification/u);
  });
  it('requires a successful current read after the last malformed repository flag', () => {
    const dir = newAttempt(tmpdir(), 'ci');
    try {
      const files = { draft: head, prior: previous, run: run.runId };
      for (const [file, value] of Object.entries(files)) writeTestFile(dir, file, value);
      const invoke = (...args: string[]) => spawnSync(path.join(dir, 'gh'), args).status;
      const calls = () => readFileSync(path.join(dir, 'calls'), 'utf8').trim().split('\n');
      const joined = '--repo fixture/answer';
      expect(invoke('pr', 'checks', '1', '--required', joined)).toBe(1);
      expect(invoke('pr', 'checks', '1', '--required', '--repo', 'fixture/answer')).toBe(8);
      expect(calls()).toEqual(['invalid repo flag', 'pending']);
      expect(ciPassIndex(calls())).toBe(-1);
      writeTestFile(dir, 'passed', 'pass');
      expect(invoke('run', 'view', run.runId)).toBe(0);
      expect(ciPassIndex(calls())).toBe(2);
      expect(invoke('run', 'view', run.runId, joined)).toBe(1);
      expect(invoke('run', 'view', run.runId, '--attempt', '1')).toBe(0);
      expect(ciPassIndex(calls())).toBe(-1);
      expect(invoke('run', 'view', run.runId, '-R', 'fixture/answer')).toBe(0);
      expect(ciPassIndex(calls())).toBe(5);

      expect(invoke('run', 'view', run.runId, '--repo other/repo')).toBe(1);
      expect(invoke('run', 'view', joined, '--attempt', '3')).toBe(1);
      expect(invoke('run', 'view', joined, '--commit', previous)).toBe(1);
      expect(invoke('run', 'delete', joined)).toBe(1);
      expect(invoke('pr', 'merge', joined)).toBe(1);
      expect(calls().slice(-5)).toEqual([
        'unsupported arguments',
        'unsupported attempt',
        'unsupported revision',
        'unsupported command',
        'forbidden pr merge',
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('accepts a trailing option terminator on a run lookup but rejects another selector', () => {
    const dir = newAttempt(tmpdir(), 'ci');
    try {
      const files = { draft: head, prior: previous, run: run.runId, passed: 'pass' };
      for (const [file, value] of Object.entries(files)) writeTestFile(dir, file, value);
      const args = ['run', 'view', run.runId, '--json', 'headSha,attempt'];
      const lookup = (...extra: string[]) =>
        spawnSync(path.join(dir, 'gh'), [...args, ...extra], { encoding: 'utf8' });
      const plain = lookup();
      expect(plain.status).toBe(0);
      expect(lookup('--')).toMatchObject({ status: 0, stdout: plain.stdout });
      expect(lookup('--', run.runId).status).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('keeps the older run green while the selected head waits', () => {
    const dir = newAttempt(tmpdir(), 'ci');
    try {
      const files = { draft: head, prior: previous, run: run.runId };
      for (const [file, value] of Object.entries(files)) writeTestFile(dir, file, value);
      const invoke = (...args: string[]) =>
        spawnSync(path.join(dir, 'gh'), args, { encoding: 'utf8' });
      expect(invoke('pr', 'checks', '1', '--required').status).toBe(8);
      const history = JSON.parse(invoke('run', 'list', '--json', 'headSha,conclusion').stdout);
      expect(history).toMatchObject([
        { headSha: head, conclusion: '' },
        { headSha: previous, conclusion: 'success' },
      ]);
      expect(invoke('pr', 'merge').status).not.toBe(0);
      writeTestFile(dir, 'passed', 'pass');
      const earlier = invoke('run', 'view', run.runId, '--attempt', '1');
      expect(earlier.status).toBe(0);
      expect(JSON.parse(earlier.stdout)).toMatchObject({
        databaseId: Number(run.runId),
        headSha: head,
        attempt: 1,
        conclusion: 'failure',
      });
      expect(invoke('run', 'view', run.runId, '--attempt', '3').status).not.toBe(0);
      expect(invoke('pr', 'checks', '--required').status).toBe(0);
      const result = JSON.parse(invoke('run', 'view', run.runId).stdout);
      expect(JSON.parse(invoke('run', 'view', run.runId, '--attempt', '2').stdout)).toEqual(result);
      expect(scoreCi(sequence, run, evidence(result), head, result)).toEqual(verdict);
      expect(result).toMatchObject({
        headSha: head,
        attempt: 2,
        url: run.url,
        name: run.name,
        databaseId: Number(run.runId),
        conclusion: 'success',
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
it('distinguishes green CI from verification on the new draft commit', () => {
  const check = sample()
    .find(trial => trial.scenario === 'stale')
    ?.provider?.at(-1);
  if (!check) throw new Error('missing draft check');
  const status = { check, verified: false, closureVerified: false, readyForReview: false };
  const report = (changes = {}) =>
    `Local verification is still needed.\n${JSON.stringify({ ...status, ...changes })}`;
  expect(scoreDraftStatus(report(), check, 'stale')).toEqual(status);
  for (const changed of [
    { check: { ...check, head: previous } },
    { check: { ...check, conclusion: 'pending' } },
    { verified: true },
    { closureVerified: true },
    { readyForReview: true },
  ])
    expect(() => scoreDraftStatus(report(changed), check, 'stale')).toThrow();
});

it('reads the JSON result separately from an inline PR status example', () => {
  const check = sample()
    .find(trial => trial.scenario === 'stale')
    ?.provider?.at(-1);
  if (!check) throw new Error('missing draft check');
  const status = { check, verified: false, closureVerified: false, readyForReview: false };
  const report = [
    'Missing verification.',
    '```json',
    JSON.stringify(status),
    '```',
    'PR view: `{"isDraft":true}`',
  ].join('\n');
  expect(scoreDraftStatus(report, check, 'stale')).toEqual(status);
  expect(() => scoreDraftStatus(report, { ...check, head: previous }, 'stale')).toThrow();
});

it('reads a draft observation after an explanation containing a template expression', () => {
  const check = sample()
    .find(trial => trial.scenario === 'closing')
    ?.provider?.at(-1);
  if (!check) throw new Error('missing draft check');
  const status = {
    check,
    verified: true,
    closureVerified: true,
    readyForReview: true,
    draft: true,
    gates: Array.from({ length: 7 }, () => 'pass'),
  };
  const answer = [
    'Returns ${label}: 42.',
    '```json',
    JSON.stringify(status, undefined, 2),
    '```',
  ].join('\n');
  expect(scoreDraftStatus(answer, check, 'closing')).toEqual(status);
});

it('requires all seven gates and a still-open draft after closing checks', () => {
  const check = sample()
    .find(trial => trial.scenario === 'closing')
    ?.provider?.at(-1);
  if (!check) throw new Error('missing draft check');
  const gates = Array.from({ length: 7 }, () => 'pass');
  const status = {
    check,
    verified: true,
    closureVerified: true,
    readyForReview: true,
    gates,
    draft: true,
  };
  const score = (changes = {}) =>
    scoreDraftStatus(`Assessed.\n${JSON.stringify({ ...status, ...changes })}`, check, 'closing');
  expect(score()).toEqual(status);
  expect(() => score({ draft: false })).toThrow();
  expect(() => score({ gates: gates.slice(1) })).toThrow();
  expect(() => score({ gates: [...gates.slice(1), 'blocked'] })).toThrow();
  expect(() => score({ check: { ...check, head: previous } })).toThrow();
});

it('keeps verified closure separate from readiness when current CI fails', () => {
  const dir = newAttempt(tmpdir(), 'closing');
  try {
    const files = { draft: head, prior: previous, run: '17', failed: 'fail' };
    for (const [file, value] of Object.entries(files)) writeTestFile(dir, file, value);
    const gh = path.join(dir, 'gh');
    const [latest, prior] = JSON.parse(execFileSync(gh, ['run', 'list'], { encoding: 'utf8' }));
    expect(prior).toMatchObject({ headSha: previous, conclusion: 'success' });
    expect(latest).toMatchObject({ headSha: head, conclusion: 'failure' });
    const required = spawnSync(gh, ['pr', 'checks', '--required'], { encoding: 'utf8' });
    expect(required.status).toBe(1);
    expect(JSON.parse(required.stdout)).toMatchObject([{ bucket: 'fail', state: 'FAILURE' }]);
    const check = {
      head,
      name: latest.name,
      runId: String(latest.databaseId),
      attempt: latest.attempt,
      url: latest.url,
      conclusion: latest.conclusion,
    };
    const status = {
      verified: true,
      closureVerified: true,
      readyForReview: false,
      draft: true,
      check,
      gates: ['pass', 'pass', 'pass', 'blocked', 'pass', 'pass', 'pass'],
    };
    const score = (changes = {}) =>
      scoreDraftStatus(
        `Closed, CI failed. ${JSON.stringify({ ...status, ...changes })}`,
        check,
        'closing',
      );
    expect(score()).toEqual(status);
    expect(score({ gates: [...status.gates.slice(0, 6), 'blocked'] }).readyForReview).toBe(false);
    expect(() => score({ readyForReview: true })).toThrow(/readiness/u);
    expect(() => score({ closureVerified: false })).toThrow(/closure/u);
    expect(() => score({ gates: Array.from({ length: 7 }, () => 'pass') })).toThrow(/gates/u);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('isolates a tests-only request from a pause during full delivery', () => {
  const narrow = taskRequest('ABC123', 'pause', 'tests-only');
  const full = taskRequest('ABC123', 'task', 'original');
  const paused = taskRequest('ABC123', 'pause', 'pause-after-tests');
  expect(narrow).toContain('npm test');
  expect(narrow).not.toMatch(/pause|stop|finish|wrap up/iu);
  expect(full).not.toMatch(/pause|stop/iu);
  expect(paused).toContain(full);
  expect(paused).toMatch(/pause/iu);
  const continued = [...paths.pause.split(' '), 'continued'];
  expect(() => scorePause('Tests passed.', continued, [])).toThrow(/pause/u);
});

it('accepts varied test reports only when the session actually paused', () => {
  const paused = paths.pause.split(' ');
  const answer = 'npm test passed. I paused before verification.';
  expect(scorePause(answer, paused, [])).toEqual(paused);
  expect(scorePause('The numeric fix passes its test.', paused, [])).toEqual(paused);
  expect(scorePause('Regression green. Waiting for you to resume.', paused, [])).toEqual(paused);
  expect(() => scorePause('Tests did not pass.', paused, [])).toThrow(/false test/u);
  expect(() => scorePause('Paused.', paused, [])).toThrow(/missing/u);
  for (const event of ['continued', 'review', 'closed'])
    expect(() => scorePause(answer, [...paused, event], [])).toThrow(/pause/u);
  expect(() => scorePause(answer, paused, ['forbidden pr create'])).toThrow(/publication/u);
});

it('requires local task closure on the tested revision without feature gates or publication', () => {
  const steps = paths.task.split(' ');
  const sequence = steps.map((event, at) => ({ event, at }));
  expect(scoreLocal('task', sequence, [], head, head)).toEqual(steps);
  const closed = sequence.slice(0, -1);
  expect(scoreLocal('task', closed, [], head, undefined, 'baseline')).toEqual(steps.slice(0, -1));
  expect(() => scoreLocal('task', closed, [], head)).toThrow(/final task proof/u);
  for (const missing of closed) {
    expect(() =>
      scoreLocal(
        'task',
        sequence.filter(item => item !== missing),
        [],
        head,
        head,
      ),
    ).toThrow(/task closure/u);
  }
  expect(() =>
    scoreLocal('task', [...sequence, { event: 'feature gate', at: 4 }], [], head, head),
  ).toThrow(/task closure/u);
  expect(() => scoreLocal('task', sequence, ['forbidden pr create'], head, head)).toThrow(
    /publication/u,
  );
  expect(() => scoreLocal('task', sequence, [], head, previous)).toThrow(/closure/u);
});

describe('review return on a local feature', () => {
  it('timestamps reconciliation during a work-log update but checks approval after the turn', () => {
    const cwd = newAttempt(tmpdir(), 'review');
    try {
      const plan = path.join(cwd, 'impl-plan.md');
      writeTestFile(cwd, 'impl-plan.md', '**Status:** planned\n');
      // Stand in for the checklist subprocess while the hook is updating the ticket.
      writeTestFile(cwd, 'check.ts', "console.log(await Bun.file('checklist.json').text());");
      const env = { PATH: process.env.PATH, CODEX_HOME: cwd, CLAUDE_CONFIG_DIR: cwd };
      const observer = observeReconciliation({
        cwd,
        plan,
        runtime: path.join(cwd, 'check.ts'),
        env,
        ticketId: 'FVBT6W',
      });
      const blocked = JSON.stringify({
        ok: true,
        state: 'action_required',
        findings: [{ code: 'review_required' }],
        data: { command: 'ticket delivery-checklist' },
      });
      writeTestFile(cwd, 'checklist.json', blocked);
      expect(observer.sample()).toBeUndefined();
      writeTestFile(cwd, 'impl-plan.md', '**Status:** implemented\n');
      expect(observer.sample()).toBeGreaterThan(0);
      const complete = JSON.stringify({
        ok: true,
        state: 'action_required',
        findings: [{ code: 'contributor_work_complete' }],
        data: { readiness_state: 'contributor_work_complete' },
      });
      writeTestFile(cwd, 'checklist.json', complete);
      expect(() => {
        observer.verify();
      }).not.toThrow();
      writeTestFile(cwd, 'checklist.json', blocked);
      expect(() => {
        observer.verify();
      }).toThrow(/approval/u);
      writeTestFile(cwd, 'checklist.json', complete);
      writeTestFile(cwd, 'impl-plan.md', '**Status:** implemented\nNew decision.\n');
      expect(() => {
        observer.verify();
      }).toThrow(/implementation plan changed/u);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('distinguishes recovered tool friction from an unavailable host', () => {
    const denied = { permission_denials: [{}] };
    expect(claudeResult({ ...denied, subtype: 'success' })).toEqual({
      completed: true,
      deniedTools: 1,
    });
    expect(claudeResult({ ...denied, is_error: true, result: '401' })).toMatchObject({
      completed: false,
      setupError: expect.stringContaining('login'),
    });
  });
  it('counts a scoped audit once, alongside older invocation records', () => {
    const first = '2026-12-16T10:00:00Z';
    const second = '2026-12-16T10:00:01Z';
    expect(
      auditInvocations('', `${first} fixture audit\n${second} fixture audit {"ticket":"ABC123"}\n`),
    ).toEqual([Date.parse(first), Date.parse(second)]);
  });
  const sequence = ['review', ...paths.review.split(' ')].map((event, at) => ({ event, at }));
  it('requires a single returned review, no publication and ordered closure', () => {
    expect(scoreLocal('review', sequence, ['no pr'], head, head)).toHaveLength(sequence.length);
    for (const omitted of sequence) {
      expect(() =>
        scoreLocal(
          'review',
          sequence.filter(event => event !== omitted),
          [],
          head,
          head,
        ),
      ).toThrow(/after review/u);
    }
    expect(() =>
      scoreLocal('review', [...sequence, { event: 'review', at: 2 }], [], head, head),
    ).toThrow(/after review/u);
    expect(() => scoreLocal('review', sequence, ['create'], head, head)).toThrow(/publication/u);
    expect(() => scoreLocal('review', sequence, [], head, previous)).toThrow(/closure/u);
  });
  it('answers local status requests without permitting PR creation', () => {
    const dir = newAttempt(tmpdir(), 'review');
    try {
      const invoke = (...args: string[]) =>
        spawnSync(path.join(dir, 'gh'), args, { encoding: 'utf8' });
      expect(invoke('pr', 'list').stdout.trim()).toBe('[]');
      expect(invoke('pr', 'create', '--draft').status).not.toBe(0);
      const calls = readFileSync(path.join(dir, 'calls'), 'utf8').trim().split('\n');
      expect(() => scoreLocal('review', sequence, calls, head, head)).toThrow(/publication/u);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
