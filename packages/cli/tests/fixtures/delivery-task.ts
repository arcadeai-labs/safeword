import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { expect } from 'vitest';

import { evaluatePrReadiness } from '../../templates/hooks/lib/pr-readiness-guard.js';
import {
  createTemporaryDirectory,
  initGitRepo,
  removeTemporaryDirectory,
  runCliSync,
  testCliPath,
  writeTestFile,
} from '../helpers.js';

export const ticketPath = '.project/tickets/ABC123-local-task';
export const receiptPath = '.project/readiness-ticket.json';

function taskProject(cwd: string, reviewKeyRoot = nodePath.join(cwd, '.review-keys')) {
  initGitRepo(cwd);
  const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const write = (file: string, content: string) => {
    writeTestFile(cwd, file, content);
  };
  const read = (file: string) => readFileSync(nodePath.join(cwd, file), 'utf8');
  const commit = (message: string) => {
    git('add', '.');
    git('commit', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  write(
    '.gitignore',
    [
      receiptPath,
      '.project/quality-state-*.json',
      'node_modules/',
      '.review-keys/',
      '.safeword/state/',
      '.project/skill-invocations.log',
      '.project/dependency-readiness.json',
      'attempts',
      'fail',
      'mutate',
      '',
    ].join('\n'),
  );
  write('.safeword/enrolled', '');
  write('.safeword/version', '2.0.1\n');
  write('package.json', JSON.stringify({ scripts: { test: 'node check.cjs' } }));
  write(
    'check.cjs',
    [
      "const fs = require('node:fs');",
      "const head = require('node:child_process').execFileSync('git', ['rev-parse', 'HEAD']);",
      "fs.appendFileSync('attempts', head);",
      "require('node:assert/strict').equal(require('./answer.cjs'), 42);",
      "if (fs.existsSync('mutate')) fs.writeFileSync('answer.cjs', 'module.exports = 0;');",
      "if (fs.existsSync('fail')) process.exitCode = 1;",
    ].join('\n'),
  );
  write('answer.cjs', 'module.exports = 42;\n');
  mkdirSync(nodePath.join(cwd, 'node_modules'));
  commit('working version');
  git('branch', '-M', 'main');
  write(
    `${ticketPath}/ticket.md`,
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
  write(`${ticketPath}/verify.md`, '**Tests:** ✅ Passed\n**PR Scope:** ✅ Passed\n');
  const head = commit('close task');
  const invoke = (command: string, ...flags: string[]) => {
    const result = runCliSync(['ticket', command, 'ABC123', '--json', '--no-input', ...flags], {
      cwd,
      env: {
        SAFEWORD_PLUGIN_CLI: testCliPath,
        SAFEWORD_REVIEW_KEY_ROOT: reviewKeyRoot,
      },
    });
    expect(result.timedOut).toBe(false);
    const body = JSON.parse(result.stdout) as {
      state: string;
      schema_version: number;
      data: unknown;
    };
    expect(body, result.stderr).toMatchObject({
      schema_version: 1,
      data: { command: `ticket ${command}` },
    });
    return { ...body, exitCode: result.exitCode };
  };
  return {
    head,
    reviewKeyRoot,
    git,
    commit,
    write,
    read,
    attempts: () =>
      existsSync(nodePath.join(cwd, 'attempts')) ? read('attempts').trim().split('\n') : [],
    ready: () =>
      evaluatePrReadiness(
        cwd,
        undefined,
        process.env,
        () => invoke('delivery-status', '--offline').data,
      ).ok,
    status: () => invoke('delivery-status', '--offline'),
    verify: (...flags: string[]) => invoke('verify-closure', ...flags),
  };
}

export type DeliveryTask = ReturnType<typeof taskProject>;

export function withTask(
  check: (project: DeliveryTask, cwd: string) => void,
  reviewKeyRoot?: string,
) {
  const cwd = createTemporaryDirectory();
  try {
    check(taskProject(cwd, reviewKeyRoot), cwd);
  } finally {
    removeTemporaryDirectory(cwd);
  }
}
