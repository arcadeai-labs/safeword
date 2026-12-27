/**
 * Integration: commit reminders between the LOC threshold and the hard limit.
 *
 * From 400 uncommitted lines the agent gets a note after the tool call, not a
 * denied edit. quality-gates.test.ts covers the block at 1,200 lines.
 */

import { execSync, spawnSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';
import process from 'node:process';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createTemporaryDirectory,
  initGitRepo,
  removeTemporaryDirectory,
  TIMEOUT_QUICK,
  writeTestFile,
} from '../helpers';

const HOOKS = nodePath.resolve(import.meta.dirname, '../../templates/hooks');
const POST_TOOL_QUALITY = nodePath.join(HOOKS, 'post-tool-quality.ts');
const CODEX_POST_TOOL_QUALITY = nodePath.join(HOOKS, 'codex/post-tool-quality.ts');

describe('commit reminders', () => {
  let directory = '';

  beforeEach(() => {
    directory = createTemporaryDirectory();
    initGitRepo(directory);
    writeTestFile(directory, '.safeword/SAFEWORD.md', '# enrolled\n');
    writeTestFile(directory, 'init.txt', 'init');
    execSync('git add . && git commit -qm init', { cwd: directory, stdio: 'pipe' });
  });

  afterEach(() => {
    removeTemporaryDirectory(directory);
  });

  /** Leave exactly `count` uncommitted lines in one tracked file. */
  function stageLines(count: number, file = 'big.ts'): void {
    const body = Array.from({ length: count }, (_, index) => `export const v${index} = ${index};`);
    writeTestFile(directory, file, `${body.join('\n')}\n`);
    execSync(`git add ${file}`, { cwd: directory, stdio: 'pipe' });
  }

  function runHook(script: string, input: Record<string, unknown>): string | undefined {
    const result = spawnSync('bun', [script], {
      input: JSON.stringify({ session_id: 's1', hook_event_name: 'PostToolUse', ...input }),
      cwd: directory,
      env: { ...process.env, CLAUDE_PROJECT_DIR: directory },
      encoding: 'utf8',
      timeout: TIMEOUT_QUICK,
    });
    expect(result.status, result.stderr).toBe(0);
    if (result.stdout.trim() === '') return undefined;
    return (JSON.parse(result.stdout) as { hookSpecificOutput: { additionalContext: string } })
      .hookSpecificOutput.additionalContext;
  }

  /** The note the agent sees after editing the project's code, if any. */
  function noteAfterEdit(): string | undefined {
    return runHook(POST_TOOL_QUALITY, {
      tool_name: 'Edit',
      tool_input: { file_path: nodePath.join(directory, 'big.ts') },
    });
  }

  it('says nothing just below the threshold', () => {
    stageLines(399);

    expect(noteAfterEdit()).toBeUndefined();
  });

  it('names the size and both limits on reaching the threshold, then stays quiet', () => {
    stageLines(400);

    const note = noteAfterEdit();

    expect(note).toContain('400 lines of project code are uncommitted');
    expect(note).toContain('edits are blocked at 1200');
    expect(noteAfterEdit()).toBeUndefined();
  });

  it('speaks up again only after 200 more lines', () => {
    stageLines(590);
    noteAfterEdit();

    stageLines(789);
    expect(noteAfterEdit()).toBeUndefined();

    stageLines(790);
    expect(noteAfterEdit()).toContain('790 lines');
  });

  it('starts over after a commit', () => {
    stageLines(420);
    noteAfterEdit();
    execSync('git commit -qm checkpoint', { cwd: directory, stdio: 'pipe' });

    stageLines(430, 'second.ts');

    expect(noteAfterEdit()).toContain('430 lines');
  });

  it('starts over once the change shrinks below the threshold', () => {
    stageLines(420);
    noteAfterEdit();
    stageLines(100);
    noteAfterEdit();

    stageLines(410);

    expect(noteAfterEdit()).toContain('410 lines');
  });

  it('stays quiet during a merge and speaks up once it is over', () => {
    const mergeHead = nodePath.join(directory, '.git/MERGE_HEAD');
    const head = execSync('git rev-parse HEAD', { cwd: directory, encoding: 'utf8' });
    writeFileSync(mergeHead, head);
    stageLines(420);

    expect(noteAfterEdit()).toBeUndefined();

    rmSync(mergeHead);
    expect(noteAfterEdit()).toContain('420 lines');
  });

  it('keeps both the reminder and a phase review from one Codex patch', () => {
    const ticket = '.project/tickets/ABC123-demo/ticket.md';
    writeTestFile(
      directory,
      ticket,
      '---\nid: ABC123\nslug: demo\ntype: feature\nphase: scenario-gate\nstatus: in_progress\n---\n\n# Demo\n',
    );
    stageLines(420);

    const context = runHook(CODEX_POST_TOOL_QUALITY, {
      cwd: directory,
      tool_name: 'apply_patch',
      tool_input: {
        command: [
          '*** Begin Patch',
          '*** Update File: big.ts',
          '@@',
          '-export const v0 = 1;',
          '+export const v0 = 0;',
          `*** Update File: ${ticket}`,
          '@@',
          '-phase: define-behavior',
          '+phase: scenario-gate',
          '*** End Patch',
        ].join('\n'),
      },
    });

    expect(context).toContain('420 lines');
    expect(context).toContain('scenario-gate');
  });
});
