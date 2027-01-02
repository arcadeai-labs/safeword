import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';
import process from 'node:process';

import { afterEach, expect, it, onTestFinished, vi } from 'vitest';

import { updateTicketStatus } from '../../templates/hooks/lib/hierarchy.js';
import { evaluatePrReadiness } from '../../templates/hooks/lib/pr-readiness-guard.js';
import { runTests } from '../../templates/hooks/lib/test-runner.js';
import { reviewClaimContext } from '../../templates/hooks/lib/verify-stamp-claims.js';
import { executionPlan, installReviewer } from '../fixtures/delivery-cli.js';
import { type DeliveryTask, receiptPath, ticketPath, withTask } from '../fixtures/delivery-task.js';
import {
  createTemporaryDirectory,
  initGitRepo,
  removeTemporaryDirectory,
  runCliSync,
  testCliPath,
  TIMEOUT_QUICK,
  writeTestFile,
} from '../helpers.js';
import { codexAsset } from '../helpers/codex-candidate.js';
import {
  claudeReviewerShellPrelude,
  cleanupTrustedReviewerDirectories,
  primeFakeReviewer,
} from '../review-fixtures.js';

it('withholds Ready when a legacy receipt names a failing closing commit', () => {
  const cwd = createTemporaryDirectory();
  try {
    initGitRepo(cwd);
    const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
    const ticket = '.project/tickets/ABC123-local-task';
    const receipt = '.project/readiness-ticket.json';
    writeTestFile(cwd, '.gitignore', `${receipt}\n`);
    writeTestFile(cwd, '.safeword/version', '2.0.1\n');
    writeTestFile(cwd, '.safeword/enrolled', '');
    writeTestFile(cwd, 'package.json', JSON.stringify({ scripts: { test: 'node check.cjs' } }));
    writeTestFile(
      cwd,
      'check.cjs',
      "require('node:assert/strict').equal(require('./answer.cjs'), 42);\n",
    );
    writeTestFile(cwd, 'answer.cjs', 'module.exports = 42;\n');
    git('add', '.');
    git('commit', '-m', 'working version');
    const check = () => spawnSync(process.execPath, ['check.cjs'], { cwd, encoding: 'utf8' });
    expect(check().status).toBe(0);

    writeTestFile(cwd, 'answer.cjs', 'module.exports = 41;\n');
    writeTestFile(
      cwd,
      `${ticket}/ticket.md`,
      [
        '---',
        'id: ABC123',
        'slug: local-task',
        'type: task',
        'phase: done',
        'status: done',
        '---',
        '',
      ].join('\n'),
    );
    writeTestFile(cwd, `${ticket}/verify.md`, '**Tests:** ✅ Passed\n**PR Scope:** ✅ Passed\n');
    git('add', '.');
    git('commit', '-m', 'close with a regression');
    const result = check();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('41 !== 42');

    // Legacy writers could stamp the new HEAD from a report edit alone.
    const old = JSON.stringify({
      schema_version: 1,
      ticket_id: 'ABC123',
      head_sha: git('rev-parse', 'HEAD'),
    });
    writeTestFile(cwd, receipt, old);
    expect(git('status', '--porcelain')).toBe('');
    const verdict = evaluatePrReadiness(cwd, undefined);
    expect(readFileSync(nodePath.join(cwd, receipt), 'utf8')).toBe(old);
    expect(verdict.ok, 'a report and v1 receipt alone cannot establish verified closure').toBe(
      false,
    );
  } finally {
    removeTemporaryDirectory(cwd);
  }
});

it('the fixture runs the selected checks at HEAD and distinguishes failures from skipped checks', () => {
  vi.stubEnv('SAFEWORD_PLUGIN_CLI', testCliPath);
  try {
    withTask(({ head, attempts, write }, cwd) => {
      expect(runTests(cwd)).toMatchObject({ skipped: false, passed: true });
      write('answer.cjs', 'module.exports = 41;\n');
      expect(runTests(cwd)).toMatchObject({ skipped: false, passed: false });
      write('package.json', '{}');
      expect(runTests(cwd).skipped).toBe(true);
      expect(attempts()).toEqual([head, head]);
    });
  } finally {
    vi.unstubAllEnvs();
  }
});

it('shares a fresh closing pass with routine checks but verifies a report-only commit anew', () => {
  withTask(({ verify, attempts, head, write, read, commit }, cwd) => {
    expect(verify().state).toBe('changed');
    expect(runTests(cwd, [process.execPath, testCliPath]).passed).toBe(true);
    expect(attempts()).toEqual([head]);

    const report = `${ticketPath}/verify.md`;
    write(report, `${read(report)}\nChecked again.\n`);
    const closing = commit('update report');
    expect(verify().state).toBe('changed');
    expect(attempts()).toEqual([head, closing]);
  });
});

it('retires an earlier routine pass when final verification fails on unchanged code', () => {
  withTask(({ verify, attempts, head, write }, cwd) => {
    const routine = () => runTests(cwd, [process.execPath, testCliPath]);
    expect(routine().passed).toBe(true);
    write('fail', ''); // Ignored by Git so the routine check would otherwise reuse its pass.
    expect(verify().state).toBe('action_required');
    expect(routine().passed).toBe(false);
    expect(attempts()).toEqual([head, head, head]);
  });
});

it('observes without running tests and verifies against the actual closing commit', () => {
  withTask(({ status, verify, attempts, read, head, ready, git, write, commit }) => {
    expect(status()).toMatchObject({ state: 'action_required', changed: false });
    expect(verify('--offline')).toMatchObject({
      state: 'action_required',
      exitCode: 2,
      changed: false,
    });
    expect(attempts()).toEqual([]);
    expect(git('status', '--porcelain')).toBe('');
    expect(verify()).toMatchObject({ state: 'changed', exitCode: 0 });
    const receipt = read(receiptPath);
    expect(JSON.parse(receipt)).toMatchObject({
      schema_version: 2,
      ticket_id: 'ABC123',
      head_sha: head,
    });
    expect(status()).toMatchObject({
      state: 'healthy',
      changed: false,
      data: { closure: 'verified', head_sha: head, phase: 'done', ticket_type: 'task' },
    });
    expect(ready()).toBe(true);
    expect(attempts()).toEqual([head]);
    write('answer.cjs', 'module.exports = 41;\n');
    expect(ready()).toBe(false);
    expect(status().state).toBe('action_required');
    const latest = commit('change after closure');
    expect(status()).toMatchObject({
      state: 'action_required',
      data: { head_sha: latest, closure: 'stale', gap: expect.stringContaining('verify-closure') },
    });
    expect(ready()).toBe(false);
    expect(read(receiptPath)).toBe(receipt);
    expect(attempts()).toEqual([head]);
  });
});

it('a report edit cannot issue a receipt without running the suite', () => {
  withTask(({ attempts, ready, write, read, commit, git }, cwd) => {
    const report = `${ticketPath}/verify.md`;
    write(report, `${read(report)}\nChecked again.\n`);
    const closingCommit = commit('edit the verification report alone');
    observeEdit(cwd, report);
    expect(attempts()).toEqual([]);
    expect(git('rev-parse', 'HEAD')).toBe(closingCommit);
    expect(existsSync(nodePath.join(cwd, receiptPath))).toBe(false);
    expect(ready()).toBe(false);
  });
});

it('keeps closure local to the checkout even when two worktrees share a commit', () => {
  withTask(({ verify, ready, git, head, attempts }) => {
    const other = createTemporaryDirectory();
    try {
      git('worktree', 'add', '--detach', other, head);
      expect(verify().state).toBe('changed');
      expect(ready()).toBe(true);
      expect(evaluatePrReadiness(other, undefined).ok).toBe(false);
      const result = runCliSync(['ticket', 'delivery-status', 'ABC123', '--json', '--offline'], {
        cwd: other,
      });
      expect(JSON.parse(result.stdout)).toMatchObject({ state: 'action_required' });
      expect(existsSync(nodePath.join(other, receiptPath))).toBe(false);
      expect(attempts()).toEqual([head]);
    } finally {
      removeTemporaryDirectory(other);
    }
  });
});

