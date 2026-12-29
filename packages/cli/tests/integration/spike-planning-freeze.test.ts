/**
 * The spike checkpoint sits inside plan-implementation, where the planning
 * freeze blocks application code. These tests run the real edit gate against a
 * real spike worktree: experiments run there without loosening the freeze.
 */

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { initGitRepo, removeTemporaryDirectory } from '../helpers';

const HOOKS = nodePath.resolve(import.meta.dirname, '../../templates/hooks');
const TICKET_ID = 'SPK1KE';
const TICKET_FILE = `.project/tickets/${TICKET_ID}-demo/ticket.md`;
const PLAN_FILE = `.project/tickets/${TICKET_ID}-demo/impl-plan.md`;
const SESSION_ID = 'spike-session';
const FREEZE = 'application code stays untouched while planning';
/** Claude and Codex deny through `permissionDecision`; Cursor uses `permission`. */
const DENIED = /"permission(?:Decision)?"\s*:\s*"deny"/;
const HOSTS = ['claude', 'codex', 'cursor'] as const;

type Host = (typeof HOSTS)[number];

const HOOK_DIRECTORIES: Record<Host, string> = {
  claude: HOOKS,
  codex: nodePath.join(HOOKS, 'codex'),
  cursor: nodePath.join(HOOKS, 'cursor'),
};

const ticket = (phase: string): string =>
  [
    '---',
    `id: ${TICKET_ID}`,
    'type: feature',
    `phase: ${phase}`,
    'status: in_progress',
    '---',
    '',
    '# Ticket',
    '',
  ].join('\n');

describe('planning freeze around a spike', () => {
  let root: string;
  let production: string;
  let spike: string;

  function git(...arguments_: string[]): void {
    const result = spawnSync('git', ['-c', 'commit.gpgsign=false', ...arguments_], {
      cwd: production,
      encoding: 'utf8',
    });
    expect(result.status, result.stderr).toBe(0);
  }

  function startAt(phase: string): void {
    writeFileSync(nodePath.join(production, TICKET_FILE), ticket(phase));
    git('add', '.');
    git('commit', '-m', 'validated state');
    git('worktree', 'add', '-b', 'spike/merge-order', spike);
  }

  /** The session stays launched in the production checkout, as an agent's does. */
  function runEditHook(
    host: Host,
    event: 'PreToolUse' | 'PostToolUse',
    checkout: string,
    file: string,
    content: string,
  ): string {
    const script = event === 'PreToolUse' ? 'pre-tool-quality.ts' : 'post-tool-quality.ts';
    const result = spawnSync('bun', [nodePath.join(HOOK_DIRECTORIES[host], script)], {
      cwd: production,
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: production },
      input: JSON.stringify({
        session_id: SESSION_ID,
        conversation_id: SESSION_ID,
        workspace_roots: [production],
        cwd: checkout,
        hook_event_name: event,
        tool_name: 'Write',
        tool_input: { file_path: nodePath.join(checkout, file), content },
      }),
    });
    expect(result.status, result.stderr).toBe(0);
    return result.stdout;
  }

  /** Reports a ticket edit to the real observer, which ties the ticket to that checkout. */
  function editTicket(host: Host, checkout: string): void {
    const content = `${ticket('plan-implementation')}Edited.\n`;
    writeFileSync(nodePath.join(checkout, TICKET_FILE), content);
    runEditHook(host, 'PostToolUse', checkout, TICKET_FILE, content);
  }

  /** Reports an edit to the draft plan, which sits beside the ticket. */
  function editPlan(host: Host, checkout: string): void {
    const content = '# Draft plan\n';
    writeFileSync(nodePath.join(checkout, PLAN_FILE), content);
    runEditHook(host, 'PostToolUse', checkout, PLAN_FILE, content);
  }

  function editAppCode(host: Host, checkout: string): string {
    return runEditHook(host, 'PreToolUse', checkout, 'src/app.ts', 'export const app = 2;\n');
  }

  beforeEach(() => {
    const prefix = nodePath.join(tmpdir(), 'sw-spike-freeze-');
    root = realpathSync(mkdtempSync(prefix));
    production = nodePath.join(root, 'production');
    spike = nodePath.join(root, 'spike');
    for (const directory of ['src', '.safeword', `.project/tickets/${TICKET_ID}-demo`]) {
      mkdirSync(nodePath.join(production, directory), { recursive: true });
    }
    initGitRepo(production);
    writeFileSync(nodePath.join(production, '.gitignore'), '.project/quality-state*\n');
    writeFileSync(nodePath.join(production, '.safeword/enrolled'), '');
    writeFileSync(nodePath.join(production, '.safeword/config.json'), '{}\n');
    writeFileSync(nodePath.join(production, 'src/app.ts'), 'export const app = 1;\n');
  });

  afterEach(() => {
    removeTemporaryDirectory(root);
  });

  it.each(HOSTS)('lets a spike write experimental code during planning on %s', host => {
    startAt('plan-implementation');
    editTicket(host, production);

    const productionEdit = editAppCode(host, production);
    expect(productionEdit).toContain(FREEZE);
    expect(productionEdit).toMatch(DENIED);

    const spikeEdit = editAppCode(host, spike);
    expect(spikeEdit).not.toContain(FREEZE);
    expect(spikeEdit).not.toMatch(DENIED);
  });

  it.each(
    HOSTS.flatMap(host => [
      { host, file: 'ticket.md', edit: editTicket },
      { host, file: 'impl-plan.md', edit: editPlan },
    ]),
  )('freezes the spike worktree once its $file is edited on $host', ({ host, edit }) => {
    startAt('plan-implementation');
    editTicket(host, production);
    expect(editAppCode(host, spike)).not.toMatch(DENIED);

    edit(host, spike);
    const spikeEdit = editAppCode(host, spike);
    expect(spikeEdit).toContain(FREEZE);
    expect(spikeEdit).toMatch(DENIED);
  });
});
