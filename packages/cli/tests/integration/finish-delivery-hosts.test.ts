import { spawnSync } from 'node:child_process';
import nodePath from 'node:path';
import process from 'node:process';

import { expect, it } from 'vitest';

import { receiptPath, withTask } from '../fixtures/delivery-task.js';
import { TIMEOUT_QUICK } from '../helpers.js';
import { candidatePlugin as claude } from '../helpers/claude-candidate.js';
import { codexAsset } from '../helpers/codex-candidate.js';

const root = nodePath.resolve(import.meta.dirname, '../../../..');
const codex = codexAsset();

// Feed events to the packaged entry points. No shell or GitHub command runs.
function checkAdapters(cwd: string, decision: 'allow' | 'deny') {
  const command = 'gh pr ready';
  const bash = {
    cwd,
    hook_event_name: 'PreToolUse',
    session_id: 'delivery',
    tool_name: 'Bash',
    tool_input: { command },
  };
  const cursor = { cwd, workspace_roots: [cwd], conversation_id: 'delivery', command };
  const run = (runtime: string, args: string[], input: object = bash) => {
    const result = spawnSync(runtime, args, {
      cwd,
      input: JSON.stringify(input),
      encoding: 'utf8',
      timeout: TIMEOUT_QUICK,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: cwd,
        CLAUDE_PLUGIN_ROOT: claude,
        PLUGIN_ROOT: codex,
      },
    });
    expect(result.error).toBeUndefined();
    if (decision === 'deny')
      expect(result.stderr + result.stdout).toContain('ticket verify-closure ABC123');
    return result;
  };

  const openCode = run(process.execPath, [
    nodePath.join(root, 'packages/cli/dist/opencode/dispatcher.js'),
  ]);
  expect(openCode.status, openCode.stderr).toBe(decision === 'deny' ? 2 : 0);

  const shell = run(
    'bun',
    [nodePath.join(root, '.safeword/hooks/cursor/before-shell-execution.ts')],
    cursor,
  );
  expect(shell.status, shell.stderr).toBe(0);
  expect(JSON.parse(shell.stdout).permission).toBe(decision);

  for (const args of [
    [
      '--cwd',
      claude,
      nodePath.join(claude, 'runtime/dispatch.js'),
      'PreToolUse',
      '--',
      'bun',
      nodePath.join(claude, 'runtime/hooks/pre-tool-quality.ts'),
    ],
    [
      '--cwd',
      codex,
      nodePath.join(codex, 'runtime/cli.js'),
      'hook',
      'codex',
      'pre-tool-use',
      '--plugin-hook',
    ],
  ]) {
    const hook = run('bun', ['--no-env-file', ...args]);
    expect(hook.status, hook.stderr).toBe(0);
    const verdict =
      hook.stdout.trim() === ''
        ? 'allow'
        : JSON.parse(hook.stdout).hookSpecificOutput.permissionDecision;
    expect(verdict).toBe(decision);
  }
}

it('matches local closure across Claude, Codex, Cursor and the shared OpenCode dispatcher', () => {
  withTask(({ verify, status, git, read, attempts, head }, cwd) => {
    expect(verify()).toMatchObject({ exitCode: 0 });
    const receipt = read(receiptPath);
    expect(status()).toMatchObject({ data: { closure: 'verified', head_sha: head } });
    checkAdapters(cwd, 'allow');
    expect(git('status', '--porcelain')).toBe('');

    git('commit', '--allow-empty', '-m', 'new revision with identical files');
    expect(status()).toMatchObject({
      data: { closure: 'stale', head_sha: git('rev-parse', 'HEAD') },
    });
    checkAdapters(cwd, 'deny');
    expect(read(receiptPath)).toBe(receipt);
    expect(attempts()).toEqual([head]);
    expect(git('status', '--porcelain')).toBe('');
  });
});