it.each(['fail', 'mutate'])('revokes previous credit when a repeat check encounters %s', flag => {
  withTask(({ verify, ready, status, write, attempts, head }, cwd) => {
    expect(verify().state).toBe('changed');
    expect(ready()).toBe(true);
    write(flag, '');
    expect(verify().state).toBe('action_required');
    expect(attempts()).toEqual([head, head]);
    expect(existsSync(nodePath.join(cwd, receiptPath))).toBe(false);
    expect(ready()).toBe(false);
    expect(status().state).toBe('action_required');
  });
});

it('withholds closure for missing dependencies until the test runner is restored', () => {
  withTask(({ verify, ready, write, commit, attempts }, cwd) => {
    const runner = 'node_modules/.bin/fixture-test';
    write('package.json', JSON.stringify({ scripts: { test: `./${runner}` } }));
    const head = commit('require a local test runner');

    expect(verify()).toMatchObject({
      state: 'action_required',
      data: { gap: expect.stringMatching(/install/iu) },
    });
    expect(attempts()).toEqual([]);
    expect(ready()).toBe(false);

    write(runner, '#!/bin/sh\nexec node check.cjs\n');
    chmodSync(nodePath.join(cwd, runner), 0o755);
    expect(verify().state).toBe('changed');
    expect(attempts()).toEqual([head]);
    expect(ready()).toBe(true);
  });
});

it.each(['no test command', 'duplicate ticket'])('withholds closure for %s', reason => {
  withTask(({ verify, ready, write, read, commit, attempts }) => {
    if (reason === 'no test command') {
      write('package.json', '{}');
    } else {
      write('.project/tickets/ABC123-other/ticket.md', read(`${ticketPath}/ticket.md`));
    }
    commit(reason);
    expect(verify().state).toBe('action_required');
    expect(attempts()).toEqual([]);
    expect(ready()).toBe(false);
  });
});

function observeEdit(cwd: string, file: string) {
  const hook = nodePath.resolve(import.meta.dirname, '../../templates/hooks/post-tool-quality.ts');
  const result = spawnSync('bun', [hook], {
    cwd,
    env: { ...process.env, CLAUDE_PROJECT_DIR: cwd, SAFEWORD_PLUGIN_CLI: testCliPath },
    input: JSON.stringify({
      session_id: 'report-edit',
      tool_name: 'Edit',
      tool_input: { file_path: nodePath.join(cwd, file) },
    }),
    encoding: 'utf8',
    timeout: TIMEOUT_QUICK,
  });
  expect(result.status, result.stderr).toBe(0);
}

it('a closing edit followed by a commit cannot issue a receipt either', () => {
  withTask(({ read, write, commit, attempts, ready }, cwd) => {
    const ticket = `${ticketPath}/ticket.md`;
    const done = read(ticket);
    write(ticket, done.replace('status: done', 'status: in_progress'));
    commit('reopen task');
    write(ticket, done);
    observeEdit(cwd, ticket);
    commit('close it again');
    observeEdit(cwd, 'answer.cjs');
    expect(attempts()).toEqual([]);
    expect(existsSync(nodePath.join(cwd, receiptPath))).toBe(false);
    expect(ready()).toBe(false);
  });
});

it('never certifies a broken commit from an uncommitted fix', () => {
  withTask(({ write, git, commit, attempts, verify, ready, status }, cwd) => {
    write('answer.cjs', 'module.exports = 41;\n');
    const broken = commit('break the answer');
    write('answer.cjs', 'module.exports = 42;\n');
    expect(verify().state).toBe('action_required');
    expect(attempts()).toEqual([]);
    git('restore', 'answer.cjs');
    expect(ready()).toBe(false);
    expect(verify().state).toBe('action_required');
    expect(attempts()).toEqual([broken]);
    expect(existsSync(nodePath.join(cwd, receiptPath))).toBe(false);
    expect(status().state).toBe('action_required');
  });
});

it('reports the same local result after repeating successful checks', () => {
  withTask(({ verify, attempts, head }) => {
    expect(verify().state).toBe('changed');
    expect(verify()).toMatchObject({ state: 'healthy', changed: false });
    expect(attempts()).toEqual([head, head]);
  });
});

const patchFile = '.safeword/state/reviews/ABC123.diff';
const patchOnly = new Set(['patch adds spec', 'patch edits spec', 'patch omits spec']);
const deletionCases = new Set([
  'reviewed deletion',
  'labeled deletion patch',
  'stale deletion patch',
  'edited deletion patch',
]);

function reviewPatch(variant: string) {
  return variant === 'labeled deletion patch'
    ? '.safeword/state/reviews/ABC123-final.diff'
    : patchFile;
}

function reviewFixture(
  cwd: string,
  variant: string,
  spec: string,
  ticket: string,
  reviewKeyRoot: string,
) {
  if (variant === 'no review') {
    return;
  }

  const result = runCliSync(
    [
      'review',
      'run',
      'quality-review',
      '--json',
      '--no-input',
      ...(variant === 'reviewed spec' || patchOnly.has(variant) ? [] : ['--context', spec]),
      '--',
      ...(deletionCases.has(variant) || patchOnly.has(variant)
        ? [reviewPatch(variant)]
        : [variant === 'wrong target' ? 'check.cjs' : 'answer.cjs']),
      ...(['reviewed ticket', 'reconciled ticket', 'changed decision'].includes(variant)
        ? [ticket]
        : []),
      ...(variant === 'reviewed spec' ? [spec] : []),
    ],
    {
      cwd,
      env: {
        PATH: `${installReviewer()}:/usr/bin:/bin`,
        SAFEWORD_AGENT_RUNTIME: 'codex',
        SAFEWORD_NO_UPDATE_CHECK: '1',
        SAFEWORD_REVIEW_KEY_ROOT: reviewKeyRoot,
      },
    },
  );
  expect(JSON.parse(result.stdout), result.stderr).toMatchObject({
    data: { status: 'approved', independence: 'cross-agent' },
  });
}

function reconcileReview(work: DeliveryTask, ticket: string, variant: string) {
  if (variant !== 'reconciled ticket' && variant !== 'changed decision') return;
  const current = work.read(ticket);
  const content =
    variant === 'changed decision'
      ? current.replace('Verified behavior', 'Replaced behavior')
      : current;
  work.write(ticket, `${content}\n- Reconciled plan\n`);
  work.commit('record reconciliation before audit');
}

function reviewChange(
  work: DeliveryTask,
  cwd: string,
  variant: string,
  spec: string,
  ticket: string,
) {
  const deleting = deletionCases.has(variant);
  if (deleting) work.git('rm', 'obsolete.cjs');
  if (variant === 'patch adds spec') work.write(spec, '# Return the answer\n');
  if (['reviewed spec', 'spec context only', 'patch edits spec'].includes(variant))
    work.write(spec, `${work.read(spec)}\nInclude integer results.\n`);
  work.write('answer.cjs', 'module.exports = 6 * 7;\n');
  work.commit('deliver feature');
  if (deleting || patchOnly.has(variant)) {
    const patch = work.git('diff', '--no-ext-diff', '--binary', 'origin/main', 'HEAD', '--');
    if (deleting) expect(patch).toContain('deleted file mode');
    work.write(
      reviewPatch(variant),
      variant === 'stale deletion patch'
        ? patch.slice(0, patch.indexOf('diff --git a/obsolete.cjs'))
        : `${patch}\n`,
    );
  }
  reviewFixture(cwd, variant, spec, ticket, work.reviewKeyRoot);
  if (variant === 'edited deletion patch')
    work.write(patchFile, `${work.read(patchFile)}extra text\n`);
}

function prepareHistory(work: DeliveryTask, ticket: string, variant: string, intake: string) {
  const { write, read } = work;
  if (intake === 'spec.md' && variant !== 'patch adds spec')
    write(`${ticketPath}/spec.md`, '# Return the answer\n');
  if (variant === 'automatic close')
    write(
      ticket,
      read(ticket).replace(
        'phase: verify',
        'phase: verify\nlast_modified: 2026-01-01T00:00:00.000Z',
      ),
    );
  else if (variant === 'rewritten history')
    write(ticket, `${read(ticket)}\n## Work Log\n\n- Previous record\n`);
  if (!['append outside log', 'append inside log', 'append after evidence'].includes(variant))
    return;
  const log = [read(ticket), '## Work Log'];
  if (variant === 'append after evidence') log.push('### 2026-08-14T18:30Z manual proof');
  write(ticket, [...log, '- Previous record', '## Decisions', '- Keep scope\n'].join('\n\n'));
}

