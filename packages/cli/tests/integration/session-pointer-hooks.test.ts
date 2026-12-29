/**
 * Session-level hooks follow the session pointer (#5467). The real
 * PostToolUse hook records the enrolled repository B that an edit landed in;
 * each session-level hook then runs from launch checkout A — its host cwd and
 * CLAUDE_PROJECT_DIR — and must act on B. A is deliberately unenrolled, so a
 * hook that resolved from its cwd instead of the pointer would visibly do
 * nothing.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTemporaryDirectory, removeTemporaryDirectory, TIMEOUT_QUICK } from '../helpers';

const HOOKS = nodePath.resolve(import.meta.dirname, '../../templates/hooks');
const DOGFOOD_HOOKS = nodePath.resolve(import.meta.dirname, '../../../../.safeword/hooks');
const DOGFOOD_AUTO_UPGRADE = nodePath.join(DOGFOOD_HOOKS, 'session-auto-upgrade.ts');
/**
 * Every hook file the installed entrypoint loads through relative imports,
 * as paths relative to the hooks directory.
 */
function installedImportClosure(entry: string): string[] {
  const seen = new Set<string>();
  const pending = [entry];
  while (pending.length > 0) {
    const relative = pending.pop() ?? '';
    if (seen.has(relative)) continue;
    seen.add(relative);
    const source = readFileSync(nodePath.join(DOGFOOD_HOOKS, relative), 'utf8');
    for (const [, specifier] of source.matchAll(/from '(\.{1,2}\/[^']+)'/g)) {
      const resolved = nodePath.join(nodePath.dirname(relative), specifier ?? '');
      pending.push(resolved.replace(/\.js$/, '.ts'));
    }
  }
  return [...seen].toSorted((a, b) => a.localeCompare(b));
}

function enrolledRepo(directory: string): string {
  mkdirSync(nodePath.join(directory, '.safeword'), { recursive: true });
  writeFileSync(nodePath.join(directory, '.git'), 'gitdir: elsewhere\n');
  writeFileSync(nodePath.join(directory, '.safeword', 'SAFEWORD.md'), '# enrolled\n');
  mkdirSync(nodePath.join(directory, '.project'), { recursive: true });
  return directory;
}

function runHook(hook: string, launch: string, input: Record<string, unknown>) {
  return spawnSync('bun', [nodePath.join(HOOKS, hook)], {
    input: JSON.stringify(input),
    cwd: launch,
    env: { ...process.env, CLAUDE_PROJECT_DIR: launch },
    encoding: 'utf8',
    timeout: TIMEOUT_QUICK,
  });
}

