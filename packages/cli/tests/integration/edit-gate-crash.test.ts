/**
 * An edit gate that cannot finish its check must block the edit, not allow it.
 *
 * Two routes used to end in an allow when a ticket.md exists but cannot be read:
 *  - editing that ticket.md crashed the gate, and the crash backstop exited 0,
 *    which looks the same as a gate that found nothing wrong;
 *  - editing app code while that ticket was bound swallowed the read error, so
 *    the gate carried on as if no ticket applied.
 *
 * The unreadable ticket.md is a directory, not a mode-000 file, so the read also
 * fails when the tests run as root.
 */

import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readRetroRecords } from '../../templates/hooks/lib/self-report.js';
import { createTemporaryDirectory, removeTemporaryDirectory, TIMEOUT_QUICK } from '../helpers';

const HOOKS = nodePath.resolve(import.meta.dirname, '../../templates/hooks');
const TICKET_ID = 'CRSH01';
const SESSION_ID = 'crash-session';

describe('edit gate that cannot finish its check', () => {
  let project: string;
  let ticketPath: string;

  beforeEach(() => {
    project = createTemporaryDirectory();
    const ticketDirectory = nodePath.join(project, '.project', 'tickets', `${TICKET_ID}-crash`);
    ticketPath = nodePath.join(ticketDirectory, 'ticket.md');
    mkdirSync(ticketDirectory, { recursive: true });
    mkdirSync(nodePath.join(project, '.safeword'));
    writeFileSync(nodePath.join(project, '.safeword', 'SAFEWORD.md'), '# Safeword\n');
    writeFileSync(
      ticketPath,
      `---\nid: ${TICKET_ID}\ntype: feature\nphase: intake\nstatus: in_progress\n---\n`,
    );
    const state = JSON.stringify({
      locSinceCommit: 0,
      lastCommitHash: '',
      activeTicket: TICKET_ID,
      recentFailures: [],
      incrementedPatterns: [],
    });
    for (const key of [SESSION_ID, `grok-${SESSION_ID}`, `codex-${SESSION_ID}`]) {
      writeFileSync(nodePath.join(project, '.project', `quality-state-${key}.json`), state);
    }
  });

  afterEach(() => {
    removeTemporaryDirectory(project);
  });

  function breakTicket(): void {
    rmSync(ticketPath);
    mkdirSync(ticketPath);
  }

  function runGate(hook: string, filePath: string) {
    const env: NodeJS.ProcessEnv = { ...process.env, CLAUDE_PROJECT_DIR: project };
    delete env.SAFEWORD_AGENT_RUNTIME;
    return spawnSync('bun', [nodePath.join(HOOKS, hook)], {
      cwd: project,
      input: JSON.stringify({
        session_id: SESSION_ID,
        conversation_id: SESSION_ID,
        hook_event_name: 'PreToolUse',
        cwd: project,
        workspace_roots: [project],
        tool_name: 'Write',
        tool_input: { file_path: filePath, content: 'changed\n' },
      }),
      encoding: 'utf8',
      timeout: TIMEOUT_QUICK,
      env,
    });
  }

  const GATES = ['pre-tool-quality.ts', 'codex/pre-tool-quality.ts', 'grok/pre-tool-quality.ts'];

  it.each(GATES)('%s denies an app edit while the bound ticket is readable', hook => {
    expect(runGate(hook, 'src/app.ts').stdout).toContain(`Feature work is bound to ${TICKET_ID}`);
  });

  it.each(GATES)('%s denies an app edit when the bound ticket cannot be read', hook => {
    breakTicket();

    expect(runGate(hook, 'src/app.ts').stdout).toContain(`could not read ticket ${TICKET_ID}`);
  });

  it('allows an app edit when the bound ticket no longer exists', () => {
    rmSync(nodePath.dirname(ticketPath), { recursive: true });

    const result = runGate('pre-tool-quality.ts', 'src/app.ts');

    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
  });

  it('blocks a crashed check through the Grok Build adapter', () => {
    breakTicket();

    expect(JSON.parse(runGate('grok/pre-tool-quality.ts', ticketPath).stdout)).toMatchObject({
      permission: 'deny',
    });
  });

  it.each(['pre-tool-quality.ts', 'codex/pre-tool-quality.ts'])(
    '%s exits 2 with a reason when it crashes',
    hook => {
      breakTicket();

      const result = runGate(hook, ticketPath);

      expect(result.status).toBe(2);
      expect(result.stdout).toBe('');
      expect(result.stderr).toMatch(/^Safeword .*pre-tool-quality failed: /mu);
    },
  );

  it('still records the crash', () => {
    breakTicket();
    runGate('pre-tool-quality.ts', ticketPath);

    const records = readRetroRecords(project);
    expect(records).toHaveLength(1);
    expect(records[0]?.component).toBe('pre-tool-quality');
  });

  it('blocks a crash when crash capture is turned off', () => {
    breakTicket();
    writeFileSync(
      nodePath.join(project, '.safeword', 'config.json'),
      JSON.stringify({ selfReport: { capture: false } }),
    );

    expect(runGate('pre-tool-quality.ts', ticketPath).status).toBe(2);
    expect(readRetroRecords(project)).toHaveLength(0);
  });
});