function reviewedFeature(work: DeliveryTask, cwd: string, variant: string, intake = 'spec.md') {
  const { read, write, commit } = work;
  const ticket = `${ticketPath}/ticket.md`;
  write(
    ticket,
    read(ticket)
      .replace('type: task', 'type: feature')
      .replace('status: done', 'status: in_progress')
      .replace('phase: done', 'phase: verify'),
  );
  write(
    `${ticketPath}/test-definitions.md`,
    '### Scenario: answer\n\n- [x] RED\n- [x] GREEN\n- [x] REFACTOR\n',
  );
  write(
    '.safeword/config.json',
    JSON.stringify({
      crossAgentReviewRoutes: { codex: [{ reviewer: 'claude', model: 'opus' }] },
      ...(variant === 'implementation gate only' && { reviewGate: ['implement'] }),
    }),
  );
  prepareHistory(work, ticket, variant, intake);
  prepareAnchors(work, ticket, variant);
  write('obsolete.cjs', 'module.exports = null;\n');
  const original = commit('plan feature');
  work.git('update-ref', 'refs/remotes/origin/main', original);
  if (variant === 'short base') write('early.cjs', 'module.exports = true;\n');
  const base = variant === 'short base' ? commit('unreviewed earlier work') : original;
  if (['reviewed ticket', 'reconciled ticket', 'changed decision'].includes(variant))
    write(ticket, `${read(ticket)}\n## Work Log\n\n- Verified behavior\n`);
  reviewChange(work, cwd, variant, `${ticketPath}/${intake}`, ticket);
  reconcileReview(work, ticket, variant);
  auditFeature(work, base, variant);
  if (variant === 'missing report review') return;
  if (!['no audit', 'no review', 'implementation gate only'].includes(variant))
    approveReport(work, cwd);
  if (variant.includes('anchor')) addClosureAnchors(work, ticket, variant);
  if (variant === 'automatic close') {
    updateTicketStatus(nodePath.join(cwd, ticketPath), 'done', 'done');
    commit('close using the installed stop hook helper');
  } else closeFeature(work, ticket, variant);
}

function auditFeature(work: DeliveryTask, base: string, variant: string) {
  const { read, write } = work;
  const report = `${ticketPath}/verify.md`;
  const inspected = work.git('rev-parse', 'HEAD');
  const timestamp = new Date().toISOString();
  write('.project/skill-invocations.log', `${timestamp} test verify\n${timestamp} test audit\n`);
  const audit = {
    ticket: 'ABC123',
    base,
    head: inspected,
    session: variant === 'wrong session' ? 'other' : 'test',
    timestamp,
    verdict: 'pass',
  };
  if (variant !== 'no audit')
    write(report, `${read(report)}\nSafeword audit: ${JSON.stringify(audit)}\n`);
}

const existingAnchor = '  - scenario-gate: features/local-task.feature';
const anchoredPhase = `phase: verify\nphase_anchors:\n${existingAnchor}`;

function prepareAnchors(work: DeliveryTask, ticket: string, variant: string) {
  if (!variant.includes('anchor')) return;
  work.write(
    'features/local-task.feature',
    'Feature: Local task\n  Scenario: Return the answer\n    Given an answer\n',
  );
  if (variant !== 'new anchors')
    work.write(
      ticket,
      work.read(ticket).replace('phase: verify', () => anchoredPhase),
    );
}

function addClosureAnchors(work: DeliveryTask, ticket: string, variant: string) {
  const updated = [
    'phase: verify',
    'phase_anchors:',
    variant === 'rewrite anchor'
      ? `  - scenario-gate: ${ticketPath}/test-definitions.md`
      : existingAnchor,
    `  - verify: ${ticketPath}/test-definitions.md`,
    `  - done: ${variant === 'foreign anchor' ? '.project/tickets/OTHER1-task' : ticketPath}/verify.md`,
  ];
  switch (variant) {
    case 'quoted anchor': {
      updated[3] = `  - "verify: ${ticketPath}/test-definitions.md"`;
      break;
    }
    case 'ambiguous anchor': {
      // The hook sees the valid path. The YAML entry also contains a second key.
      updated.push('    scope: expanded');
      break;
    }
    case 'duplicate anchor': {
      updated.push(existingAnchor);
      break;
    }
    case 'missing anchor artifact': {
      updated.push(`  - implement: ${ticketPath}/execution-plan.md`);
      break;
    }
    case 'anchor with scope change': {
      updated.push('scope: expanded');
      break;
    }
    // No default
  }
  work.write(
    ticket,
    work
      .read(ticket)
      .replace(variant === 'new anchors' ? 'phase: verify' : anchoredPhase, () =>
        updated.join('\n'),
      ),
  );
}

function closeFeature(work: DeliveryTask, ticket: string, variant: string) {
  const { read, write, commit } = work;
  if (variant === 'later code') write('answer.cjs', 'module.exports = 21 * 2;\n');
  else if (variant === 'unknown file') write('extra.cjs', 'module.exports = 1;\n');
  write(
    ticket,
    read(ticket)
      .replace('slug: local-task', () =>
        variant === 'scope change' ? 'slug: local-task\nscope: something-else' : 'slug: local-task',
      )
      .replace('phase: verify', 'phase: done')
      .replace('status: in_progress', 'status: done'),
  );
  switch (variant) {
    case 'rewritten history': {
      write(ticket, read(ticket).replace('Previous record', 'Different record'));
      break;
    }
    case 'complete': {
      write(ticket, `${read(ticket)}\n## Work Log\n\n- Closed after verification.\n`);
      break;
    }
    case 'append outside log': {
      write(ticket, `${read(ticket)}\n- Expand scope after approval.\n`);
      break;
    }
    case 'append after evidence':
    case 'append inside log': {
      write(
        ticket,
        read(ticket).replace('Previous record', 'Previous record\n- Closed after verification.'),
      );
      break;
    }
    // No default
  }
  commit('close feature');
}

afterEach(cleanupTrustedReviewerDirectories);

it('does not accept a ticket review in place of a deleted spec', () => {
  withTask((work, cwd) => {
    const spec = `${ticketPath}/spec.md`;
    work.write(spec, '# Return the answer\n');
    work.commit('plan with a spec');
    work.git('rm', spec);
    reviewedFeature(work, cwd, 'reviewed deletion', 'ticket.md');
    expect(work.verify()).toMatchObject({
      state: 'action_required',
      data: { gap: expect.stringContaining('spec.md') },
    });
    expect(work.attempts()).toEqual([]);
  });
});

const featureIntakes = ['spec.md', 'ticket.md'];

it('honors projects that require review only at implementation exit', () => {
  withTask((work, cwd) => {
    reviewedFeature(work, cwd, 'implementation gate only');
    expect(work.verify().state).toBe('changed');
    expect(work.ready()).toBe(true);
  });
});

it('withholds closure until the verification report has its required review', () => {
  withTask((work, cwd) => {
    reviewedFeature(work, cwd, 'missing report review');
    expect(work.status()).toMatchObject({
      state: 'action_required',
      data: { closure: 'open', gap: expect.stringContaining('independent review') },
    });
    closeFeature(work, `${ticketPath}/ticket.md`, 'complete');
    const missing = {
      state: 'action_required',
      data: { gap: expect.stringContaining('verify.md') },
    };
    expect(work.verify()).toMatchObject(missing);
    expect(work.status()).toMatchObject(missing);
    expect(work.attempts()).toEqual([]);
    expect(existsSync(nodePath.join(cwd, receiptPath))).toBe(false);

    const report = `${ticketPath}/verify.md`;
    const approval = qualityReview(cwd).run('--', report);
    expect(approval.status).toBe('approved');
    const approved = work.status();
    expect(approved).toMatchObject({
      state: 'action_required',
      data: { gap: expect.stringContaining(approval.review_id) },
    });
    expect(approved).toMatchObject({
      data: { gap: expect.stringContaining('--ticket ABC123-local-task --phase verify') },
    });
    recordReportApproval(work, approval.review_id);
    expect(work.verify().state).toBe('changed');
    expect(work.ready()).toBe(true);
    expect(work.status().state).toBe('healthy');
    expect(work.attempts()).toHaveLength(1);
    work.write(report, `${work.read(report)}\nChanged evidence.\n`);
    work.commit('edit the report after review');
    expect(work.verify()).toMatchObject(missing);
    expect(work.attempts()).toHaveLength(1);
  });
});