describe('session-level hooks follow the session pointer (#5467)', () => {
  let root: string;
  let launch: string;
  let repoB: string;
  let sessionId: string;
  let counter = 0;

  beforeEach(() => {
    root = createTemporaryDirectory();
    launch = nodePath.join(root, 'launch');
    mkdirSync(launch);
    writeFileSync(nodePath.join(launch, '.git'), 'gitdir: elsewhere\n');
    repoB = enrolledRepo(nodePath.join(root, 'repo-b'));
    counter += 1;
    sessionId = `pointer-hooks-${process.pid}-${counter}`;

    // The real PostToolUse hook records where this session's edit landed.
    mkdirSync(nodePath.join(repoB, 'src'));
    const edited = nodePath.join(repoB, 'src/a.ts');
    writeFileSync(edited, 'export const a = 1;\n');
    const recorded = runHook('post-tool-quality.ts', launch, {
      session_id: sessionId,
      hook_event_name: 'PostToolUse',
      cwd: launch,
      tool_name: 'Edit',
      tool_input: { file_path: edited, old_string: 'a = 0', new_string: 'a = 1' },
    });
    expect(recorded.status, recorded.stderr).toBe(0);
  });

  afterEach(() => {
    rmSync(nodePath.join(tmpdir(), `safeword-session-project-${sessionId}`), { force: true });
    removeTemporaryDirectory(root);
  });

  it('prompt-questions injects its guidance for the repository the session edited', () => {
    const result = runHook('prompt-questions.ts', launch, {
      session_id: sessionId,
      cwd: launch,
      prompt: 'continue',
    });

    expect(result.status).toBe(0);
    expect(result.stdout.trim()).not.toBe('');
  });

  it('session-compact-context restores the edited repository active ticket context', () => {
    const ticketDirectory = nodePath.join(repoB, '.project/tickets/ABC123-demo');
    mkdirSync(ticketDirectory, { recursive: true });
    writeFileSync(
      nodePath.join(ticketDirectory, 'ticket.md'),
      '---\nid: ABC123\nslug: demo\ntype: task\nphase: implement\nstatus: in_progress\n---\n\n# Demo\n\n**Goal:** Keep pointer active.\n',
    );
    writeFileSync(
      nodePath.join(repoB, `.project/quality-state-${sessionId}.json`),
      JSON.stringify({ activeTicket: 'ABC123' }),
    );

    const result = runHook('session-compact-context.ts', launch, {
      session_id: sessionId,
      cwd: launch,
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Ticket: demo (ABC123)');
  });

  it('session-cleanup-quality cleans the edited repository stale state', () => {
    const stale = nodePath.join(repoB, '.project/quality-state-old-session.json');
    writeFileSync(stale, '{}');
    const eightDaysAgo = (Date.now() - 8 * 24 * 60 * 60 * 1000) / 1000;
    utimesSync(stale, eightDaysAgo, eightDaysAgo);

    const result = runHook('session-cleanup-quality.ts', launch, {
      session_id: sessionId,
      cwd: launch,
    });

    expect(result.status).toBe(0);
    expect(existsSync(stale)).toBe(false);
  });

  it('session-auto-upgrade checks the edited repository for upgrades', () => {
    // A fresh update cache naming a major release makes the hook report it
    // without any network access.
    writeFileSync(nodePath.join(repoB, '.safeword', 'version'), '1.0.0\n');
    const cacheHome = nodePath.join(root, 'cache');
    mkdirSync(nodePath.join(cacheHome, 'safeword'), { recursive: true });
    writeFileSync(
      nodePath.join(cacheHome, 'safeword', 'update.json'),
      JSON.stringify({ latestVersion: '99.0.0', checkedAt: Date.now() }),
    );
    // A real session: not under CI (auto-upgrade stays off in CI), not opted
    // out, and not a native-plugin run.
    const environment: NodeJS.ProcessEnv = {
      ...process.env,
      CLAUDE_PROJECT_DIR: launch,
      XDG_CACHE_HOME: cacheHome,
    };
    delete environment.SAFEWORD_PLUGIN_CLI;
    delete environment.CI;
    delete environment.SAFEWORD_NO_AUTO_UPGRADE;

    // Check the installed hook and all of its relative imports against the templates.
    const closure = installedImportClosure('session-auto-upgrade.ts');
    expect(closure).toContain('lib/project-directory.ts');
    for (const relative of closure) {
      expect(readFileSync(nodePath.join(DOGFOOD_HOOKS, relative), 'utf8'), relative).toBe(
        readFileSync(nodePath.join(HOOKS, relative), 'utf8'),
      );
    }
    const result = spawnSync('bun', [DOGFOOD_AUTO_UPGRADE], {
      input: JSON.stringify({
        session_id: sessionId,
        hook_event_name: 'SessionStart',
        cwd: launch,
      }),
      cwd: launch,
      env: environment,
      encoding: 'utf8',
      timeout: TIMEOUT_QUICK,
    });

    expect(`${result.stdout}${result.stderr}`).toContain('v99.0.0 available');
  });

  it('a SessionStart hook reports the edited repository after the session returns', () => {
    writeFileSync(nodePath.join(repoB, '.safeword', 'version'), '9.9.9-edited\n');

    const result = runHook('session-version.ts', launch, {
      session_id: sessionId,
      hook_event_name: 'SessionStart',
      cwd: launch,
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('v9.9.9-edited');
  });
});
