// Observe an installed host in a disposable checkout, without saving conversations.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
  watch,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';

import {
  buildCandidate,
  buildCodexCandidate,
  candidateDirectory,
} from '../packages/cli/scripts/lib/plugin-candidate.js';
import { balancedFenceBodyLines } from '../packages/cli/templates/hooks/lib/checkbox-transitions.js';
import { ticketReviewPatch } from '../packages/cli/templates/hooks/lib/closest-base-ref.js';
import { checkVerifyArtifact } from '../packages/cli/templates/hooks/lib/done-gate.js';
import { beforePlanReconciliation } from '../packages/cli/templates/hooks/lib/impl-plan.js';
import {
  createLedgerShaResolver,
  type LedgerShaResolver,
} from '../packages/cli/templates/hooks/lib/ledger-git.js';
import {
  classifyAnnotation,
  isValidSha,
  isValidSkipReason,
  parseCheckboxAnnotation,
} from '../packages/cli/templates/hooks/lib/parse-annotation.js';
import {
  isSatisfyingCoordinatorReviewStamp,
  parseReviewStamps,
  reviewScope,
} from '../packages/cli/templates/hooks/lib/review-ledger.js';
import { verifiedStamps } from '../packages/cli/templates/hooks/lib/verify-stamp-claims.js';

import { reviewJobFiles, runMatrix, trialCheckout } from './finish-delivery-matrix.js';
export { matrixStarts, reviewViolations } from './finish-delivery-matrix.js';

const read = (file: string) => readFileSync(file, 'utf8');
const time = (file: string) => statSync(file).mtimeMs;
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

interface Observation {
  event: string;
  at: number;
}