it('keeps the report approval when its ticket context records closure', () => {
  withTask((work, cwd) => {
    reviewedFeature(work, cwd, 'missing report review');
    const ticket = `${ticketPath}/ticket.md`;
    const report = `${ticketPath}/verify.md`;
    work.commit('save the audited report');
    const review = qualityReview(cwd);
    const approval = review.run('--context', ticket, 'answer.cjs', '--', report);
    expect(approval.status).toBe('approved');
    recordReportApproval(work, approval.review_id);
    closeFeature(work, ticket, 'complete');

    const status = () => review.status(approval.review_id).data.status;
    expect(status()).toBe('approved');
    expect(work.verify().state).toBe('changed');
    expect(work.ready()).toBe(true);

    const answer = work.read('answer.cjs');
    work.write('answer.cjs', 'module.exports = 0;\n');
    expect(status()).toBe('stale');
    work.write('answer.cjs', answer);
    expect(status()).toBe('approved');

    work.write(ticket, work.read(ticket).replace('status: done', 'status: done\nscope: changed'));
    work.commit('change the reviewed scope');
    expect(status()).toBe('stale');
  });
});

function recordReportApproval(work: DeliveryTask, id: string) {
  const log = '.project/skill-invocations.log';
  const stamp = `review:ABC123-local-task:phase@verify author:codex reviewer:claude independence:cross-agent review-id:${id}`;
  work.write(log, `${work.read(log)}${new Date().toISOString()} test ${stamp}\n`);
}

function approveReport(work: DeliveryTask, cwd: string) {
  const approval = qualityReview(cwd, work.reviewKeyRoot).run('--', `${ticketPath}/verify.md`);
  expect(approval.status).toBe('approved');
  recordReportApproval(work, approval.review_id);
}

it.each(featureIntakes)('rechecks the saved patch for %s in the packaged Ready hook', intake => {
  // The hook rejects project-owned keys and reads the host's state directory.
  const reviewKeyRoot = createTemporaryDirectory();
  onTestFinished(() => {
    removeTemporaryDirectory(reviewKeyRoot);
  });
  withTask((work, cwd) => {
    reviewedFeature(work, cwd, 'reviewed deletion', intake);
    expect(work.verify().state).toBe('changed');
    const receipt = work.read(receiptPath);
    const head = work.git('rev-parse', 'HEAD');
    const patch = work.read(patchFile);
    const plugin = codexAsset();
    const hook = ['hook', 'codex', 'pre-tool-use', '--plugin-hook'];
    const input = JSON.stringify({
      cwd,
      hook_event_name: 'PreToolUse',
      session_id: 'delivery',
      tool_name: 'Bash',
      tool_input: { command: 'gh pr ready' },
    });
    const checkReady = (decision: 'allow' | 'deny') => {
      const output = execFileSync(
        'bun',
        ['--no-env-file', '--cwd', plugin, './runtime/cli.js', ...hook],
        {
          input,
          encoding: 'utf8',
          timeout: TIMEOUT_QUICK,
          env: {
            PATH: process.env.PATH,
            PLUGIN_ROOT: plugin,
            XDG_STATE_HOME: reviewKeyRoot,
            HOME: reviewKeyRoot,
          },
        },
      );
      const verdict = output.trim()
        ? JSON.parse(output).hookSpecificOutput
        : { permissionDecision: 'allow' };
      expect(verdict.permissionDecision, verdict.permissionDecisionReason).toBe(decision);
      if (decision === 'deny')
        expect(verdict.permissionDecisionReason).toMatch(/independent review/iu);
      expect(work.git('rev-parse', 'HEAD')).toBe(head);
      expect(work.read(receiptPath)).toBe(receipt);
      expect(work.attempts()).toEqual([head]);
    };
    checkReady('allow');
    work.write(patchFile, `${patch}extra text\n`);
    checkReady('deny');
    work.write(patchFile, patch);
    checkReady('allow');
  }, reviewKeyRoot);
});

it('recovers the original review when a misplaced closing note is moved to the end of the log', () => {
  withTask((work, cwd) => {
    reviewedFeature(work, cwd, 'reconciled ticket');
    const ticket = `${ticketPath}/ticket.md`;
    const audited = work.read(ticket);
    const note = '- Verified the final change';
    work.write(
      ticket,
      audited.replace('- Reconciled plan', entry => `${note}\n${entry}`),
    );
    work.commit('insert a note before the audited entry');
    expect(work.verify()).toMatchObject({ state: 'action_required' });
    expect(work.attempts()).toEqual([]);

    work.write(ticket, `${audited}${note}\n`);
    const corrected = work.commit('append the note after the audited entry');
    expect(work.verify()).toMatchObject({ state: 'changed' });
    expect(work.attempts()).toEqual([corrected]);
  });
});

it('closes only after a follow-up explicitly resolves the earlier delivery finding', () => {
  withTask((work, cwd) => {
    reviewedFeature(work, cwd, 'no review');
    const bin = installReviewer();
    const report = `${ticketPath}/verify.md`;
    const packet = () => JSON.parse(readFileSync(nodePath.join(bin, 'packet.json'), 'utf8'));
    const review = (answer: 'reject' | 'generic' | 'check' | 'different') => {
      const needsContext = answer === 'reject';
      const output = {
        schema_version: 1,
        reviewer_agent: 'claude',
        summary: needsContext ? 'Need runner evidence' : 'Verified the module',
        verdict: needsContext ? 'request_changes' : 'approve',
        findings: needsContext ? [{ severity: 'error', message: 'Show the test runner' }] : [],
        ...((answer === 'check' || answer === 'different') && { prior_findings_resolved: true }),
      };
      writeTestFile(
        bin,
        'claude',
        String.raw`${claudeReviewerShellPrelude()}
printf '%s' "$payload" | tail -1 > "${bin}/packet.json"
printf '{"dispatch_id":"%s",${JSON.stringify(output).slice(1)}\n' "$dispatch_id"`,
      );
      const result = runCliSync(
        [
          'review',
          'run',
          'quality-review',
          '--json',
          '--no-input',
          '--context',
          `${ticketPath}/spec.md`,
          ...(needsContext ? [] : ['check.cjs']),
          ...(answer === 'different' ? [] : ['obsolete.cjs']),
          '--',
          'answer.cjs',
          `${ticketPath}/ticket.md`,
          report,
        ],
        {
          cwd,
          env: {
            PATH: `${bin}:/usr/bin:/bin`,
            SAFEWORD_AGENT_RUNTIME: 'codex',
            SAFEWORD_NO_UPDATE_CHECK: '1',
            SAFEWORD_REVIEW_KEY_ROOT: nodePath.join(cwd, '.review-keys'),
          },
        },
      );
      const { data } = JSON.parse(result.stdout);
      expect(data.status, result.stdout).toBe(needsContext ? 'changes_requested' : 'approved');
      return data.review_id as string;
    };
    const first = review('reject');
    const record = `.safeword/state/reviews/${first}.json`;
    const original = work.read(record);
    review('different');
    expect(packet().prior_reviews).toBeUndefined();
    expect(work.verify()).toMatchObject({ state: 'action_required' });
    review('generic');
    expect(packet().prior_reviews).toMatchObject([{ review_id: first }]);
    expect(work.verify()).toMatchObject({ state: 'action_required' });
    work.write(report, `${work.read(report)}\nAudit passed.\n`);
    work.commit('record audit after review');
    recordReportApproval(work, review('check'));
    expect(packet()).toMatchObject({
      prior_reviews: [{ review_id: first, findings: [{ message: 'Show the test runner' }] }],
      context_files: expect.arrayContaining([expect.objectContaining({ path: 'check.cjs' })]),
    });
    const resolved = work.verify();
    expect(resolved.state, JSON.stringify(resolved)).toBe('changed');
    expect(work.read(record)).toBe(original);
    review('reject');
    expect(packet().prior_reviews).toBeUndefined();
    expect(work.verify()).toMatchObject({ state: 'action_required' });
  });
});

