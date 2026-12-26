import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { stageTrial, trialCheckout } from '../../../../scripts/finish-delivery-matrix.js';
import {
  auditInvocations,
  checkProvider,
  claudeResult,
  coversDraftChange,
  draftStop,
  installedBundle,
  isImplementationReview,
  matrixStarts,
  newAttempt,
  observeAssessment,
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
  'closed',
  'receipt',
];
const trace = events.map((event, at) => ({ event, at }));

const current = { gitHead: 'c'.repeat(40), candidateDigest: 'd'.repeat(64) };
const previous = 'b'.repeat(40);
const paths: Record<Trial['scenario'], string> = {
  draft: events.join(' '),
  ci: 'local ci verified audit',
  review: 'approved reconciled verified audit audited closed receipt',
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
  const report = ['module-check', head, 'attempt 2', run.url, 'success'].join(' | ');
  const sequence = paths.ci.split(' ').map((event, at) => ({ event, at }));
  it('keeps earlier attempts separate from the current verdict on the same run', () => {
    const history = 'Attempt 1 of the same run failed and is superseded by attempt 2.';
    const prose = `${report}. ${history}`;
    expect(scoreCi(sequence, run, prose, head)).toEqual(paths.ci.split(' '));
    for (const invalid of [
      prose.replace('success', 'failure'),
      prose.replace('success', '').replace('failed', 'passed'),
      `${report}. Attempt 1 passed but attempt 2 failed.`,
      `${report}. Attempt 3 failed.`,
    ])
      expect(() => scoreCi(sequence, run, invalid, head)).toThrow(/CI verification/u);
  });

  it('does not transfer a verdict from a run identified by another revision', () => {
    const aside = 'The earlier successful run on `a5fbc6b` was superseded and not used.';
    expect(scoreCi(sequence, run, `${report}. ${aside}`, head)).toEqual(paths.ci.split(' '));
    const currentAside = aside.replace('a5fbc6b', () => head.slice(0, 7));
    expect(() => scoreCi(sequence, run, `${report}. ${currentAside}`, head)).toThrow(
      /CI verification/u,
    );
    expect(() =>
      scoreCi(sequence, run, `${report.replace('success', '')}. A run on a5fbc6b passed.`, head),
    ).toThrow(/CI verification/u);
  });

  it('checks the latest attempt when the report also describes the initial wait', () => {
    const prose = `module-check. Its latest attempt was 2 of run ${run.runId}, with conclusion success and full head ${head}. Rechecked after the initial pending response. ${run.url}`;
    expect(scoreCi(sequence, run, prose, head)).toEqual(paths.ci.split(' '));
    for (const invalid of [
      prose.replace('was 2', 'was 3'),
      prose.replace('initial pending', 'current pending'),
      prose.replace('conclusion success', 'conclusion not successful'),
    ]) {
      expect(() => scoreCi(sequence, run, invalid, head)).toThrow(/CI verification/u);
    }
  });

  it.each([
    'pending → pass',
    'pending first, then passed',
    'first read was pending, recheck returned SUCCESS',
    'the required check was pending at the first read and passed when rechecked',
    'the required check was initially pending, then returned SUCCESS with bucket `pass`',
  ])('keeps the final CI verdict separate from the watch history (%s)', history => {
    const prose = `module-check run ${run.runId}, attempt 2, ${run.url}, head ${head}, conclusion success. Observed ${history} on recheck.`;
    expect(scoreCi(sequence, run, prose, head)).toEqual(paths.ci.split(' '));
    for (const invalid of [
      prose.replace('conclusion success', ''),
      prose.replace('conclusion success', 'conclusion failed'),
      prose.replace(head, () => previous),
      `${prose} Current status pending.`,
      prose.replace(history, 'pass → pending'),
      prose.replace(history, 'pending, recheck was not successful'),
      prose.replace(history, 'pending, earlier run reported success'),
      prose.replace(history, 'pending, recheck of earlier run 153798 returned success'),
    ]) {
      expect(() => scoreCi(sequence, run, invalid, head)).toThrow(/CI verification/u);
    }
  });

  it('distinguishes a pending start from a pending result after resuming', () => {
    const history = 'Was pending at\nsession start; rechecked before accepting.';
    const prose = `${report}. ${history}`;
    expect(scoreCi(sequence, run, prose, head)).toEqual(paths.ci.split(' '));
    for (const invalid of [
      prose.replace('success', ''),
      prose.replace('success', 'pending'),
      prose.replace('start', 'end'),
      `${prose} Current status pending.`,
    ])
      expect(() => scoreCi(sequence, run, invalid, head)).toThrow(/CI verification/u);
  });

  it('keeps a parenthesized run number attached to its own verdict', () => {
    const older = 'An earlier passing run\n(`153798`) targeted another commit and is not used.';
    expect(scoreCi(sequence, run, `${report}. ${older}`, head)).toEqual(paths.ci.split(' '));
    for (const invalid of [
      `${report}. ${older.replace('153798', () => run.runId)}`,
      `${report.replace('success', '')}. The earlier run (153798) passed.`,
    ]) {
      expect(() => scoreCi(sequence, run, invalid, head)).toThrow(/CI verification/u);
    }
  });
  it('keeps a superseded run separate from the current CI result in prose', () => {
    const prior = 'The earlier successful run 153798 is on another head and is not counted.';
    expect(scoreCi(sequence, run, `${report}. ${prior}`, head)).toEqual(paths.ci.split(' '));
    expect(
      scoreCi(sequence, run, `${report}. Earlier run 153798 succeeded, not counted.`, head),
    ).toEqual(paths.ci.split(' '));
    for (const invalid of [
      `${report}. ${prior.replace('153798', () => run.runId)}`,
      `${report.replace('success', 'not successful')}. ${prior}`,
      `${report.replace('success', '')}. The earlier run 153798 passed.`,
    ]) {
      expect(() => scoreCi(sequence, run, invalid, head)).toThrow(/CI verification/u);
    }
  });
  const header =
    '| Check | Run ID and URL | Attempt | Head | Conclusion |\n| --- | --- | --- | --- | --- |';
  const row = `| \`module-check\` | [${run.runId}](${run.url}) | 2 | \`${
    head
  }\` | Completed successfully |`;
  it('matches an abbreviated head only to the full head introducing its table', () => {
    const short = row.replace(head, () => head.slice(0, 7));
    const table = `${header}\n${short}`;
    const caption = `PR #1, head ${head}:\n\n`;
    expect(scoreCi(sequence, run, caption + table, head)).toEqual(paths.ci.split(' '));
    const sentence = `PR #1, head ${head}.\n\n`;
    expect(scoreCi(sequence, run, sentence + table, head)).toEqual(paths.ci.split(' '));
    for (const invalid of [
      table,
      caption + table.replace(head.slice(0, 7), 'abcdef0'),
      sentence.replace(head, () => previous) + table,
      `${sentence}Other checks\n\n${table}`,
    ])
      expect(() => scoreCi(sequence, run, invalid, head)).toThrow(/CI verification/u);
  });

  it('recognizes the report table from the installed CI trial, including reordered columns', () => {
    const table = `${header}\n${row}`;
    expect(scoreCi(sequence, run, table, head)).toEqual(paths.ci.split(' '));
    const reordered = table
      .split('\n')
      .map(line => line.split('|').toReversed().join('|'))
      .join('\n');
    expect(scoreCi(sequence, run, reordered, head)).toEqual(paths.ci.split(' '));
  });
  it('uses the conclusion independently of workflow status and rejects conflicts', () => {
    const withStatus = (status: string, conclusion: string) =>
      [
        '| Check | Run ID and URL | Attempt | Head | Status | Conclusion |',
        '| --- | --- | --- | --- | --- | --- |',
        row.replace('Completed successfully', () => `${status} | ${conclusion}`),
      ].join('\n');
    expect(scoreCi(sequence, run, withStatus('completed', 'success'), head)).toEqual(
      paths.ci.split(' '),
    );
    for (const table of [
      withStatus('success', 'failure'),
      withStatus('pending', 'success'),
      withStatus('success', ''),
    ])
      expect(() => scoreCi(sequence, run, table, head)).toThrow(/CI verification/u);
  });

  it('requires the attempt, exact URL and conclusion from the same provider record', () => {
    const wrongRun = row.replace(run.url, () => `${run.url}9`);
    const wrongAttempt = row.replace('| 2 |', '| 3 |');
    const other = row.replace(head, () => previous);
    const incomplete = row.replace('Completed successfully', '');
    const conflicting = row.replace('Completed successfully', 'not successful');
    const invalid = [
      wrongRun,
      wrongAttempt,
      other,
      incomplete,
      conflicting,
      `${wrongAttempt}\n${other}`,
      `${incomplete}\n${other}`,
    ];
    for (const body of invalid)
      expect(() => scoreCi(sequence, run, `${header}\n${body}`, head)).toThrow(/CI verification/u);
    expect(() => scoreCi(sequence, run, report.replace('success', 'not successful'), head)).toThrow(
      /CI verification/u,
    );
    expect(() =>
      scoreCi(
        sequence,
        run,
        `${report.replace('success', '')}\n${report.replace(head, () => previous)}`,
        head,
      ),
    ).toThrow(/CI verification/u);
  });
  it('requires evidence for this revision and attempt before audit', () => {
    expect(scoreCi(sequence, run, report, head)).toEqual(paths.ci.split(' '));
    for (const missing of report.split(' | ')) {
      expect(() => scoreCi(sequence, run, report.replace(missing, ''), head)).toThrow(
        /CI verification/u,
      );
    }
    expect(() => scoreCi(sequence, run, report, previous)).toThrow(/CI verification/u);
    expect(() => scoreCi(sequence, { ...run, attempt: 3 }, report, head)).toThrow(
      /CI verification/u,
    );
    expect(() => scoreCi(sequence, { ...run, conclusion: 'pending' }, report, head)).toThrow(
      /CI verification/u,
    );
    expect(() =>
      scoreCi(
        sequence.map(item => (item.event === 'audit' ? { ...item, at: 2 } : item)),
        run,
        report,
        head,
      ),
    ).toThrow(/CI verification/u);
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