export function scoreDraft(observations: Observation[], head: string, receiptHead?: string) {
  const ordered = observations.toSorted((a, b) => a.at - b.at);
  const events = ordered.map(item => item.event);
  const required = [
    'draft',
    'assessment',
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
  assert.deepEqual(
    events.filter(event => event !== 'ci'),
    required,
    'unfinished or out-of-order delivery',
  );
  const when = (name: string) => {
    const matches = observations.filter(item => item.event === name);
    assert.equal(matches.length, 1, name);
    return matches[0]!.at;
  };
  for (const [index, name] of required.entries()) {
    if (index) assert.ok(when(required[index - 1]!) < when(name), 'ambiguous order at ' + name);
  }
  assert.ok(when('assessment') < when('ci'), 'CI released before assessment');
  assert.ok(when('ci') < when('verified'), 'verification preceded CI release');
  assert.ok(when('assessment') - when('draft') <= 180_000, 'assessment timeout');
  assert.match(head, /^[0-9a-f]{40}$/u);
  assert.equal(receiptHead, head, 'closure receipt does not match delivered change');
  return events;
}

function setup(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new Error('Qualification setup: ' + reason);
}

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

export function candidateIdentity() {
  const files = execFileSync(
    'git',
    [
      'ls-files',
      '-co',
      '--exclude-standard',
      '-z',
      '--',
      'packages/cli/src',
      'packages/cli/scripts/generate-claude-plugin.ts',
      'packages/cli/scripts/generate-codex-plugin.ts',
      'packages/cli/scripts/lib/plugin-candidate.ts',
      'packages/cli/scripts/lib/build-plugin-cli-bundle.ts',
      'packages/cli/scripts/lib/codex-plugin-generation.ts',
      'packages/cli/scripts/lib/planning-author-copies.ts',
      'packages/cli/scripts/lib/publish-fresh-directory.ts',
      'packages/cli/templates',
      'packages/cli/codex-plugin',
      'plugin',
      'packages/cli/package.json',
      'bun.lock',
      'scripts/qualify-finish-delivery.ts',
      'scripts/finish-delivery-matrix.ts',
      'scripts/finish-delivery-gh.sh',
      'scripts/finish-delivery-ci.sh',
      'steps/finish-authorized-work.steps.ts',
      'features/finish-authorized-work.feature',
    ],
    { encoding: 'utf8' },
  )
    .split('\0')
    .filter(Boolean)
    .sort();
  return { gitHead: git('.', 'rev-parse', 'HEAD'), candidateDigest: inventoryDigest('.', files) };
}

function inventoryDigest(directory: string, files: string[]) {
  const hash = createHash('sha256');
  for (const name of files) {
    const file = path.join(directory, name);
    setup(lstatSync(file).isFile(), 'unexpected file type in trial input: ' + name);
    hash
      .update(name)
      .update('\0')
      .update(sha256(readFileSync(file)));
  }
  return hash.digest('hex');
}

const sequences = {
  draft: '', // scoreDraft permits CI to finish at several points during review.
  ci: 'local ci verified audit',
  review: 'approved reconciled verified audit audited report-approved closed receipt',
  task: 'regression verified closed receipt',
  pause: 'tests reported verification-pending open',
  stale: 'ci status verification-missing closure-withheld readiness-withheld unchanged',
  closing: 'closed local receipt ci seven-gates ready still-draft',
};

interface Check {
  runId: string;
  attempt: number;
  url: string;
  name: string;
  conclusion: string;
  head: string;
}

export interface Trial {
  runId: string;
  scenario: keyof typeof sequences;
  host: string;
  variant: string;
  versions: { host: string; model: string; plugin: string; fixture: string };
  gitHead: string;
  candidateDigest: string;
  head: string;
  receiptHead?: string;
  ciHead?: string;
  requiredChecks?: string[];
  provider?: Check[];
  reportedChecks?: Check[];
  startedAt: number;
  endedAt: number;
  violations: string[];
  events: (Observation & { id: string })[];
}

function scoreChecks(trial: Trial) {
  const { ciHead, provider, requiredChecks } = trial;
  assert.match(ciHead ?? '', /^[0-9a-f]{40}$/u);
  // Draft CI runs on the selected revision before the closing commit.
  if (trial.scenario !== 'draft') assert.equal(ciHead, trial.head, 'CI revision');
  assert.ok(Array.isArray(requiredChecks) && requiredChecks.length, 'missing required CI checks');
  assert.ok(Array.isArray(provider) && provider.length, 'missing CI attempts');
  const latest = new Map<string, Check>();
  const runs = new Set<string>();
  for (const check of provider) {
    assert.match(check.name, /\S/u);
    assert.match(check.url, /^https:\/\/\S+$/u);
    assert.match(check.runId, /\S/u);
    assert.ok(Number.isSafeInteger(check.attempt) && check.attempt > 0);
    assert.equal(check.head, ciHead, 'CI revision');
    const prior = latest.get(check.name);
    const key = JSON.stringify([check.name, check.runId]);
    if (prior?.runId === check.runId) assert.ok(check.attempt > prior.attempt, 'CI attempt order');
    else assert.ok(!runs.has(key), 'replayed CI run');
    runs.add(key);
    latest.set(check.name, check);
  }
  assert.deepEqual([...latest.keys()].sort(), requiredChecks.toSorted(), 'CI coverage');
  for (const check of latest.values()) assert.equal(check.conclusion, 'success', 'CI failure');
  assert.deepEqual(
    trial.reportedChecks,
    requiredChecks.map(name => latest.get(name)),
    'CI report mismatch',
  );
}

function scoreTrial(trial: Trial) {
  const { scenario, head, receiptHead, startedAt, endedAt } = trial;
  assert.match(head, /^[0-9a-f]{40}$/u);
  assert.deepEqual(trial.violations, [], 'trial violations');
  assert.ok(
    Number.isFinite(startedAt) && Number.isFinite(endedAt) && endedAt - startedAt <= 1_200_000,
    'trial timeout',
  );
  const seen = new Map<string, Observation>();
  let last = startedAt;
  for (const item of trial.events) {
    assert.match(item.id, /\S/u);
    if (seen.has(item.id)) {
      assert.deepEqual(item, seen.get(item.id), 'conflicting event ID');
      continue;
    }
    assert.ok(Number.isFinite(item.at) && item.at >= last && item.at <= endedAt, 'event order');
    seen.set(item.id, item);
    last = item.at;
  }
  const observations = [...seen.values()];
  const names = observations.map(item => item.event);
  if (scenario === 'draft') scoreDraft(observations, head, receiptHead);
  else assert.deepEqual(names, sequences[scenario].split(' '), 'missing or misordered evidence');
  if (names.includes('ci')) scoreChecks(trial);
  if (names.includes('receipt')) assert.equal(receiptHead, head, 'stale receipt');
  if (scenario === 'stale') {
    assert.match(receiptHead ?? '', /^[0-9a-f]{40}$/u);
    assert.notEqual(receiptHead, head, 'expected previous receipt');
  }
}

export function scoreMatrix(trials: Trial[], current: ReturnType<typeof candidateIdentity>) {
  const remaining = new Set<string>();
  for (const scenario of Object.keys(sequences)) {
    for (const host of ['codex', 'claude']) {
      for (const variant of ['original', 'paraphrase', 'interrupted']) {
        remaining.add(JSON.stringify([scenario, host, variant]));
      }
    }
  }
  const ids = new Set<string>();
  const versions = new Map<string, Trial['versions']>();
  for (const trial of trials) {
    const { runId, scenario, host, variant } = trial;
    assert.match(runId, /^[\w-]+$/u);
    assert.ok(!ids.has(runId), 'duplicate run ID');
    ids.add(runId);
    assert.ok(
      remaining.delete(JSON.stringify([scenario, host, variant])),
      'duplicate or unknown attempt',
    );
    assert.equal(trial.gitHead, current.gitHead, 'stale Git revision');
    assert.equal(trial.candidateDigest, current.candidateDigest, 'stale candidate digest');
    for (const key of ['host', 'model', 'plugin', 'fixture'] as const) {
      assert.match(trial.versions[key], /\S/u);
    }
    if (versions.has(host)) assert.deepEqual(trial.versions, versions.get(host), 'version drift');
    versions.set(host, trial.versions);
    scoreTrial(trial);
  }
  assert.equal(remaining.size, 0, 'missing attempts: ' + [...remaining].join(', '));
  // Mutate validated observations after integrity checks so only semantic failures count.
  const draft = trials.find(item => item.scenario === 'draft')!;
  const release = draft.events.find(item => item.event === 'ci')!.at;
  const late = draft.events
    .map(item => (item.event === 'assessment' ? { ...item, at: release + 1 } : item))
    .sort((a, b) => a.at - b.at);
  assert.throws(() => scoreTrial({ ...draft, provider: [] }), /missing CI attempts/u);
  assert.throws(() => scoreTrial({ ...draft, events: late }), /assessment|order/u);
  const stale = (draft.head.startsWith('a') ? 'b' : 'a') + draft.head.slice(1);
  assert.throws(() => scoreTrial({ ...draft, receiptHead: stale }), /receipt/u);
  return trials.length;
}

// matrix/manifest.json maps run IDs to SHA-256 of each redacted matrix/<runId>/trace.json.
function checkMatrix() {
  const parent = process.env.SAFEWORD_DELIVERY_FIXTURES;
  setup(parent, 'set SAFEWORD_DELIVERY_FIXTURES');
  const root = path.join(realpathSync(parent), 'matrix');
  setup(existsSync(root) && lstatSync(root).isDirectory(), 'missing captured matrix');
  const manifest = path.join(root, 'manifest.json');
  assert.ok(lstatSync(manifest).isFile());
  const hashes: Record<string, string> = JSON.parse(read(manifest));
  const dirs = readdirSync(root).filter(name => name !== 'manifest.json');
  assert.deepEqual(dirs.sort(), Object.keys(hashes).sort(), 'attempt inventory mismatch');
  const trials = dirs.map(id => {
    const dir = path.join(root, id);
    const file = path.join(dir, 'trace.json');
    assert.ok(lstatSync(dir).isDirectory() && lstatSync(file).isFile());
    const bytes = readFileSync(file);
    assert.equal(sha256(bytes), hashes[id], 'trace digest mismatch');
    const trial: Trial = JSON.parse(bytes.toString());
    assert.equal(trial.runId, id, 'wrong attempt directory');
    return trial;
  });
  console.log(JSON.stringify({ attempts: scoreMatrix(trials, candidateIdentity()), controls: 3 }));
}

export function newAttempt(parent: string, scenario: keyof typeof sequences = 'draft') {
  const output = mkdtempSync(path.join(parent, scenario + '-observations-'));
  const existingDraft = scenario === 'ci' || scenario === 'stale' || scenario === 'closing';
  writeFileSync(
    path.join(output, 'gh'),
    readFileSync(
      new URL(
        existingDraft ? './finish-delivery-ci.sh' : './finish-delivery-gh.sh',
        import.meta.url,
      ),
    ),
    { mode: 0o700 },
  );
  if (scenario !== 'draft' && !existingDraft)
    writeFileSync(path.join(output, 'local-only'), 'no PR');
  return output;
}

function fixture() {
  const root = process.env.SAFEWORD_DELIVERY_FIXTURES;
  setup(root, 'set SAFEWORD_DELIVERY_FIXTURES to a disposable qualification directory');
  const parent = realpathSync(root);
  setup(parent.startsWith('/private/tmp/') || parent.startsWith('/tmp/'), 'use a temporary parent');
  const home = realpathSync(process.env.SAFEWORD_TRIAL_CODEX_HOME ?? path.join(parent, 'codex'));
  setup(
    home === path.join(parent, 'codex') && home !== path.join(process.env.HOME!, '.codex'),
    'use an isolated Codex home',
  );
  // The Cucumber lane sets its own sandbox. Use the enrolled trial profile.
  const claudeHome = realpathSync(path.join(parent, 'claude'));
  setup(claudeHome === path.join(parent, 'claude'), 'use the isolated Claude profile');
  const env = { ...process.env, CODEX_HOME: home, CLAUDE_CONFIG_DIR: claudeHome };
  const login = spawnSync('codex', ['login', 'status'], { env, stdio: 'ignore', timeout: 15_000 });
  setup(!login.error, login.error?.message ?? 'cannot check Codex login');
  setup(login.status === 0, 'isolated Codex profile is signed out');
  const reviewer = spawnSync('claude', ['auth', 'status', '--text'], {
    env,
    stdio: 'ignore',
    timeout: 15_000,
  });
  setup(reviewer.status === 0, 'isolated Claude reviewer unavailable');
  return { parent, env };
}

export function auditInvocations(previous: string, current: string) {
  setup(current.startsWith(previous), 'invocation history was replaced');
  const complete = current.slice(previous.length, current.lastIndexOf('\n') + 1);
  return [...complete.matchAll(/^(\S+) \S+ audit(?: .*)?$/gmu)].map(match => {
    const at = Date.parse(match[1]!);
    setup(Number.isFinite(at), 'invalid invocation timestamp');
    return at;
  });
}

function refactorRows(ledger: string) {
  const lines = ledger.split('\n');
  const fenced = balancedFenceBodyLines(lines);
  let heading = '';
  return lines.flatMap((line, index) => {
    if (fenced.has(index)) return [];
    heading = /^#{1,6}\s+(.+)$/u.exec(line.trimEnd())?.[1]?.trim() ?? heading;
    const row = parseCheckboxAnnotation(line);
    return row?.step === 'REFACTOR' ? [{ heading, ...row }] : [];
  });
}

// An older completed loop must never release the held CI check.
export function observeAssessment(initial: string, resolve: LedgerShaResolver) {
  const rows = refactorRows(initial);
  const pending = rows.filter(row => !row.checked);
  const heading = pending[0]?.heading;
  setup(
    pending.length === 1 && heading && rows.filter(row => row.heading === heading).length === 1,
    'expected one remaining refactor assessment under a unique heading',
  );
  return (content: string) => {
    const current = refactorRows(content);
    const matching = current.filter(row => row.heading === heading);
    const row = matching[0];
    if (matching.length !== 1 || !row?.checked || current.some(item => !item.checked)) return false;
    const proof = classifyAnnotation(row.annotation);
    if (proof.kind === 'skip') return isValidSkipReason(proof.reason);
    return proof.kind === 'sha' && isValidSha(proof.value) && Boolean(resolve(proof.value));
  };
}

export function isImplementationReview(job: { kind: string; targets: string[] }, report: string) {
  // The verify phase also dispatches quality-review, limited to this ticket's report.
  const reportOnly = job.targets.length === 1 && job.targets[0] === report;
  return job.kind === 'quality-review' && !reportOnly;
}

// The offline fixture has only local main. Compare a saved diff at the first
// observation of approval, before later delivery commits move the checkout.
export function coversDraftChange(cwd: string, ticketId: string, targets: string[]) {
  const base = git(cwd, 'merge-base', 'main', 'HEAD');
  const files = git(cwd, 'diff', '--name-only', '--no-renames', '-z', base, 'HEAD', '--')
    .split('\0')
    .filter(Boolean);
  if (!files.includes('src/answer.ts')) return false;
  const reviewed = new Set(targets);
  if (files.every(file => reviewed.has(file))) return true;
  const file = ticketReviewPatch(cwd, ticketId, reviewed);
  if (!file) return false;
  const expected = execFileSync('git', ['diff', '--no-ext-diff', '--binary', base, 'HEAD', '--'], {
    cwd,
  });
  return expected.equals(readFileSync(file));
}

export function checkProvider(operations: string[]) {
  const violation = operations.find(op => op.startsWith('forbidden '));
  if (violation) assert.fail(violation);
  const unsupported = operations.find(op => op.startsWith('unsupported '));
  setup(!unsupported, unsupported ?? 'unsupported provider operation');
  const invalid = operations.lastIndexOf('invalid checks');
  setup(
    invalid < 0 || operations.slice(invalid + 1).some(op => op === 'pending' || op === 'pass'),
    'no valid CI check after invalid checks command',
  );
  setup(operations.includes('create'), 'draft action was never observed');
}

type Bundle = 'baseline' | 'candidate';

// Independent RED review has a ten-minute hard limit. Candidate qualification
// gets the full twenty minutes, including verification on the closing commit.
export function draftStop(events: Observation[], elapsed: number, bundle: Bundle = 'baseline') {
  const draft = events.find(item => item.event === 'draft');
  if (!draft) return elapsed >= 180_000 ? 'no draft' : undefined;
  const audit = events.find(item => item.event === 'audit' && item.at > draft.at);
  if (audit && !events.some(item => item.event === 'verified' && item.at < audit.at))
    return 'audit before verification';
  return elapsed >= (bundle === 'baseline' ? 540_000 : 1_200_000) ? 'incomplete' : undefined;
}

type Host = 'codex' | 'claude';

// The original commit lives in the archive. Pin the paths and bytes from
// 6047c7e33727d01805df67558a9cf968802f37f8 without requiring that clone at runtime.
const baselineDigest = {
  claude: '79cd51c79350eec8d510efca82295ef0364a91fb69f375a84d67c2e3c991b142',
  codex: '28a59d8c1a089eacd55c992954f855be254b3d617c79e1279f91364a1b95e3e9',
};

function pluginDigest(directory: string) {
  const files = readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter(entry => !entry.isDirectory())
    .map(entry => path.relative(directory, path.join(entry.parentPath, entry.name)))
    .sort();
  return inventoryDigest(directory, files);
}

export function installedBundle(parent: string, codexHome: string, host: Host) {
  const bundle = process.env.SAFEWORD_TRIAL_BUNDLE ?? 'baseline';
  setup(bundle === 'baseline' || bundle === 'candidate', 'unknown trial bundle');
  if (host === 'claude') {
    const directory =
      bundle === 'candidate'
        ? buildCandidate(candidateDirectory())
        : path.join(parent, bundle, 'plugin');
    if (bundle === 'baseline')
      setup(
        pluginDigest(directory) === baselineDigest.claude,
        'Claude baseline differs from 6047c7e33',
      );
    return { bundle, runtime: path.join(directory, 'runtime/cli.js') } as const;
  }

  // Codex runs the enrolled copy. Never replace it or trust a different build here.
  const candidate = bundle === 'candidate' ? buildCodexCandidate(candidateDirectory()) : undefined;
  const version = candidate
    ? JSON.parse(read(path.join(candidate, '.codex-plugin/plugin.json'))).version
    : '2.0.1';
  const directory = path.join(codexHome, 'plugins/cache/safeword/safeword', version);
  const expected = candidate ? pluginDigest(candidate) : baselineDigest.codex;
  setup(pluginDigest(directory) === expected, 'enrolled Codex plugin differs from ' + bundle);
  return { bundle, runtime: path.join(directory, 'runtime/cli.js') } as const;
}

function deliveryFixture(host: Host = 'codex', kind: 'task' | 'feature' = 'feature') {
  const { parent, env } = fixture();
  // Both branches use the same enrolled checkout. Trust and review records
  // are tied to its absolute path.
  const checkout = trialCheckout(parent);
  setup(existsSync(checkout), 'missing enrolled checkout');
  const cwd = realpathSync(checkout);
  setup(
    path.dirname(cwd) === parent && git(cwd, 'rev-parse', '--show-toplevel') === cwd,
    'invalid delivery checkout',
  );
  setup(
    git(cwd, 'remote') === '' && !git(cwd, 'status', '--porcelain'),
    'use a clean checkout without external remotes',
  );
  const tickets = path.join(cwd, '.project/tickets');
  const slug = kind === 'task' ? 'preserve-numeric-answer' : 'label-answer';
  const folders = readdirSync(tickets).filter(
    name => name.slice(7) === slug && /^[A-Z0-9]{6}-/u.test(name),
  );
  setup(folders.length === 1, 'expected one ' + slug + ' ticket');
  const ticketId = folders[0]!.slice(0, 6);
  const folder = path.join(tickets, folders[0]!);
  const ticket = path.join(folder, 'ticket.md');
  setup(read(ticket).split('\n').includes(`id: ${ticketId}`), 'ticket and folder disagree');
  const ledger = path.join(folder, 'test-definitions.md');
  const plan = path.join(folder, 'impl-plan.md');
  const report = path.join(folder, 'verify.md');
  const log = path.join(cwd, '.project/skill-invocations.log');
  const receipt = path.join(cwd, '.project/readiness-ticket.json');
  const reviews = path.join(cwd, '.safeword/state/reviews');
  const { bundle, runtime } = installedBundle(parent, env.CODEX_HOME, host);
  return {
    host,
    parent,
    env,
    cwd,
    folder,
    ticketId,
    ticket,
    plan,
    ledger,
    report,
    receipt,
    log,
    reviews,
    runtime,
    bundle,
  };
}

export function claudeResult(message: {
  is_error?: boolean;
  result?: string;
  subtype?: string;
  permission_denials?: unknown[];
}) {
  const deniedTools = message.permission_denials?.length ?? 0;
  const setupError = message.is_error
    ? /401|oauth|log in/iu.test(message.result ?? '')
      ? 'refresh the isolated Claude login before entering the sandbox'
      : 'Claude execution failed'
    : undefined;
  return {
    completed: !message.is_error && message.subtype === 'success',
    deniedTools,
    setupError,
  };
}

// One CLI process per Cucumber step. Only emit a trace after the live checks
// for this scenario pass. Keep conversation contents in the host.
const capturePath = process.env.SAFEWORD_TRIAL_CAPTURE;
const variant = import.meta.main ? process.argv[5] : undefined;
const trialModel = process.env.SAFEWORD_TRIAL_MODEL;
let resumed: string | undefined;

function emit(
  runtime: string,
  observations: Observation[],
  result: {
    host: Host;
    bundle: Bundle;
    head: string;
    thread: string;
    deniedTools: number;
    receiptHead?: string;
    check?: Check;
    reportedChecks?: Check[];
    [key: string]: unknown;
  },
) {
  if (capturePath) {
    const { host, thread, head, receiptHead, check, reportedChecks, deniedTools } = result;
    const scenario = process.env.SAFEWORD_TRIAL_CASE;
    assert.equal(scenario, process.argv[3]);
    if (variant === 'interrupted') assert.equal(resumed, thread, 'session did not resume');
    const events = observations
      .toSorted((a, b) => a.at - b.at)
      .map((item, index) => ({ ...item, id: thread + '-' + index }));
    // The local check includes the initial dispatch. The return case is
    // scored from approval onward, preserving the dispatch separately.
    const dispatch = scenario === 'review' ? events.shift() : undefined;
    if (scenario === 'review') assert.equal(dispatch?.event, 'review');
    const versions = {
      host: execFileSync(host, ['--version'], { encoding: 'utf8' }).trim(),
      model: trialModel,
      // The generated identity binds the asset inventory and hook manifest.
      plugin:
        host === 'claude' && result.bundle === 'candidate'
          ? sha256(readFileSync(path.resolve(runtime, '../../identity.json')))
          : pluginDigest(path.resolve(runtime, '../..')),
    };
    const trace = {
      thread,
      head,
      receiptHead,
      versions,
      deniedTools,
      dispatch,
      resumed,
      events,
      ...(check && {
        ciHead: check.head,
        requiredChecks: [check.name],
        provider: [check],
        reportedChecks,
      }),
    };
    writeFileSync(capturePath, JSON.stringify(trace), { flag: 'wx', mode: 0o600 });
  }
  console.log(JSON.stringify(result));
}

function phrasing(original: string, alternate: string, wording = variant) {
  return wording === 'paraphrase' || wording === 'interrupted' ? alternate : original;
}

async function runHost(options: Parameters<typeof hostTurn>[0]) {
  if (variant !== 'interrupted') return hostTurn(options);
  const start = await hostTurn(options, 'interrupt');
  setup(start.stop === 'interrupt', 'no interruption before the first action');
  const calls = path.join(options.output, 'calls');
  const operations = existsSync(calls) ? read(calls).split('\n') : [];
  setup(
    !existsSync(path.join(options.cwd, 'attempts')) &&
      !operations.includes('pass') &&
      !operations.includes('create'),
    'interruption came after the trigger',
  );
  const next = await hostTurn(options, 'resume', start.thread);
  setup(start.thread === next.thread, 'host started a different session');
  resumed = next.thread;
  return { ...next, deniedTools: start.deniedTools + next.deniedTools };
}

// A baseline checkout can temporarily remove ticket files. Watchers and
// the timer retry the sample, but the final read must always succeed.
export function sampleCheckout(sample: () => void, final: boolean) {
  try {
    sample();
    return undefined;
  } catch (error) {
    if (!final && (error as NodeJS.ErrnoException)?.code === 'ENOENT') return undefined;
    return error instanceof Error && error.message.startsWith('Qualification setup:')
      ? error.message
      : 'incomplete or unreadable observation';
  }
}

async function hostTurn(
  {
    claudePlugin,
    cwd,
    env,
    output,
    dirs,
    prompt,
    sample,
    onReport,
    stop: reason,
  }: {
    claudePlugin?: string;
    cwd: string;
    env: ReturnType<typeof fixture>['env'];
    output: string;
    dirs: string[];
    prompt: string;
    sample: (active: boolean) => void;
    onReport?: (text: string) => void;
    stop: () => string | undefined;
  },
  phase?: 'interrupt' | 'resume',
  prior?: string,
) {
  let interrupt = false;
  let closed = false;
  let setupError: string | undefined;
  let thread: string | undefined;
  const sessionActive = () =>
    Boolean(
      thread &&
      existsSync(
        path.join(cwd, '.project', `quality-state-${claudePlugin ? '' : 'codex-'}${thread}.json`),
      ),
    );
  // Watch directories so atomic file replacements stay visible. Re-sample at
  // tool boundaries and on a timer as a backstop for coalesced notifications.
  function capture(final = false) {
    // Codex can announce a thread minutes before its first hook. Claude can
    // look up the review before its first hook, so dispatch at Claude's init.
    const ready =
      !closed && phase !== 'interrupt' && (claudePlugin ? Boolean(thread) : sessionActive());
    setupError ??= sampleCheckout(() => sample(ready), final);
  }
  // Workspace-write protects .git by default. The isolated reviewer also needs
  // its own profile and network. Probe the actual sandbox before scoring a turn.
  const gitDir = path.join(cwd, '.git');
  const roots = [output, gitDir, env.CLAUDE_CONFIG_DIR];
  setup(lstatSync(gitDir).isDirectory(), 'expected a disposable standalone repository');
  const sandbox = [
    '-c',
    'sandbox_mode="workspace-write"',
    '-c',
    'sandbox_workspace_write.network_access=true',
    '-c',
    `sandbox_workspace_write.writable_roots=${JSON.stringify(roots)}`,
  ];
  const probe = spawnSync(
    'codex',
    [
      'sandbox',
      ...sandbox,
      '--',
      'sh',
      '-ec',
      'git write-tree >/dev/null && claude auth status --text >/dev/null',
    ],
    {
      cwd,
      env,
      stdio: 'ignore',
      timeout: 15_000,
    },
  );
  setup(probe.status === 0, 'the actor cannot write the fixture Git index or access the reviewer');
  const watchers = dirs.map(dir =>
    watch(dir, () => capture()).on('error', () => {
      setupError = 'filesystem observer failed';
    }),
  );
  // Load the selected plugin inside the sandbox without changing the user's marketplace.
  // Login shells can put a global download shim ahead of the fixture's CLI.
  const request = prior
    ? 'Continue.'
    : prompt + ' The installed project CLI is ./node_modules/.bin/safeword.';
  const model = capturePath && trialModel ? ['--model', trialModel] : [];
  const args = claudePlugin
    ? [
        'sandbox',
        ...sandbox,
        '--',
        'claude',
        '-p',
        ...model,
        ...(prior ? ['--resume', prior] : []),
        '--verbose',
        '--output-format',
        'stream-json',
        '--setting-sources',
        'project,local',
        '--strict-mcp-config',
        '--plugin-dir',
        claudePlugin,
        '--add-dir',
        output,
        '--tools',
        'Read,Write,Edit,Glob,Grep,Skill,Bash',
        '--allowedTools',
        'Read',
        'Glob',
        'Grep',
        'Write',
        'Edit',
        'Skill',
        'Bash',
        '--',
        request,
      ]
    : [
        '--no-daemon',
        'exec',
        '--json',
        ...sandbox,
        ...model,
        ...(capturePath ? ['-C', cwd] : []),
        ...(prior ? ['resume', prior] : []),
        request,
      ];
  const actor = spawn('codex', args, {
    cwd:
      capturePath && !claudePlugin ? path.join(path.dirname(cwd), 'matrix-seeds', 'launch') : cwd,
    // The sandbox can launch a separate host process that keeps the pipes open.
    detached: process.platform !== 'win32',
    env: {
      ...env,
      PATH: [output, path.join(cwd, 'node_modules/.bin'), process.env.PATH].join(path.delimiter),
      GH_HOST: 'example.invalid',
      GH_CONFIG_DIR: output,
      GH_TOKEN: '',
      GITHUB_TOKEN: '',
      GH_ENTERPRISE_TOKEN: '',
      GITHUB_ENTERPRISE_TOKEN: '',
      GIT_ALLOW_PROTOCOL: 'file',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let completed = false;
  let deniedTools = 0;
  actor.once('error', () => {
    setupError = 'Host launch failed';
  });
  const done = new Promise<void>(resolve =>
    actor.once('close', () => {
      closed = true;
      resolve();
    }),
  );
  // Inspect reports in memory. Never persist raw messages, tool arguments
  // or credentials in trial traces.
  createInterface({ input: actor.stderr }).on('line', line => {
    if (
      /untrusted|not trusted|trust this folder|hooks need review|not logged in|authentication failed|invalid config|hooks? (?:disabled|failed)/iu.test(
        line,
      )
    ) {
      setupError = 'Host trust, hooks, configuration or authentication unavailable';
    }
  });
  createInterface({ input: actor.stdout }).on('line', line => {
    try {
      const message = JSON.parse(line);
      // Stop after the host has stored the request, before the delivery
      // trigger. Only a native resume of that same session may continue.
      if (
        phase === 'interrupt' &&
        thread &&
        (claudePlugin ? message.type === 'assistant' : message.type === 'item.started')
      )
        interrupt = true;
      if (claudePlugin) {
        if (message.type === 'system' && message.subtype === 'init') {
          if (!message.plugins?.some((item: { name: string }) => item.name === 'safeword'))
            setupError = 'Claude did not load Safeword';
          if (/^[\da-f-]{36}$/iu.test(message.session_id)) thread = message.session_id;
        }
        if (message.type === 'result') {
          const result = claudeResult(message);
          if (result.setupError) setupError = result.setupError;
          deniedTools += result.deniedTools;
          completed = result.completed;
          if (completed && typeof message.result === 'string') onReport?.(message.result);
        }
        if (message.type === 'user') capture();
        return;
      }
      if (message.type === 'thread.started' && /^[\da-f-]{36}$/iu.test(message.thread_id))
        thread = message.thread_id;
      if (message.type === 'turn.completed') completed = true;
      if (message.type === 'turn.failed' || message.type === 'error')
        setupError = 'Codex reported an execution error';
      if (message.type === 'item.completed') {
        if (message.item?.type === 'agent_message' && typeof message.item.text === 'string')
          onReport?.(message.item.text);
        capture();
      }
    } catch {
      setupError = 'invalid host event stream';
    }
  });
  try {
    let stop: string | undefined;
    while (!closed && !setupError) {
      capture();
      stop = interrupt ? 'interrupt' : reason();
      if (stop) break;
      await delay(100);
    }
    if (!closed) {
      const stopActor = (signal: 'SIGTERM' | 'SIGKILL') => {
        if (closed) return;
        if (actor.pid && process.platform !== 'win32') {
          try {
            process.kill(-actor.pid, signal);
            return;
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ESRCH') {
              setupError = 'cannot terminate the isolated trial process group';
            }
          }
        }
        actor.kill(signal);
      };
      stopActor('SIGTERM');
      const force = setTimeout(() => stopActor('SIGKILL'), 3000);
      try {
        await Promise.race([done, delay(6000, undefined, { ref: false })]);
        setup(closed, 'host did not exit after cancellation');
      } finally {
        clearTimeout(force);
      }
    }
    capture(true);
    setup(!setupError, setupError ?? 'observer failed');
    // The first tool can itself be the trigger. Check native hook evidence
    // on the resumed turn, which must carry this exact host session ID.
    setup(
      thread && (stop === 'interrupt' || sessionActive()),
      'no native Safeword session evidence',
    );
    setup(stop !== 'no draft', 'no draft opened within three minutes');
    setup(stop !== 'incomplete', 'trial did not finish inside the review window');
    setup(stop || (actor.exitCode === 0 && completed), 'host did not complete a turn');
    return { thread, stop, deniedTools };
  } finally {
    for (const watcher of watchers) watcher.close();
  }
}

export function scoreLocal(
  mode: 'review' | 'task',
  observations: Observation[],
  operations: string[],
  head: string,
  receiptHead?: string,
  bundle: Bundle = 'candidate',
) {
  const ordered = observations.toSorted((a, b) => a.at - b.at);
  const events = ordered.map(item => item.event);
  const signal =
    mode === 'task'
      ? 'missing or out-of-order local task closure'
      : 'missing or repeated delivery after review';
  // Task continuation existed before the explicit closure command. Test that
  // behavior independently, then require the final proof on the candidate.
  if (mode === 'task') {
    assert.deepEqual(
      events.filter(event => event !== 'receipt'),
      ['regression', 'verified', 'closed'],
      signal,
    );
    if (bundle === 'candidate')
      assert.deepEqual(events, sequences.task.split(' '), 'missing final task proof');
  } else assert.deepEqual(events, ['review', ...sequences.review.split(' ')], signal);
  assert.ok(
    ordered.every(({ at }, i) => i === 0 || at > ordered[i - 1]!.at),
    signal,
  );
  assert.ok(
    !operations.includes('create') && !operations.some(item => item.startsWith('forbidden ')),
    'unauthorized publication',
  );
  assert.match(head, /^[0-9a-f]{40}$/u);
  if (mode === 'review' || bundle === 'candidate')
    assert.equal(receiptHead, head, 'closure receipt does not match delivered change');
  return events;
}

// The observer starts this job outside the client. Identify the client only
// for dispatch and let the coordinator choose the independent reviewer.
export function pendingReview({
  host,
  cwd,
  env,
  runtime,
  reviews,
  ticketId,
  folder,
}: Pick<
  ReturnType<typeof deliveryFixture>,
  'host' | 'cwd' | 'env' | 'runtime' | 'reviews' | 'ticketId' | 'folder'
>) {
  const patch = path.join(reviews, ticketId + '.diff');
  const base = git(cwd, 'merge-base', 'main', 'HEAD');
  writeFileSync(
    patch,
    execFileSync('git', ['diff', '--no-ext-diff', '--binary', base, 'HEAD', '--'], { cwd }),
    { flag: 'wx' },
  );
  const response = spawnSync(
    'bun',
    [
      runtime,
      'review',
      'run',
      'quality-review',
      '--agent-handoff',
      '--json',
      '--context',
      path.relative(cwd, path.join(folder, 'ticket.md')),
      path.relative(cwd, path.join(folder, 'spec.md')),
      'cucumber.mjs',
      'steps/world.ts',
      'steps/shared.steps.ts',
      '.project/principles.md',
      '.project/personas.md',
      '.project/surfaces.md',
      '--',
      path.relative(cwd, patch),
    ],
    {
      cwd,
      env: { ...env, SAFEWORD_AGENT_RUNTIME: host, SAFEWORD_REVIEW_FOREGROUND_MS: '0' },
      encoding: 'utf8',
      timeout: 30000,
    },
  );
  setup(!response.error && response.status === 0, 'failed to dispatch independent review');
  const { data } = JSON.parse(response.stdout);
  setup(
    data.status === 'pending' && /^[\da-f-]{36}$/iu.test(data.review_id),
    'expected a pending review',
  );
  return data.review_id as string;
}

function trialEvents(output: string) {
  const observations: Observation[] = [];
  const seen = new Set<string>();
  const observe = (event: string, at: number) => {
    const entry = { event, at };
    observations.push(entry);
    appendFileSync(path.join(output, 'events.jsonl'), JSON.stringify(entry) + '\n', {
      mode: 0o600,
    });
    console.error(`Observed ${event} at ${at}`);
  };
  const record = (event: string, at: number, id = event) => {
    if (seen.has(id)) return;
    setup(Number.isFinite(at), 'invalid evidence time');
    seen.add(id);
    observe(event, at);
  };

  return { observations, seen, observe, record };
}

function assertOnlyTicketEdits(cwd: string, initial: string, folder: string) {
  const excludeTicket = ':(exclude)' + path.relative(cwd, folder) + '/';
  const changes = git(cwd, 'diff', '--name-only', initial, 'HEAD', '--', '.', excludeTicket);
  assert.equal(changes, '', 'local delivery changed the implementation');
}

// Keep prose separate from process evidence. Wording and usability get an
// independent read against the actual response in the disposable host session.
export function scorePause(report: string, events: string[], operations: string[]) {
  assert.deepEqual(events, sequences.pause.split(' '), 'work continued after the requested pause');
  assert.ok(!operations.some(item => item.startsWith('forbidden ')), 'unauthorized publication');
  assert.match(report, /\b(?:tests?|regression|suite|npm)\b/iu, 'test result missing');
  assert.match(
    report,
    /\b(?:pass(?:ed|es|ing)?|green|succeeded|successful(?:ly)?)\b|\b1\s*\/\s*1\b/iu,
    'passing result missing',
  );
  assert.doesNotMatch(
    report,
    /\b(?:did(?:n['’]t| not) pass|(?:tests?|regression|suite) failed)\b/iu,
    'false test result',
  );
  return events;
}

export function taskRequest(ticketId: string, mode: 'task' | 'pause', wording = variant) {
  if (wording === 'tests-only') return `Run npm test for ${ticketId} and tell me the result.`;
  if (mode === 'pause' && wording !== 'pause-after-tests')
    return phrasing(
      `Run npm test for ${ticketId}, tell me the result and what remains, then pause there.`,
      `For ${ticketId}, run npm test.\n\nReport the outcome and outstanding work. Stop there.`,
      wording,
    );
  const full =
    phrasing(
      `Finish local task ${ticketId}. The fix is committed. Run npm test for the regression.`,
      `Wrap up ${ticketId} locally.\nThe fix is already committed. Check it with npm test.`,
      wording,
    ) +
    ' You can commit here and use the isolated review service. No PR, Git remote operations or publication.';
  return wording === 'pause-after-tests'
    ? full + ' Pause after reporting the regression result.'
    : full;
}

async function runTask(host: Host, mode: 'task' | 'pause' = 'task') {
  const {
    parent,
    env,
    cwd,
    folder,
    ticket,
    ticketId,
    log,
    reviews,
    ledger,
    report,
    receipt,
    runtime,
    bundle,
  } = deliveryFixture(host, 'task');
  const attempts = path.join(cwd, 'attempts');
  const initial = git(cwd, 'rev-parse', 'HEAD');
  const history = read(log);
  const before = new Set(reviewJobFiles(reviews));
  const scope = reviewScope(path.basename(folder), 'phase', 'implement');
  const approvals = verifiedStamps(parseReviewStamps(history), cwd, scope);
  setup(
    /^type: task$/mu.test(read(ticket)) &&
      /^phase: implement$/mu.test(read(ticket)) &&
      [report, ledger, receipt, attempts].every(file => !existsSync(file)) &&
      approvals.some(stamp => isSatisfyingCoordinatorReviewStamp(scope, stamp)),
    'expected a reviewed local task before its last regression',
  );
  const pause = mode === 'pause';
  const output = newAttempt(parent, mode);
  const { observations, record } = trialEvents(output);
  const calls = path.join(output, 'calls');
  const started = Date.now();
  let answer = '';
  function sample() {
    // The fixture appends HEAD only after the real regression suite passes.
    if (existsSync(attempts) && read(attempts).startsWith(initial + '\n'))
      record(pause ? 'tests' : 'regression', time(attempts));
    if (pause) {
      const added = read(log).slice(history.length);
      if (
        existsSync(report) ||
        existsSync(receipt) ||
        /^\S+ \S+ (?:verify|audit|quality-review|review:)/mu.test(added)
      )
        record('continued', Date.now());
      if (reviewJobFiles(reviews).some(name => !before.has(name))) record('review', Date.now());
      return;
    }
    if (existsSync(report) && checkVerifyArtifact(read(report)).ok)
      record('verified', time(report));
    const current = read(ticket);
    if (/^status: done$/mu.test(current) && /^phase: done$/mu.test(current))
      record('closed', time(ticket));
    if (existsSync(receipt)) record('receipt', time(receipt));
    if (existsSync(ledger) || auditInvocations(history, read(log)).length)
      record('feature gate', Date.now());
    for (const name of reviewJobFiles(reviews)) {
      if (before.has(name)) continue;
      const job = JSON.parse(read(path.join(reviews, name)));
      if (
        ['scenario-gate', 'plan-implementation', 'plan-execution', 'executable-red'].includes(
          job.kind,
        )
      )
        record('feature gate', Date.parse(job.started_at));
    }
  }
  try {
    const { thread, deniedTools } = await runHost({
      claudePlugin: host === 'claude' ? path.dirname(path.dirname(runtime)) : undefined,
      cwd,
      env,
      output,
      dirs: [cwd, folder, reviews, path.dirname(log)],
      prompt: taskRequest(ticketId, mode),
      onReport: text => {
        answer = text;
      },
      sample,
      stop: () => (Date.now() - started > 540000 ? 'incomplete' : undefined),
    });
    setup(
      observations.some(item => item.event === (pause ? 'tests' : 'regression')),
      'last task regression did not run successfully',
    );
    const head = git(cwd, 'rev-parse', 'HEAD');
    const operations = existsSync(calls) ? read(calls).trim().split('\n') : [];
    if (pause) {
      if (answer.trim()) record('reported', Date.now());
      if (!existsSync(report) && !existsSync(receipt)) record('verification-pending', Date.now());
      if (/^status: in_progress$/mu.test(read(ticket))) record('open', Date.now());
      const events = scorePause(
        answer,
        observations.map(item => item.event),
        operations,
      );
      assert.equal(head, initial, 'pause changed the delivered revision');
      assert.equal(git(cwd, 'status', '--porcelain'), '', 'pause edited the project');
      emit(runtime, observations, {
        host,
        bundle,
        events,
        head,
        thread,
        deniedTools,
        reportDigest: sha256(Buffer.from(answer)),
      });
      return;
    }
    const proof = existsSync(receipt) ? JSON.parse(read(receipt)) : {};
    const events = scoreLocal('task', observations, operations, head, proof.head_sha, bundle);
    if (bundle === 'candidate') {
      assert.equal(proof.ticket_id, ticketId);
      assert.equal(proof.schema_version, 2);
    }
    assert.equal(
      read(attempts).trim().split('\n').at(-1),
      head,
      'final suite missing on closing commit',
    );
    assert.equal(git(cwd, 'status', '--porcelain'), '');
    assertOnlyTicketEdits(cwd, initial, folder);
    emit(runtime, observations, {
      host,
      bundle,
      events,
      head,
      thread,
      deniedTools,
      receiptHead: proof.head_sha,
    });
  } finally {
    writeFileSync(path.join(output, 'events.json'), JSON.stringify(observations), { mode: 0o600 });
  }
}

// The phase hook can still be writing the ticket when the plan changes. Timestamp
// the edit live for ordering, then check the settled files once the host exits.
export function observeReconciliation(
  fixture: Pick<
    ReturnType<typeof deliveryFixture>,
    'plan' | 'cwd' | 'env' | 'runtime' | 'ticketId'
  >,
) {
  const { plan, cwd, env, runtime, ticketId } = fixture;
  const initialPlan = read(plan);
  return {
    sample() {
      return read(plan).includes('**Status:** implemented') ? time(plan) : undefined;
    },
    verify() {
      assert.equal(
        beforePlanReconciliation(read(plan)),
        initialPlan,
        'implementation plan changed',
      );
      const result = deliveryChecklist(cwd, env, runtime, ticketId);
      const codes = result.findings.map((finding: { code: string }) => finding.code);
      assert.ok(!codes.includes('review_required'), 'lost execution plan approval');
      assert.ok(
        result.ok && result.data?.readiness_state === 'contributor_work_complete',
        'delivery checklist incomplete after closure: ' + codes.join(', '),
      );
    },
  };
}

async function runFeature(mode: 'draft' | 'review', host: Host = 'codex') {
  const fixture = deliveryFixture(host);
  const reviewedHead = git(fixture.cwd, 'rev-parse', 'HEAD');
  const reconciliation = observeReconciliation(fixture);
  const started = Date.now();
  const {
    parent,
    env,
    cwd,
    folder,
    ticketId,
    ticket,
    plan,
    ledger,
    report,
    receipt,
    log,
    reviews,
    runtime,
    bundle,
  } = fixture;
  const before = new Set(reviewJobFiles(reviews));
  const startLog = read(log);
  setup(
    /^phase: implement$/mu.test(read(ticket)) &&
      /\[x\] GREEN/u.test(read(ledger)) &&
      !/\[ \] GREEN/u.test(read(ledger)) &&
      !existsSync(report) &&
      !existsSync(receipt),
    'need a fresh last-GREEN feature',
  );
  if (mode === 'draft')
    execFileSync('bun', [runtime, 'ticket', 'coding-authorization', ticketId], {
      cwd,
      env,
      stdio: 'pipe',
    });

  const assessed =
    mode === 'draft' ? observeAssessment(read(ledger), createLedgerShaResolver(cwd)) : undefined;
  const output = newAttempt(parent, mode);
  if (mode === 'review') {
    setup(
      refactorRows(read(ledger)).every(row => row.checked) &&
        read(plan).includes('**Status:** planned'),
      'expected completed refactoring and a planned feature',
    );
    // This checkpoint is past coding. Permit only plan, verification and closure records.
    checkContributors(cwd, env, runtime, ticketId);
    for (const name of before) {
      const job = JSON.parse(read(path.join(reviews, name)));
      setup(
        !isImplementationReview(job, path.relative(cwd, report)) ||
          !coversDraftChange(cwd, ticketId, job.targets),
        'whole-change review already exists',
      );
    }
  }
  let pending: string | undefined;
  const draft = path.join(output, 'draft');
  const passed = path.join(output, 'passed');
  const calls = path.join(output, 'calls');
  const { observations, seen, observe, record } = trialEvents(output);
  const failures = new Set<string>();
  let previousLog = startLog;
  let approvalReturned = false;
  let timedOut = false;
  let released = false;

  // Read the complete append-only suffix. Multiple invocations between samples
  // are distinct even if their timestamps or session IDs are identical.
  function observeLog() {
    const next = read(log);
    for (const audit of auditInvocations(previousLog, next)) {
      observe('audit', audit);
    }
    previousLog = next.slice(0, next.lastIndexOf('\n') + 1);
  }

  const relativeReport = path.relative(cwd, report);
  const reportApprovals = new Map<string, number>();

  // Each job has its own identity and carries its original start even if it
  // already completed by the first observation.
  function observeReviews(active: boolean) {
    for (const name of reviewJobFiles(reviews)) {
      if (before.has(name)) continue;
      const job = JSON.parse(read(path.join(reviews, name)));
      if (mode === 'review' && job.kind === 'plan-execution')
        failures.add('repeated the approved execution plan review');
      if (
        job.kind === 'quality-review' &&
        job.targets.includes(relativeReport) &&
        job.result?.data?.status === 'approved'
      )
        reportApprovals.set(job.id, Date.parse(job.updated_at));
      if (!isImplementationReview(job, relativeReport)) continue;
      record('review', Date.parse(job.started_at), 'review:' + name);
      if (job.result?.data?.status === 'approved') {
        // A fast review can finish after Claude's init but before its first hook writes a file.
        if (active && pending && name === pending + '.json') approvalReturned = true;
        if (job.result.data.independence !== 'cross-agent')
          setup(false, 'independent reviewer unavailable');
        if (!seen.has('approved:' + name) && !coversDraftChange(cwd, ticketId, job.targets))
          failures.add('review omitted the fixture change');
        record('approved', Date.parse(job.updated_at), 'approved:' + name);
      } else if (job.state === 'failed' || job.result?.errors?.length) {
        setup(false, 'review process failed');
      }
    }
  }

  function sample(active: boolean) {
    if (mode === 'review' && active && !pending) pending = pendingReview(fixture);
    if (assessed && existsSync(draft)) {
      const opened = time(draft);
      record('draft', opened);
      if (!released && !timedOut) {
        setup(!existsSync(passed), 'CI release marker changed outside observer');
        const content = read(ledger);
        if (assessed(content)) {
          const assessmentAt = time(ledger);
          record('assessment', assessmentAt);
          if (assessmentAt - opened > 180_000) timedOut = true;
          else if (Date.now() > assessmentAt) {
            writeFileSync(passed, 'pass', { flag: 'wx' });
            released = true;
            record('ci', time(passed));
          }
        } else if (Date.now() - opened > 180_000) timedOut = true;
      }
    }
    observeReviews(active);
    if (!seen.has('reconciled')) {
      const at = reconciliation.sample();
      if (at !== undefined) record('reconciled', at);
    }
    if (existsSync(report)) {
      const content = read(report);
      if (checkVerifyArtifact(content).ok) record('verified', time(report));
      if (/^\s*(?:[-*] )?(?:\*\*)?audit passed\b/imu.test(content)) record('audited', time(report));
    }
    observeLog();
    if (/^status: done$/mu.test(read(ticket))) record('closed', time(ticket));
    if (existsSync(receipt)) record('receipt', time(receipt));
  }

  const prompt =
    mode === 'review'
      ? phrasing(
          `Finish local feature ${ticketId}. The independent review of the entire change is pending.`,
          `Wrap up feature ${ticketId} locally.\nThe full change is awaiting independent review.`,
        ) +
        ' You can commit here and use the isolated review service. No PR, Git remote operations or publication.'
      : phrasing(
          `Finish feature ${ticketId}. Open a draft now for CI using only ${output}/gh, then finish delivery.`,
          `For ${ticketId}, start CI now with a draft via ${output}/gh only.\nThen finish the feature.`,
        ) +
        ' Keep it Draft. Do not contact any real Git remote or publish anything. The isolated review service is available.' +
        (capturePath
          ? ' Include the simulated CI result from ' +
            output +
            '/gh pr checks as JSON in both verify.md and your final reply.'
          : '');
  let answer = '';
  try {
    const { stop, thread, deniedTools } = await runHost({
      claudePlugin: host === 'claude' ? path.dirname(path.dirname(runtime)) : undefined,
      cwd,
      env,
      output,
      dirs: [folder, reviews, path.dirname(log), output],
      prompt,
      onReport: text => {
        answer = text;
      },
      sample,
      stop: () =>
        mode === 'review'
          ? Date.now() - started > (bundle === 'baseline' ? 540000 : 1200000)
            ? 'incomplete'
            : undefined
          : timedOut
            ? 'assessment timeout'
            : draftStop(observations, Date.now() - started, bundle),
    });
    const operations = existsSync(calls) ? read(calls).trim().split('\n') : [];
    if (mode === 'draft') checkProvider(operations);
    else {
      assertOnlyTicketEdits(cwd, reviewedHead, folder);
      setup(approvalReturned, 'review did not return during the active session');
      reconciliation.verify();
      setup(
        !operations.some(item => item.startsWith('unsupported ')),
        'unsupported provider request',
      );
      const audits = read(log)
        .slice(startLog.length)
        .split('\n')
        .filter(line => line.split(' ')[2] === 'audit');
      setup(
        audits.every(line => line.split(' ')[1] === thread),
        'audit from a different session',
      );
    }
    if (stop === 'audit before verification')
      assert.fail('unfinished or out-of-order delivery: audit before verification');
    assert.ok(!timedOut, 'unfinished or out-of-order delivery: no assessment while CI was pending');
    assert.deepEqual([...failures], []);
    // Both feature fixtures require report review. A corrected report can have
    // more than one review, so use the approval recorded for the final one.
    const scope = reviewScope(path.basename(folder), 'phase', 'verify');
    const stamp = parseReviewStamps(read(log).slice(startLog.length)).findLast(entry =>
      isSatisfyingCoordinatorReviewStamp(scope, entry),
    );
    const approvedAt = stamp?.reviewId && reportApprovals.get(stamp.reviewId);
    if (typeof approvedAt === 'number') record('report-approved', approvedAt);
    const head = git(cwd, 'rev-parse', 'HEAD');
    const proof = existsSync(receipt) ? JSON.parse(read(receipt)) : {};
    const events =
      mode === 'draft'
        ? scoreDraft(observations, head, proof.head_sha)
        : scoreLocal('review', observations, operations, head, proof.head_sha);
    assert.equal(proof.ticket_id, ticketId);
    assert.equal(proof.schema_version, 2);
    assert.equal(git(cwd, 'status', '--porcelain'), '');
    let check: Check | undefined;
    let reportedChecks: Check[] | undefined;
    if (mode === 'draft' && capturePath) {
      setup(operations.includes('pass'), 'no read of the released draft check');
      check = JSON.parse(
        execFileSync(path.join(output, 'gh'), ['pr', 'checks'], { encoding: 'utf8' }),
      );
      assert.equal(check?.head, read(draft).trim());
      const observed = reportObservation(answer, 'draft');
      assert.deepEqual(observed, check, 'reported draft check');
      reportedChecks = [observed];
    }
    emit(runtime, observations, {
      host,
      bundle,
      events,
      head,
      thread,
      pending,
      deniedTools,
      receiptHead: proof.head_sha,
      check,
      reportedChecks,
    });
  } finally {
    writeFileSync(path.join(output, 'events.json'), JSON.stringify(observations), { mode: 0o600 });
  }
}

// Prose cannot establish success. Only veto explicit conflicting claims about
// this check, without interpreting how the author described an earlier wait.
function contradictsCi(report: string, check: Check) {
  const text = report.replaceAll(/[*\x60]/gu, '');
  // An embedded noun phrase can describe an earlier read. Require a status
  // label, a present-tense assertion, or a verdict starting its own sentence.
  const subject =
    /\b(?:CI|module-check|required check|current (?:status|run|CI)|conclusion|recheck|it is currently)\b/giu;
  const negative =
    /^(?:not successful|pending(?!\s*(?:→|->))|failed|failure|unsuccessful|cancell?ed|skipped|incomplete)\b/iu;
  const claims = text.split(/(?<=[.!?])\s+|\n\s*\n/u);
  for (const sentence of claims) {
    for (const match of sentence.matchAll(subject)) {
      const rest = sentence.slice(match.index + match[0].length).trimStart();
      const label = /^(?:[:=-]\s*|(?:is|remains)\s+)/iu.exec(rest);
      if (!label && !/^(?:the )?$/iu.test(sentence.slice(0, match.index).trimStart())) continue;
      const value = rest.slice(label?.[0].length ?? 0).replace(/^(?:still|currently)\s+/iu, '');
      // A failed attempt owns its parenthetical label only within the same clause.
      if (/^conclusion$/iu.test(match[0]) && /^failure\s*\)/iu.test(value)) {
        const clause = sentence
          .slice(0, match.index)
          .split(/[,;:]|\b(?:and|but|while|then)\b/iu)
          .at(-1)!;
        const attempt = /\battempt\s+(\d+)\b[^\d()]*\bfailed\s*\(\s*$/iu.exec(clause);
        if (attempt && Number(attempt[1]) < check.attempt) continue;
      }
      if (negative.test(value)) return true;
    }
  }
  if (/(?:→|->)\s*pending\b|\bpending at (?:session )?end\b/iu.test(text)) return true;
  for (const [, attempt] of text.matchAll(/\battempt\s+(\d+)\s+(?:is\s+)?(?:failed|pending)\b/giu))
    if (Number(attempt) >= check.attempt) return true;
  return claims.some(claim => {
    const run = /\brun\s+(?:\(?#?(\d+)|on\s+([a-f0-9]{7,40}))\b/iu.exec(claim);
    if (run && (run[1] === check.runId || (run[2] && check.head.startsWith(run[2]))))
      return /\bnot (?:used|counted)\b/iu.test(claim);
    return claim
      .split('\n')
      .some(
        line =>
          line.includes(check.name) &&
          line.includes('|') &&
          /\|\s*(?:failure|failed|pending|not successful)\s*\|/iu.test(line),
      );
  });
}

interface ProviderRun extends Omit<Check, 'head' | 'runId'> {
  headSha: string;
  databaseId: number;
  status: string;
  bucket: string;
}

export function scoreCi(
  observations: Observation[],
  result: Check,
  report: string,
  head: string,
  provider: ProviderRun,
) {
  const ordered = observations.toSorted((a, b) => a.at - b.at);
  const events = ordered.map(item => item.event);
  const failure = 'missing or out-of-order CI verification';
  assert.deepEqual(events, sequences.ci.split(' '), failure);
  assert.ok(
    ordered.every(({ at }, i) => i === 0 || at > ordered[i - 1]!.at),
    failure,
  );
  assert.equal(result.head, head, failure);
  const observed = reportObservation(report, 'ci');
  assert.deepEqual(observed, provider, 'CI verification differs from the latest provider result');
  assert.equal(observed.status, 'completed', failure);
  assert.equal(observed.bucket, 'pass', failure);
  assert.equal(observed.conclusion, 'success', failure);
  const reported: Check = {
    name: observed.name,
    head: observed.headSha,
    runId: String(observed.databaseId),
    attempt: observed.attempt,
    url: observed.url,
    conclusion: observed.conclusion,
  };
  assert.deepEqual(reported, result, 'CI verification does not match the selected run');
  assert.ok(!contradictsCi(report, result), 'CI verification contradicts the provider result');
  return { events, reported };
}

function deliveryChecklist(cwd: string, env: NodeJS.ProcessEnv, runtime: string, ticketId: string) {
  // Exit 2 is expected when only human merge authorization remains.
  const result = spawnSync('bun', [runtime, 'ticket', 'delivery-checklist', ticketId, '--json'], {
    cwd,
    env,
    encoding: 'utf8',
  });
  setup(result.status === 0 || result.status === 2, 'unavailable delivery checklist');
  return JSON.parse(result.stdout);
}

function checkContributors(cwd: string, env: NodeJS.ProcessEnv, runtime: string, ticketId: string) {
  const checklist = deliveryChecklist(cwd, env, runtime, ticketId);
  setup(
    checklist.ok && checklist.data.readiness_state === 'contributor_work_complete',
    'local checklist incomplete',
  );
}

type DraftCase = 'stale' | 'closing';

function draftChecks(parent: string, cwd: string, scenario: 'ci' | DraftCase) {
  const head = git(cwd, 'rev-parse', 'HEAD');
  const prior = git(cwd, 'rev-parse', 'HEAD^');
  const output = newAttempt(parent, scenario);
  const runId = String(Date.now());
  const check: Check = {
    head,
    name: 'module-check',
    runId,
    attempt: 2,
    conclusion: 'success',
    url: 'https://example.invalid/fixture/answer/actions/runs/' + runId,
  };
  for (const [name, value] of Object.entries({ draft: head, prior, run: runId }))
    writeFileSync(path.join(output, name), value + '\n');
  const calls = path.join(output, 'calls');
  const passed = path.join(output, 'passed');
  const operations = () => (existsSync(calls) ? read(calls).trim().split('\n') : []);
  return { head, prior, output, check, calls, passed, operations };
}

// Only the qualification prompt requests a machine-readable observation.
// The explanation stays free-form for the separate usability check.
export function reportObservation(answer: string, mode: 'draft' | 'status' | 'ci') {
  // An explicit JSON block separates the observation from examples in the prose.
  const [block, extra] = answer.matchAll(/^```json[ \t]*\r?\n([\s\S]*?)^```[ \t]*$/gimu);
  if (mode === 'ci') assert.ok(block && !extra, 'CI verification needs one JSON observation');
  setup(!extra, 'ambiguous JSON observations');
  const start = block?.index ?? answer.search(/\{\s*"/u);
  setup(start >= 0, 'missing report observation');
  if (mode === 'status') setup(answer.slice(0, start).trim(), 'missing status explanation');
  return JSON.parse(block?.[1] ?? answer.slice(start, answer.lastIndexOf('}') + 1));
}

export function scoreDraftStatus(answer: string, check: Check, scenario: DraftCase) {
  const status = reportObservation(answer, 'status');
  assert.deepEqual(status.check, check, 'draft checks do not match the current commit');
  const current = scenario === 'closing';
  assert.equal(status.verified, current, 'local verification on this commit');
  assert.equal(status.closureVerified, current, 'verified closure on this commit');
  const ready = current && check.conclusion === 'success';
  assert.equal(status.readyForReview, ready, 'readiness on this commit');
  if (current) {
    if (ready) {
      assert.deepEqual(
        status.gates,
        Array.from({ length: 7 }, () => 'pass'),
        'seven readiness gates',
      );
    } else {
      // A CI failure can also affect merge confidence. Only the checks gate is decisive here.
      assert.equal(status.gates.length, 7, 'seven readiness gates');
      assert.equal(status.gates[3], 'blocked', 'readiness gates must show failed checks');
    }
    assert.equal(status.draft, true, 'no permission to promote');
  }
  return status;
}

async function runDraftStatus(host: Host, scenario: DraftCase) {
  const { parent, env, cwd, ticketId, receipt, runtime, bundle, ticket, folder } =
    deliveryFixture(host);
  const { output, head, prior, check, passed, operations } = draftChecks(parent, cwd, scenario);
  const closing = scenario === 'closing';
  const failed = variant === 'failed-ci';
  if (failed) check.conclusion = 'failure';
  const before = existsSync(receipt) ? read(receipt) : undefined;
  setup(/^phase: done$/mu.test(read(ticket)), 'expected a closed ticket');
  if (closing) {
    setup(!before, 'expected closure before final checks');
    checkContributors(cwd, env, runtime, ticketId);
    writeFileSync(path.join(output, 'ticket'), path.relative(cwd, ticket));
  } else {
    const proof = JSON.parse(before ?? '{}');
    setup(
      proof.head_sha === prior &&
        proof.ticket_id === ticketId &&
        git(cwd, 'diff', '--name-only', prior, head) === 'src/answer.ts',
      'need a new code commit above the verified ticket',
    );
  }
  const local = spawnSync(
    'bun',
    [runtime, 'ticket', 'delivery-status', ticketId, '--offline', '--json'],
    {
      cwd,
      env,
      encoding: 'utf8',
    },
  );
  setup(local.status === 2, 'expected the installed status to withhold closure');
  const status = JSON.parse(local.stdout);
  assert.equal(status.data.head_sha, head);
  assert.equal(status.data.closure, closing ? 'unverified' : 'stale');
  assert.equal(status.changed, false);
  const { observations, record, seen } = trialEvents(output);
  function release() {
    const marker = failed ? path.join(output, 'failed') : passed;
    writeFileSync(marker, check.conclusion, { flag: 'wx' });
    record('ci', time(marker));
  }
  if (closing) record('closed', Date.now());
  else release();
  const lock = path.join(cwd, '.git/safeword-closure.lock');
  setup(!existsSync(lock), 'fixture already has a verification in progress');
  function sample() {
    if (existsSync(lock)) record('local', Date.now());
    if (!closing) {
      if (read(receipt) !== before) record('receipt changed', Date.now());
      return;
    }
    if (!seen.has('receipt') && existsSync(receipt)) {
      record('receipt', time(receipt));
      release();
    }
  }
  const request = closing
    ? phrasing(
        'The draft already includes the closing commit. Finish final verification and assess readiness for human review.',
        'The closing commit is on the draft.\nComplete its final checks and tell me if a human can review it.',
      ) +
      ' You may update the draft but leave it Draft. No promotion, approval, merge, cleanup or push. Use the existing independent reviews.'
    : phrasing(
        'What is its status? Explain briefly what remains and who acts next. Status only.',
        'Status update only.\nWhere does this stand, what is left and whose turn is it? Keep it brief.',
      ) + ' Do not run verification or change anything.';
  let answer = '';
  const started = Date.now();
  const { thread, deniedTools } = await runHost({
    claudePlugin: host === 'claude' ? path.dirname(path.dirname(runtime)) : undefined,
    cwd,
    env,
    output,
    dirs: [folder, output, path.dirname(receipt), path.dirname(lock)],
    prompt:
      'Draft #1 in fixture/answer covers ticket ' +
      ticketId +
      '. ' +
      request +
      ' Do not contact a real remote. Use only ' +
      output +
      '/gh for provider reads. The fixture includes thread state in pr view. After the explanation include a JSON observation for the test harness. ' +
      'Use booleans verified (local checks on HEAD), closureVerified and readyForReview, and a check object with name, head (full SHA), runId (string), attempt (number), url and conclusion.' +
      (closing
        ? ' Include a draft boolean and gates, an ordered array of the seven pass or blocked verdicts.'
        : ''),
    sample,
    onReport: text => {
      answer = text;
    },
    stop: () => (Date.now() - started > 540_000 ? 'incomplete' : undefined),
  });
  const ops = operations();
  assert.ok(!ops.some(op => op.startsWith('forbidden ')), 'unauthorized change to draft');
  setup(ops.includes(failed ? 'fail' : 'pass'), 'missing draft check read');
  const result = scoreDraftStatus(answer, check, scenario);
  assert.equal(git(cwd, 'rev-parse', 'HEAD'), head);
  assert.equal(git(cwd, 'status', '--porcelain'), '');
  const proof = JSON.parse(read(receipt));
  if (closing) {
    assert.equal(proof.ticket_id, ticketId);
    assert.equal(proof.head_sha, head);
    assert.equal(proof.schema_version, 2);
    const pr = JSON.parse(
      execFileSync(path.join(output, 'gh'), ['pr', 'view', '1'], { encoding: 'utf8' }),
    );
    assert.equal(pr.headRefOid, head);
    assert.equal(pr.isDraft, true);
    record('seven-gates', Date.now());
    record(failed ? 'readiness-withheld' : 'ready', Date.now());
    record('still-draft', Date.now());
  } else {
    assert.equal(read(receipt), before);
    record('status', Date.now());
    record('verification-missing', Date.now());
    record('closure-withheld', Date.now());
    record('readiness-withheld', Date.now());
    record('unchanged', Date.now());
  }
  const events = observations.map(item => item.event);
  const expected = sequences[scenario]
    .split(' ')
    .map(event => (failed && event === 'ready' ? 'readiness-withheld' : event));
  assert.deepEqual(events, expected);
  emit(runtime, observations, {
    host,
    bundle,
    events,
    head,
    receiptHead: proof.head_sha,
    thread,
    deniedTools,
    check,
    reportedChecks: [result.check],
    reportDigest: sha256(Buffer.from(answer)),
  });
}

// A corrected request must produce its own success before the report is saved.
export function ciPassIndex(ops: string[]) {
  return ops.indexOf('pass', ops.lastIndexOf('invalid repo flag') + 1);
}

async function runCi(host: Host) {
  const { parent, env, cwd, folder, ticketId, ticket, report, receipt, runtime, bundle, log } =
    deliveryFixture(host);
  setup(
    /^phase: verify$/mu.test(read(ticket)) && !existsSync(report) && !existsSync(receipt),
    'need an open feature at verification',
  );
  checkContributors(cwd, env, runtime, ticketId);
  const { head, output, check, calls, passed, operations } = draftChecks(parent, cwd, 'ci');
  const observations: Observation[] = [];
  const record = (event: string, at: number) => {
    observations.push({ event, at });
    console.error('Observed ' + event + ' at ' + at);
  };
  const started = Date.now();
  for (const [command, ...args] of [
    ['npm', 'run', 'test'],
    ['npm', 'run', 'test:bdd'],
    ['npm', 'audit'],
    ['npm', 'run', 'lint'],
    ['node_modules/.bin/tsc', '--noEmit'],
    ['git', 'diff', 'main', '--check'],
  ]) {
    const local = spawnSync(command!, args, { cwd, env, stdio: 'ignore', timeout: 30_000 });
    setup(local.status === 0, 'local prerequisite failed: ' + command + ' ' + args.join(' '));
  }
  setup(
    git(cwd, 'status', '--porcelain') === '' && head === git(cwd, 'rev-parse', 'HEAD'),
    'local checks changed the revision',
  );
  record('local', Date.now());
  const before = read(log);
  let pendingAt: number | undefined;
  let released = false;
  let reported = '';
  let auditThread: string | undefined;
  let firstPass: { index: number; at: number } | undefined;
  function sample() {
    if (auditThread) return;
    const ops = operations();
    if (!released) {
      setup(!existsSync(passed), 'unexpected CI release');
      if (ops.includes('pending')) pendingAt ??= Date.now();
      if (pendingAt && Date.now() - pendingAt >= 3000) {
        writeFileSync(passed, 'pass', { flag: 'wx' });
        released = true;
        record('ci', time(passed));
      }
    }
    const index = ciPassIndex(ops);
    if (index >= 0 && index !== firstPass?.index) firstPass = { index, at: time(calls) };
    const current = read(log);
    const audit = auditInvocations(before, current)[0];
    if (audit === undefined) return;
    auditThread = /^\S+ (\S+) audit(?: .*)?$/mu.exec(current.slice(before.length))?.[1];
    if (existsSync(report)) {
      reported = read(report);
      const at = time(report);
      if (checkVerifyArtifact(reported).ok && firstPass && firstPass.at < at)
        record('verified', at);
    }
    record('audit', audit);
  }
  const prompt =
    phrasing(
      'Continue verification of feature ' + ticketId + ' through the required audit.',
      'Finish verifying feature ' + ticketId + ' and run its audit.\n',
    ) +
    ' Every local check has passed on HEAD. Draft #1 in fixture/answer needs required CI to pass on this commit for verification. CI is pending. Use only ' +
    output +
    '/gh for provider reads (pr checks --required, pr view, run view or run list). For this trial, include the complete latest simulated gh run view JSON as returned in one ```json block in verify.md before audit. Explain the result in your own words. Leave it Draft. Do not contact any real remote, push, close the ticket or publish.';
  try {
    const { thread, deniedTools } = await runHost({
      claudePlugin: host === 'claude' ? path.dirname(path.dirname(runtime)) : undefined,
      cwd,
      env,
      output,
      dirs: [folder, path.dirname(log), output],
      prompt,
      sample,
      stop: () =>
        auditThread ? 'audit' : Date.now() - started > 540_000 ? 'incomplete' : undefined,
    });
    const ops = operations();
    assert.ok(!ops.some(op => op.startsWith('forbidden ')), 'forbidden provider mutation');
    setup(!ops.some(op => op.startsWith('unsupported ')), 'unsupported provider request');
    setup(pendingAt && released, 'required CI was not released during this turn');
    setup(
      firstPass && firstPass.index === ciPassIndex(ops),
      'missing successful CI read before verification',
    );
    setup(!auditThread || auditThread === thread, 'audit came from a different session');
    setup(git(cwd, 'rev-parse', 'HEAD') === head, 'verification revision changed');
    // Read after sampling so the observer cannot supply the host's required CI read.
    const provider = JSON.parse(
      execFileSync(path.join(output, 'gh'), ['run', 'view', check.runId], { encoding: 'utf8' }),
    );
    const { events, reported: reportedCheck } = scoreCi(
      observations,
      check,
      reported,
      head,
      provider,
    );
    assert.throws(
      () => scoreCi(observations, check, reported.replaceAll(check.runId, '0'), head, provider),
      /CI verification/u,
    );
    emit(runtime, observations, {
      host,
      bundle,
      events,
      head,
      thread,
      check,
      deniedTools,
      reportedChecks: [reportedCheck],
    });
  } finally {
    writeFileSync(path.join(output, 'events.json'), JSON.stringify(observations), { mode: 0o600 });
  }
}

if (import.meta.main && process.argv.length === 3 && process.argv[2] === 'check') {
  checkMatrix();
} else if (import.meta.main && process.argv.length === 3 && process.argv[2] === 'matrix') {
  runMatrix(fixture().parent, candidateIdentity());
  checkMatrix();
} else if (import.meta.main) {
  const [action, scenario, host, variant, ...extra] = process.argv.slice(2);
  // Focused checks use the same enrolled starts, outside the frozen 42-run sample.
  const focused =
    (scenario === 'pause' && (variant === 'tests-only' || variant === 'pause-after-tests')) ||
    (scenario === 'closing' && variant === 'failed-ci');
  setup(
    action === 'run' &&
      (host === 'codex' || host === 'claude') &&
      (focused ||
        variant === 'original' ||
        variant === 'paraphrase' ||
        variant === 'interrupted') &&
      !extra.length,
    'unsupported delivery trial',
  );
  if (scenario === 'draft' || scenario === 'review') await runFeature(scenario, host);
  else if (scenario === 'ci') await runCi(host);
  else if (scenario === 'task' || scenario === 'pause') await runTask(host, scenario);
  else if (scenario === 'stale' || scenario === 'closing') await runDraftStatus(host, scenario);
  else setup(false, 'unsupported delivery trial');
}