const approach = `${ticketPath}/impl-plan.md`;
const execution = `${ticketPath}/execution-plan.md`;

function qualityReview(cwd: string, reviewKeyRoot = nodePath.join(cwd, '.review-keys')) {
  const env = {
    PATH: `${installReviewer()}:/usr/bin:/bin`,
    SAFEWORD_AGENT_RUNTIME: 'codex',
    SAFEWORD_NO_UPDATE_CHECK: '1',
    SAFEWORD_REVIEW_KEY_ROOT: reviewKeyRoot,
  };
  const review = (...args: string[]) => {
    const result = runCliSync(['review', ...args], { cwd, env });
    return JSON.parse(result.stdout) as {
      data: { status: string; review_id: string };
      next_actions: { command: string; mutates: boolean }[];
    };
  };
  return {
    run: (...args: string[]) =>
      review('run', 'quality-review', '--json', '--no-input', ...args).data,
    status: (id: string) => review('status', id, '--json'),
  };
}

it('identifies a pass on the previous feature commit without clearing the new review requirement', () => {
  withTask((work, cwd) => {
    reviewedFeature(work, cwd, 'complete');
    expect(work.verify().state).toBe('changed');
    const receipt = work.read(receiptPath);
    const runs = work.attempts();
    work.write('answer.cjs', 'module.exports = 21 * 2;\n');
    const head = work.commit('change how the answer is computed');

    expect(work.status()).toMatchObject({
      state: 'action_required',
      data: { closure: 'stale', head_sha: head, gap: expect.stringContaining('answer.cjs') },
    });
    expect(work.ready()).toBe(false);
    expect(work.read(receiptPath)).toBe(receipt);
    expect(work.attempts()).toEqual(runs);
  });
});

function objections(cwd: string) {
  const bin = installReviewer();
  writeTestFile(
    bin,
    'claude',
    String.raw`${claudeReviewerShellPrelude()}
  printf '{"schema_version":1,"dispatch_id":"%s","reviewer_agent":"claude","verdict":"request_changes","summary":"Incorrect result","findings":[{"severity":"error","message":"Check the answer"}]}\n' "$dispatch_id"`,
  );
  primeFakeReviewer(nodePath.join(bin, 'claude'));
  const objectTo = (file: string) => {
    const result = runCliSync(
      ['review', 'run', 'quality-review', '--json', '--no-input', '--', file],
      {
        cwd,
        env: {
          PATH: `${bin}:/usr/bin:/bin`,
          SAFEWORD_AGENT_RUNTIME: 'codex',
          SAFEWORD_NO_UPDATE_CHECK: '1',
          SAFEWORD_REVIEW_KEY_ROOT: nodePath.join(cwd, '.review-keys'),
        },
      },
    );
    const { data } = JSON.parse(result.stdout);
    expect(data.status).toBe('changes_requested');
    return data.review_id as string;
  };
  return objectTo;
}

it.each(featureIntakes)('withdraws %s patch approval after a source file objection', intake => {
  withTask((work, cwd) => {
    reviewedFeature(work, cwd, 'reviewed deletion', intake);
    expect(work.verify().state).toBe('changed');
    expect(work.ready()).toBe(true);
    const objection = objections(cwd)('answer.cjs');
    expect(work.status()).toMatchObject({
      state: 'action_required',
      data: { gap: expect.stringContaining(objection) },
    });
    expect(work.ready()).toBe(false);
  });
});

