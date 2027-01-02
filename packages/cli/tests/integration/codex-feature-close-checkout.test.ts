/**
 * A Codex session launched in one checkout closes a feature in another. The adapter must
 * judge the scenarios beside the ticket being edited, not the launch checkout's copy.
 */

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { expectHookAllow, expectHookDeny, type HookResult } from '../helpers';

const GATE_PATH = nodePath.resolve(__dirname, '../../templates/hooks/codex/pre-tool-quality.ts');
const TICKET = '.project/tickets/F1AAAA-close-me/ticket.md';
const INCOMPLETE = 'Not all scenarios are complete';

describe('closing a Codex feature from a session launched in another checkout', () => {
  let root: string;
  let launch: string;
  let worktree: string;

  function checkout(name: string, scenario: '[ ]' | '[x]'): string {
    const directory = nodePath.join(root, name);
    const ticketDirectory = nodePath.dirname(nodePath.join(directory, TICKET));
    mkdirSync(ticketDirectory, { recursive: true });
    mkdirSync(nodePath.join(directory, 'packages'));
    mkdirSync(nodePath.join(directory, '.safeword'));
    writeFileSync(nodePath.join(directory, '.safeword', 'SAFEWORD.md'), '# Safeword\n');
    writeFileSync(
      nodePath.join(directory, TICKET),
      '---\nid: F1AAAA\ntype: feature\nphase: done\nstatus: in_progress\n---\n\n# Close me\n',
    );
    writeFileSync(
      nodePath.join(ticketDirectory, 'test-definitions.md'),
      `# Test Definitions\n\n## Rule: It works\n\n- ${scenario} Scenario one\n`,
    );
    expect(spawnSync('git', ['init', '-q', '-b', 'main', directory]).status).toBe(0);
    return directory;
  }

  function closeTicket(filePath: string, cwd: string): HookResult {
    const result = spawnSync('bun', [GATE_PATH], {
      cwd: launch,
      input: JSON.stringify({
        session_id: 'codex-close',
        cwd,
        tool_name: 'apply_patch',
        tool_input: {
          command: `*** Begin Patch\n*** Update File: ${filePath}\n@@\n-status: in_progress\n+status: done\n*** End Patch`,
        },
      }),
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: launch, SAFEWORD_CODEX_DENY_MODE: '' },
    });
    return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
  }

  // Each way a host can name the worktree's ticket.
  const targets: [string, () => [filePath: string, cwd: string]][] = [
    ['a path relative to the worktree', () => [TICKET, worktree]],
    ['a path relative to a worktree folder', () => [`../${TICKET}`, `${worktree}/packages`]],
    ['an absolute path', () => [nodePath.join(worktree, TICKET), launch]],
    [
      'a symlink in the launch checkout',
      () => {
        symlinkSync(worktree, nodePath.join(launch, 'linked'));
        return [`linked/${TICKET}`, launch];
      },
    ],
  ];

  beforeEach(() => {
    const temporary = realpathSync(tmpdir());
    root = mkdtempSync(nodePath.join(temporary, 'codex-close-checkout-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each(targets)('refuses %s when only the launch checkout is complete', (_, target) => {
    launch = checkout('launch', '[x]');
    worktree = checkout('worktree', '[ ]');

    expectHookDeny(closeTicket(...target()), INCOMPLETE);
  });

  it.each(targets)('allows %s when only the worktree is complete', (_, target) => {
    launch = checkout('launch', '[ ]');
    worktree = checkout('worktree', '[x]');

    expectHookAllow(closeTicket(...target()));
  });

  it("still judges the launch checkout's own ticket", () => {
    launch = checkout('launch', '[ ]');

    expectHookDeny(closeTicket(TICKET, launch), INCOMPLETE);
  });
});