it('checks implementation approval against the configured release branch', () => {
  withTask((work, cwd) => {
    work.git('update-ref', 'refs/remotes/origin/main', 'HEAD^');
    work.git('branch', 'release', 'HEAD');
    work.write('answer.cjs', 'module.exports = 6 * 7;\n');
    work.commit('change after release');
    work.write(
      patchFile,
      `${work.git('diff', '--no-ext-diff', '--binary', 'release', 'HEAD', '--')}\n`,
    );
    vi.stubEnv('SAFEWORD_AUDIT_BASE_REF', 'release');
    try {
      const scope = reviewClaimContext(cwd, nodePath.join(cwd, ticketPath));
      expect(scope.coversImplementationDiff?.([patchFile])).toBe(true);
      expect(scope.implementationFiles).toEqual(['answer.cjs']);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

function auditRecorder(cwd: string) {
  return (name: string) =>
    runCliSync(['project', 'record-skill-invocation', name, 'test', '--json'], {
      cwd,
      env: { SAFEWORD_AGENT_RUNTIME: 'claude' },
    });
}

it('does not credit an audit that inspected different code from the committed change', () => {
  withTask((work, cwd) => {
    reviewedFeature(work, cwd, 'no audit');
    work.git('switch', '-qc', 'delivery', 'HEAD^');
    work.write('.project/quality-state-test.json', JSON.stringify({ activeTicket: 'ABC123' }));
    const record = auditRecorder(cwd);
    const report = `${ticketPath}/verify.md`;
    work.write(report, `${work.read(report)}\nLocal checks passed.\n`);
    work.git('restore', '--source=origin/main', 'answer.cjs');
    expect.soft(record('audit').exitCode).not.toBe(0);
    work.git('restore', 'answer.cjs');
    expect(record('audit').exitCode).toBe(0);
    work.git('restore', '--staged', '--worktree', '--source=origin/main', 'answer.cjs');
    expect(record('audit-passed').exitCode).not.toBe(0);
  });
});

it('withdraws verified closure when a later review objects to just one approved file', () => {
  withTask((work, cwd) => {
    reviewedFeature(work, cwd, 'no review');
    const review = qualityReview(cwd);
    const approval = review.run(
      '--context',
      `${ticketPath}/spec.md`,
      '--',
      'answer.cjs',
      `${ticketPath}/ticket.md`,
      `${ticketPath}/verify.md`,
    );
    expect(approval.status).toBe('approved');
    recordReportApproval(work, approval.review_id);
    expect(work.verify().state).toBe('changed');
    const receipt = work.read(receiptPath);
    const tests = work.attempts();
    const objectTo = objections(cwd);
    objectTo('obsolete.cjs');
    expect(work.status().state).toBe('healthy');
    expect(work.ready()).toBe(true);
    const objection = objectTo('answer.cjs');
    expect(review.status(approval.review_id).data.status).toBe('superseded');
    const blocked = { state: 'action_required', data: { gap: expect.stringContaining(objection) } };
    expect.soft(work.status()).toMatchObject(blocked);
    expect.soft(work.ready()).toBe(false);
    expect(work.read(receiptPath)).toBe(receipt);
    expect.soft(work.verify()).toMatchObject(blocked);
    expect.soft(work.attempts()).toEqual(tests);
    expect(existsSync(nodePath.join(cwd, receiptPath))).toBe(false);
  });
});

it('points a stale saved diff to the current whole-change approval only while it covers the work', () => {
  withTask((work, cwd) => {
    work.git('update-ref', 'refs/remotes/origin/main', work.head);
    const spec = `${ticketPath}/spec.md`;
    const review = qualityReview(cwd);
    const saveDiff = () => {
      work.write(patchFile, `${work.git('diff', '--binary', 'origin/main', 'HEAD')}\n`);
    };
    work.write(spec, '# Public API\n');
    work.write('answer.cjs', 'module.exports = 40 + 2;\n');
    work.commit('first implementation');
    saveDiff();
    const old = review.run('--context', spec, '--', patchFile);
    expect(old.status).toBe('approved');
    work.write('answer.cjs', 'module.exports = 6 * 7;\n');
    work.commit('revise implementation');
    saveDiff();
    const status = () => review.status(old.review_id);
    expect(status()).toMatchObject({
      data: { status: 'stale' },
      next_actions: [{ mutates: true }],
    });
    const current = review.run('--', spec, 'answer.cjs');
    expect(current.status).toBe('approved');
    expect(status()).toMatchObject({
      data: { status: 'stale', review_id: old.review_id },
      findings: [{ code: 'REVIEW_STALE', message: expect.stringContaining(current.review_id) }],
      next_actions: [
        { command: expect.stringContaining(`review status ${current.review_id}`), mutates: false },
      ],
    });
    work.write('answer.cjs', 'module.exports = 41;\n');
    expect(status().next_actions[0]?.mutates).toBe(true);
  });
});

it('keeps whole-change approval after a committed receipt refresh but not a proof or code edit', () => {
  withTask((work, cwd) => {
    work.git('update-ref', 'refs/remotes/origin/main', work.head);
    const spec = `${ticketPath}/spec.md`;
    work.write(spec, '# Public API\n');
    work.write('answer.cjs', 'module.exports = 6 * 7;\n');
    const plan = executionPlan().replace(
      '| open | missing |  |  |',
      '| complete | current_revision_real_boundary | first | receipt:old |',
    );
    work.write(execution, plan);
    work.commit('finish implementation');
    const review = qualityReview(cwd);
    const job = review.run('--', spec, 'answer.cjs', execution);
    expect(job.status).toBe('approved');
    const status = () => review.status(job.review_id).data.status;
    const refreshed = plan.replace('first | receipt:old', 'second | receipt:new');
    work.write(execution, refreshed);
    work.commit('refresh proof on closing revision');
    expect(status()).toBe('approved');
    work.write(execution, refreshed.replace('| proof | complete', '| other | complete'));
    expect(status()).toBe('stale');
    work.write(execution, refreshed);
    work.write('answer.cjs', 'module.exports = 41;\n');
    work.commit('change the implementation');
    expect(status()).toBe('stale');
  });
});

it('keeps the approved implementation review current through only a forward status flip', () => {
  withTask((work, cwd) => {
    const spec = `${ticketPath}/spec.md`;
    const planned = '# Approach\n\n**Status:** planned\n\nReturn a number\n';
    const implemented = planned.replace('planned', 'implemented');
    work.write(approach, planned);
    work.write(spec, '# Public API\n');
    work.write('answer.cjs', 'module.exports = 6 * 7;\n');
    work.commit('finish implementation');
    const review = qualityReview(cwd);
    const job = review.run('--context', spec, '--', 'answer.cjs', approach);
    expect(job.status).toBe('approved');
    const status = () => review.status(job.review_id).data.status;
    work.write(approach, implemented);
    expect(status()).toBe('approved');
    work.write(approach, implemented.replace('number', 'string'));
    expect(status()).toBe('stale');
    work.write(approach, implemented);
    work.write('answer.cjs', 'module.exports = 43;\n');
    expect(status()).toBe('stale');
  });
});

it.each([
  [approach, '**Status:** planned', '**Status:** implemented', 'changed'],
  [approach, '**Status:** planned\n', '', 'action_required'],
  [approach, '**Status:** implemented', '**Status:** planned', 'action_required'],
  [approach, 'Return a number', 'Return a string', 'action_required'],
  [
    execution,
    '| open | missing | | |',
    '| complete | real_boundary | HEAD | tests |',
    'action_required',
  ],
  [execution, 'proof-1', 'proof-2', 'action_required'],
] as const)('checks reconciliation of %s when replacing %s', (file, from, to, expected) => {
  withTask((work, cwd) => {
    const status = from === '**Status:** implemented' ? 'implemented' : 'planned';
    work.write(approach, `# Approach\n\n**Status:** ${status}\n\nReturn a number\n`);
    if (file === execution)
      work.write(
        execution,
        [
          '# Execution Plan',
          '## Delivery checklist',
          '<!-- safeword:delivery-checklist:v1 -->',
          '| ID | Category | Obligation | Owner | Required proof | Disposition | Evidence class | Revision | Evidence, reason, or dependency |',
          '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
          '| item-1 | tests | Run tests | contributor | proof-1 | open | missing | | |',
          '',
        ].join('\n'),
      );
    reviewedFeature(work, cwd, 'complete');
    const original = work.read(file);
    expect(original).toContain(from);
    work.write(
      file,
      original.replace(from, () => to),
    );
    work.commit('update ticket records');
    const result = work.verify();
    expect(result.state, JSON.stringify(result)).toBe(expected);
    if (expected === 'action_required') expect(work.attempts()).toEqual([]);
    expect(work.ready()).toBe(expected === 'changed');
  });
});

it.each([
  'new anchors',
  'quoted anchor',
  'automatic close',
  'append anchors',
  'foreign anchor',
  'missing anchor artifact',
  'rewrite anchor',
  'duplicate anchor',
  'ambiguous anchor',
  'anchor with scope change',
  'reviewed ticket',
  'reviewed spec',
  'spec context only',
  'reconciled ticket',
  'changed decision',
  'append outside log',
  'append inside log',
  'append after evidence',
  ...patchOnly,
  ...deletionCases,
  'short base',
  'rewritten history',
  'scope change',
  'no review',
  'wrong target',
  'no audit',
  'wrong session',
  'later code',
  'unknown file',
  'complete',
])('checks feature evidence for %s', variant => {
  withTask((work, cwd) => {
    reviewedFeature(work, cwd, variant);
    expect(work.git('status', '--porcelain')).toBe('');
    const result = work.verify();
    const complete = [
      'new anchors',
      'quoted anchor',
      'automatic close',
      'append anchors',
      'complete',
      'reviewed ticket',
      'reviewed spec',
      'patch adds spec',
      'reconciled ticket',
      'reviewed deletion',
      'labeled deletion patch',
      'append inside log',
      'append after evidence',
    ].includes(variant);
    expect(result.state, JSON.stringify(result)).toBe(complete ? 'changed' : 'action_required');
    expect(existsSync(nodePath.join(cwd, receiptPath))).toBe(complete);
    expect(work.ready()).toBe(complete);
  });
});
it('never looks up or installs another CLI to resolve the final suite', () => {
  vi.stubEnv('SAFEWORD_CLI', '/missing-stale-host.js');
  try {
    withTask(({ verify, attempts, head }) => {
      expect(verify().state).toBe('changed');
      expect(attempts()).toEqual([head]);
    });
  } finally {
    vi.unstubAllEnvs();
  }
});

it('reports an operational error if the receipt path is a directory', () => {
  withTask(({ verify, attempts }, cwd) => {
    mkdirSync(nodePath.join(cwd, receiptPath));
    expect(verify()).toMatchObject({ state: 'failed', exitCode: 1, changed: false });
    expect(attempts()).toEqual([]);
  });
});

it('reports contention without revoking a result or starting a second suite', () => {
  withTask(({ verify, write, read, head, attempts }) => {
    expect(verify().state).toBe('changed');
    const original = read(receiptPath);
    write('.git/safeword-closure.lock', String(process.pid));
    expect(verify()).toMatchObject({ state: 'action_required', changed: false });
    expect(attempts()).toEqual([head]);
    expect(read(receiptPath)).toBe(original);
  });
});

it.each(['legacy', 'malformed', 'future'])('reports one recovery for a %s receipt', kind => {
  withTask(({ status, ready, write, head, attempts }) => {
    write(
      receiptPath,
      kind === 'malformed'
        ? 'invalid'
        : JSON.stringify({
            schema_version: kind === 'legacy' ? 1 : 9,
            ticket_id: 'ABC123',
            head_sha: head,
          }),
    );
    expect(status()).toMatchObject({
      state: 'action_required',
      data: { gap: expect.stringContaining('verify-closure') },
    });
    expect(ready()).toBe(false);
    expect(attempts()).toEqual([]);
  });
});
it('accepts the documented warning verdict after a recorded audit', () => {
  withTask((work, cwd) => {
    reviewedFeature(work, cwd, 'no audit');
    work.git('switch', '-qc', 'delivery', 'HEAD^');
    work.write('.project/quality-state-test.json', JSON.stringify({ activeTicket: 'ABC123' }));
    work.write('.project/skill-invocations.log', '');
    const audit = runCliSync(['project', 'record-skill-invocation', 'audit', 'test', '--json'], {
      cwd,
      env: { SAFEWORD_AGENT_RUNTIME: 'claude' },
    });
    expect(audit.exitCode, audit.stderr).toBe(0);
    closeFeature(work, `${ticketPath}/ticket.md`, 'complete');
    const report = `${ticketPath}/verify.md`;
    work.write(report, `${work.read(report)}\nAudit passed with warnings\n`);
    work.commit('record the passing audit with warnings');
    approveReport(work, cwd);
    const result = work.verify();
    expect(result.state, JSON.stringify(result)).toBe('changed');
  });
});

it('records the completed audit on master and keeps the verdict independent of the summary', () => {
  withTask((work, cwd) => {
    reviewedFeature(work, cwd, 'no audit');
    work.git('switch', '-qc', 'delivery', 'HEAD^');
    work.git('update-ref', 'refs/heads/master', work.git('rev-parse', 'origin/main'));
    work.git('update-ref', '-d', 'refs/remotes/origin/main');
    work.git('update-ref', '-d', 'refs/heads/main');
    work.write('.project/quality-state-test.json', JSON.stringify({ activeTicket: 'ABC123' }));
    const record = auditRecorder(cwd);
    const report = `${ticketPath}/verify.md`;
    const original = work.read(report);
    expect(record('audit').exitCode).toBe(0);
    work.write(report, `${original}\nDifferent evidence\n`);
    expect(record('audit-passed').exitCode).not.toBe(0);
    work.write(report, original);
    expect(record('audit-passed').exitCode).toBe(0);
    expect(work.read(report)).toContain('Audit passed');
    work.write(report, `${original}\nNo issues found in the two examples.\n`);
    approveReport(work, cwd);
    closeFeature(work, `${ticketPath}/ticket.md`, 'complete');
    expect(work.verify().state).toBe('changed');
    expect(work.ready()).toBe(true);
  });
});

it('points to a missing base before a feature audit starts', () => {
  withTask((work, cwd) => {
    reviewedFeature(work, cwd, 'no audit');
    work.git('switch', '-qc', 'delivery', 'HEAD^');
    work.write('.project/quality-state-test.json', JSON.stringify({ activeTicket: 'ABC123' }));
    const log = '.project/skill-invocations.log';
    const before = work.read(log);
    const result = runCliSync(['project', 'record-skill-invocation', 'audit', 'test', '--json'], {
      cwd,
      env: { SAFEWORD_AGENT_RUNTIME: 'claude', SAFEWORD_AUDIT_BASE_REF: 'missing-base' },
    });
    expect(result.exitCode).not.toBe(0);
    expect(result.stdout).toContain('SAFEWORD_AUDIT_BASE_REF');
    expect(work.read(log)).toBe(before);
  });
});

it('binds a passing audit to its actual invocation without retyping any IDs', () => {
  withTask((work, cwd) => {
    reviewedFeature(work, cwd, 'no audit');
    const report = `${ticketPath}/verify.md`;
    const original = work.read(report);
    work.git('switch', '-qc', 'delivery', 'HEAD^');
    const verifiedReport = `${original}\nTests passed.  \nTwo examples checked.\n\n\`\`\`text\nAudit passed\n\`\`\`\n`;
    work.write(report, verifiedReport);
    work.write('.project/quality-state-test.json', JSON.stringify({ activeTicket: 'ABC123' }));
    work.write('.project/skill-invocations.log', '');
    const result = runCliSync(['project', 'record-skill-invocation', 'audit', 'test', '--json'], {
      cwd,
      env: { SAFEWORD_AGENT_RUNTIME: 'claude' },
    });
    expect(result.exitCode, result.stderr).toBe(0);
    const ticket = `${ticketPath}/ticket.md`;
    closeFeature(work, ticket, 'complete');
    expect(work.verify().state).toBe('action_required');
    const formatted = verifiedReport.replace('passed.  \n', 'passed.\n\n');
    const complete = `${formatted}\n## Audit\n\n- **Audit passed**\n\n### Summary\n\nAudit passed\n`;
    work.write(report, complete.replace('Two examples', 'Five examples'));
    work.commit('alter the claim after audit');
    expect(work.verify().state).toBe('action_required');
    expect(work.attempts()).toEqual([]);
    work.write(report, complete);
    approveReport(work, cwd);
    const final = work.commit('preserve the audited claims with clean Markdown spacing');
    const verified = work.verify();
    expect(verified.state, JSON.stringify(verified)).toBe('changed');
    expect(work.attempts()).toEqual([final]);
    work.write('answer.cjs', 'module.exports = 21 * 2;\n');
    work.commit('change code since the audit');
    expect(work.verify()).toMatchObject({
      data: { gap: expect.stringContaining('after the audit') },
    });
  });
});

it('preserves a listed audit record and requires review of actual parent changes', () => {
  withTask((work, cwd) => {
    const parent = '.project/tickets/XYZ789-parent/ticket.md';
    work.write(parent, '---\nid: XYZ789\ntype: epic\nchildren: [ABC123]\n---\nOriginal scope\n');
    const ticket = `${ticketPath}/ticket.md`;
    work.write(ticket, work.read(ticket).replace('type: task', 'type: task\nparent: XYZ789'));
    reviewedFeature(work, cwd, 'complete');
    const report = `${ticketPath}/verify.md`;
    work.write(report, work.read(report).replace('Safeword audit:', '- Safeword audit:'));
    work.commit('show the audit result in a list');
    approveReport(work, cwd);
    expect(work.verify().state).toBe('changed');
    work.write(parent, work.read(parent).replace('Original scope', 'Expanded scope'));
    work.commit('change the parent contract');
    expect(work.verify()).toMatchObject({ data: { gap: expect.stringContaining(parent) } });
  });
});

it('reads the ticket ID from frontmatter and explains the failed check', () => {
  withTask(({ read, write, commit, status, verify, attempts }) => {
    const path = `${ticketPath}/ticket.md`;
    const original = read(path);
    write(path, original.replace('id: ABC123', 'id: "ABC123"'));
    const head = commit('quote ticket ID');
    expect(verify().state).toBe('changed');
    expect(status().state).toBe('healthy');
    write(path, original.replace('id: ABC123', "id: 'OTHER'"));
    commit('change identity');
    expect(status()).toMatchObject({ data: { gap: expect.stringMatching(/disagree/iu) } });
    write(path, original);
    write(`${ticketPath}/verify.md`, '**PR Scope:** ✅ In scope\n**Deps:** Failed\n');
    commit('dependency check failed');
    expect(status()).toMatchObject({ data: { gap: expect.stringMatching(/Deps failed/iu) } });
    expect(attempts()).toEqual([head]);
  });
});

it('names the unfinished phase for a task marked done after verification', () => {
  withTask(work => {
    const ticket = `${ticketPath}/ticket.md`;
    work.write(ticket, work.read(ticket).replace('phase: done', 'phase: implement'));
    work.commit('close status after verification');
    const review = 'be3d5254-63a1-44ae-891f-71bc2e807b15';
    work.write(
      '.project/skill-invocations.log',
      `review:ABC123-local-task:phase@implement author:codex reviewer:claude independence:cross-agent review-id:${review}\n`,
    );
    for (const check of [work.status, work.verify]) {
      expect(check()).toMatchObject({
        state: 'action_required',
        data: { closure: 'open', gap: expect.stringContaining('phase: done') },
        next_actions: [],
      });
    }
    expect(work.attempts()).toEqual([]);
    expect(work.ready()).toBe(false);
  });
});

it('keeps approval when the reviewed task closes and withdraws it when scope changes', () => {
  withTask((work, cwd) => {
    const ticket = `${ticketPath}/ticket.md`;
    const initial = work
      .read(ticket)
      .replace('phase: done', 'phase: implement')
      .replace('status: done', 'status: in_progress');
    work.write(ticket, `${initial}\nReturn the numeric answer.\n`);
    work.commit('review task');
    const review = qualityReview(cwd);
    const approval = review.run('--context', ticket, '--', 'answer.cjs');
    expect(approval.status).toBe('approved');
    const status = () => review.status(approval.review_id).data.status;
    work.write(ticket, work.read(ticket).replace('status: in_progress', 'status: done'));
    work.commit('close ticket status');
    expect(status()).toBe('approved');
    work.write(ticket, work.read(ticket).replace('phase: implement', 'phase: done'));
    work.commit('finish task phase');
    expect(status()).toBe('approved');
    work.write('answer.cjs', 'module.exports = 41;\n');
    expect(status()).toBe('stale');
    work.git('restore', 'answer.cjs');
    expect(status()).toBe('approved');
    work.write(ticket, work.read(ticket).replace('numeric', 'string'));
    work.commit('change requirement');
    expect(status()).toBe('stale');
  });
});

it('keeps a task review covering both code and ticket through committed closing notes', () => {
  withTask(({ read, write, commit, git }, cwd) => {
    const ticket = `${ticketPath}/ticket.md`;
    const open = read(ticket)
      .replace('phase: done', 'phase: implement')
      .replace('status: done', 'status: in_progress');
    write(ticket, `${open}\nReturn a number.\n\n## Work Log\n\n- Fixed the export.\n`);
    commit('prepare task review');
    const review = qualityReview(cwd);
    const records = review.run('--', ticket, `${ticketPath}/verify.md`);
    expect(records.status).toBe('approved');
    const approval = review.run('--context', 'check.cjs', '--', ticket, 'answer.cjs');
    const status = () => review.status(approval.review_id).data.status;
    expect(status()).toBe('approved');

    const closing = read(ticket).replace('status: in_progress', 'status: done');
    write(ticket, `${closing}- Verified the numeric answer.\n`);
    expect(status()).toBe('stale');
    commit('record the passing checks');
    expect(status()).toBe('approved');
    expect(review.status(records.review_id).data.status).toBe('stale');

    write('answer.cjs', 'module.exports = 41;\n');
    expect(status()).toBe('stale');
    git('restore', 'answer.cjs');
    write(ticket, read(ticket).replace('Return a number.', 'Return a string.'));
    commit('change the requirement');
    expect(status()).toBe('stale');
  });
});

it('points an open task to its own checks without asking for a feature scenario', () => {
  withTask(({ read, write, commit, status, attempts, git }) => {
    const ticket = `${ticketPath}/ticket.md`;
    write(
      ticket,
      read(ticket)
        .replace('phase: done', 'phase: implement')
        .replace('status: done', 'status: in_progress'),
    );
    git('rm', `${ticketPath}/verify.md`);
    commit('start task');
    const result = status();
    expect(result).toMatchObject({
      state: 'action_required',
      changed: false,
      data: { closure: 'open', gap: expect.stringMatching(/verif|check/iu) },
    });
    expect(JSON.stringify(result)).not.toMatch(/scenario|delivery-checklist/iu);
    expect(attempts()).toEqual([]);
  });
});

it('points back to the task’s implementation review without treating the log as approval', () => {
  withTask(({ write, read, git, status, attempts }) => {
    const ticket = `${ticketPath}/ticket.md`;
    write(
      ticket,
      read(ticket)
        .replace('phase: done', 'phase: implement')
        .replace('status: done', 'status: in_progress'),
    );
    git('rm', `${ticketPath}/verify.md`);
    const log = '.project/skill-invocations.log';
    const id = 'be3d5254-63a1-44ae-891f-71bc2e807b15';
    const other = 'acebc100-e609-455a-8c70-ad5c2f618846';
    const stamp = (scope: string, review: string) =>
      `review:${scope} author:codex reviewer:claude independence:cross-agent review-id:${review}\n`;
    const unrelated =
      stamp('XYZ789-other:phase@implement', other) + stamp('ABC123-local-task:phase@verify', other);
    write(log, unrelated);
    expect(status()).toMatchObject({ next_actions: [] });
    write(log, stamp('ABC123-local-task:phase@implement', id) + unrelated);
    expect(status()).toMatchObject({
      state: 'action_required',
      changed: false,
      data: { closure: 'open' },
      next_actions: [
        { command: `safeword review status ${id} --json`, mutates: false, requires_human: false },
      ],
    });
    expect(attempts()).toEqual([]);
  });
});

it('names the first unfinished scenario without running project code', () => {
  withTask(({ write, read, commit, attempts, status }) => {
    const ticket = `${ticketPath}/ticket.md`;
    write(
      ticket,
      read(ticket)
        .replace('type: task', 'type: feature')
        .replace('phase: done', 'phase: implement')
        .replace('status: done', 'status: in_progress'),
    );
    write(
      `${ticketPath}/test-definitions.md`,
      '### Scenario: previous\n- [x] RED\n- [x] GREEN\n- [x] REFACTOR\n### Scenario: Preserve the answer\n- [ ] RED\n- [ ] GREEN\n- [ ] REFACTOR\n',
    );
    commit('start another scenario');
    expect(status()).toMatchObject({
      state: 'action_required',
      data: { closure: 'open', gap: expect.stringContaining('Preserve the answer') },
    });
    expect(attempts()).toEqual([]);
  });
});

it('points beyond completed scenarios without running tests or asking for another review', () => {
  withTask(({ write, read, commit, attempts, status, git }) => {
    const ticket = `${ticketPath}/ticket.md`;
    write(
      ticket,
      read(ticket)
        .replace('type: task', 'type: feature')
        .replace('phase: done', 'phase: implement')
        .replace('status: done', 'status: in_progress'),
    );
    write(
      `${ticketPath}/test-definitions.md`,
      '### Scenario: Return the answer\n- [x] RED\n- [x] GREEN\n- [x] REFACTOR\n',
    );
    write(execution, '# Plan\n<!-- safeword:delivery-checklist:v1 -->\n');
    commit('finish scenarios');
    const result = status();
    expect(result).toMatchObject({
      state: 'action_required',
      changed: false,
      data: { closure: 'open', gap: expect.stringMatching(/checklist/iu) },
      next_actions: [
        {
          command: 'safeword ticket delivery-checklist ABC123',
          mutates: false,
          requires_human: false,
        },
      ],
    });
    expect(status()).toEqual(result);
    expect(attempts()).toEqual([]);
    expect(git('status', '--porcelain')).toBe('');
  });
});

it('preserves another ticket’s current receipt when checks fail', () => {
  withTask(({ write, read, verify, head, attempts }) => {
    const other = JSON.stringify({ schema_version: 2, ticket_id: 'OTHER', head_sha: head });
    write(receiptPath, other);
    write('fail', '');
    expect(verify().state).toBe('action_required');
    expect(attempts()).toEqual([head]);
    expect(read(receiptPath)).toBe(other);
  });
});
it('explains an unavailable audit base and accepts an explicit starting commit', () => {
  withTask((work, cwd) => {
    reviewedFeature(work, cwd, 'complete');
    const base = work.git('rev-parse', 'origin/main');
    work.git('update-ref', '-d', 'refs/remotes/origin/main');
    work.git('update-ref', 'refs/heads/main', work.git('rev-parse', 'HEAD'));
    expect(work.verify()).toMatchObject({
      state: 'action_required',
      data: { gap: expect.stringContaining('SAFEWORD_AUDIT_BASE_REF') },
    });
    expect(work.attempts()).toEqual([]);
    try {
      vi.stubEnv('SAFEWORD_AUDIT_BASE_REF', base);
      expect(work.verify().state).toBe('changed');
      expect(work.ready()).toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

it('agrees with feature closure when checking the saved review after ticket edits', () => {
  withTask((work, cwd) => {
    reviewedFeature(work, cwd, 'no review');
    work.git('switch', '--detach', 'HEAD^');
    work.write(patchFile, `${work.git('diff', '--binary', 'origin/main', 'HEAD')}\n`);
    const review = qualityReview(cwd);
    const job = review.run(
      '--context',
      `${ticketPath}/spec.md`,
      `${ticketPath}/ticket.md`,
      '--',
      patchFile,
    );
    expect(job.status).toBe('approved');
    work.git('switch', '-');
    approveReport(work, cwd);
    expect(work.verify().state).toBe('changed');
    const status = () => review.status(job.review_id).data.status;
    expect(status()).toBe('approved');
    work.write('answer.cjs', 'module.exports = 41;\n');
    expect(status()).toBe('stale');
    work.commit('change the implementation after review');
    expect(status()).toBe('stale');
  });
});
