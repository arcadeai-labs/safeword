/**
 * Integration test for the implement-phase-stop typecheck gate wired across
 * Claude/Antigravity (stop-quality.ts), Codex (codex/stop.ts), and Grok Build
 * (grok/stop.ts) (ticket SW1SE5, Rules 2-4 + Stop parity).
 */

import { execSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cursorEditedMarkerPath } from '../../templates/hooks/lib/cursor-state.js';
import {
  createTemporaryDirectory,
  initGitRepo,
  removeTemporaryDirectory,
  writeTestFile,
} from '../helpers';

const SAFEWORD_ROOT = nodePath.resolve(import.meta.dirname, '../../../..');
const STOP_QUALITY = nodePath.join(SAFEWORD_ROOT, '.safeword/hooks/stop-quality.ts');
const CODEX_STOP = nodePath.resolve(import.meta.dirname, '../../templates/hooks/codex/stop.ts');
const GROK_STOP = nodePath.join(SAFEWORD_ROOT, 'packages/cli/templates/hooks/grok/stop.ts');
const ADVICE_MARKER = 'TypeScript errors reported by the configs covering your changes';
// Grok's edit marker lives directly in /tmp, which every checkout shares, so keep the name per process.
const SESSION_ID = `test-session-${process.pid}`;

interface HookRun {
  status: number | null;
  stdout: string;
}

/** A TS project: git baseline (clean) + an uncommitted type error, ticket at `phase`. */
function buildProject(
  phase: string,
  state: Record<string, unknown> = {},
  status = 'in_progress',
): string {
  const cwd = createTemporaryDirectory();
  initGitRepo(cwd);

  const cliTsc = nodePath.resolve(import.meta.dirname, '../../node_modules/.bin/tsc');
  mkdirSync(nodePath.join(cwd, 'node_modules/.bin'), { recursive: true });
  symlinkSync(realpathSync(cliTsc), nodePath.join(cwd, 'node_modules/.bin/tsc'));

  writeTestFile(
    cwd,
    'tsconfig.json',
    JSON.stringify({ compilerOptions: { strict: true, noEmit: true, skipLibCheck: true } }),
  );
  writeTestFile(cwd, '.gitignore', 'node_modules\n*.tsbuildinfo\nquality-state-*.json\n');
  writeTestFile(cwd, '.safeword/.gitkeep', '');
  writeTestFile(cwd, 'src/app.ts', 'export const ok: string = "ok";\n');
  writeTestFile(
    cwd,
    '.project/tickets/099-test/ticket.md',
    ['---', 'id: 099', `status: ${status}`, 'type: task', `phase: ${phase}`, '---'].join('\n'),
  );
  writeTestFile(
    cwd,
    `.project/quality-state-${SESSION_ID}.json`,
    JSON.stringify({ activeTicket: '099', locSinceCommit: 0, editedSinceLastStop: true, ...state }),
  );
  writeTestFile(
    cwd,
    `.project/quality-state-codex-${SESSION_ID}.json`,
    JSON.stringify({ activeTicket: '099', locSinceCommit: 0, editedSinceLastStop: true, ...state }),
  );
  writeTestFile(
    cwd,
    `.project/quality-state-grok-${SESSION_ID}.json`,
    JSON.stringify({ activeTicket: '099', locSinceCommit: 0, ...state }),
  );

  execSync('git add . && git commit -qm base', { cwd, stdio: 'pipe' });

  // Introduce an uncommitted type error in the tracked file.
  writeTestFile(cwd, 'src/app.ts', 'export const ok: string = 1;\n');
  return cwd;
}

function runStop(cwd: string, stopHookActive = false): HookRun {
  const result = spawnSync('bun', [STOP_QUALITY], {
    input: JSON.stringify({
      session_id: SESSION_ID,
      last_assistant_message: 'Made changes.',
      stop_hook_active: stopHookActive,
    }),
    cwd,
    env: { ...process.env, CLAUDE_PROJECT_DIR: cwd },
    encoding: 'utf8',
    timeout: 60_000,
  });
  return { status: result.status, stdout: result.stdout ?? '' };
}

describe('implement-stop typecheck gate across Stop-capable hosts (SW1SE5 Rules 2-4)', () => {
  let cwd = '';
  let cursorMarker = '';
  afterEach(() => {
    if (cursorMarker) rmSync(cursorMarker, { force: true });
    vi.unstubAllEnvs();
    if (cwd) removeTemporaryDirectory(cwd);
    cwd = '';
  });
  beforeEach(() => {
    cwd = '';
  });

  it('surfaces the tsc error as a soft block at an implement-phase stop (Rules 2 + 3)', () => {
    cwd = buildProject('implement');

    const run = runStop(cwd);

    expect(run.status).toBe(0);
    const parsed = JSON.parse(run.stdout) as { decision?: string; reason?: string };
    expect(parsed.decision).toBe('block');
    expect(parsed.reason).toContain(ADVICE_MARKER);
    expect(parsed.reason).toMatch(/error TS/);
    expect(parsed.reason).toMatch(/app\.ts/);
  });

  it.each([
    ['Claude', STOP_QUALITY, ''],
    ['Codex', CODEX_STOP, 'codex-'],
    ['Grok', GROK_STOP, 'grok-'],
  ])('%s repeats advice only for a changed failing project in this session', (_, hook, prefix) => {
    cwd = buildProject('implement');
    const turn = (session = SESSION_ID) => {
      if (hook === GROK_STOP) {
        vi.stubEnv('SAFEWORD_AGENT_RUNTIME', 'grok');
        cursorMarker = cursorEditedMarkerPath({ conversation_id: session });
        writeFileSync(cursorMarker, '');
      }
      const file = nodePath.join(cwd, '.project', `quality-state-${prefix}${session}.json`);
      const state = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
      writeFileSync(file, JSON.stringify({ ...state, editedSinceLastStop: true }));
      const result = spawnSync('bun', [hook], {
        cwd,
        input: JSON.stringify(
          hook === GROK_STOP
            ? {
                conversation_id: session,
                workspace_roots: [cwd],
                status: 'completed',
                loop_count: 0,
              }
            : { session_id: session, cwd, stop_hook_active: false },
        ),
        env: { ...process.env, CLAUDE_PROJECT_DIR: cwd },
        encoding: 'utf8',
        timeout: 60_000,
      });
      expect(result.status, result.stderr).toBe(0);
      return result.stdout;
    };
    writeTestFile(
      cwd,
      'tsconfig.json',
      '{"compilerOptions":{"strict":true,"skipLibCheck":true},"include":["src"]}',
    );
    writeTestFile(cwd, 'other/tsconfig.json', '{"compilerOptions":{"skipLibCheck":true}}');
    writeTestFile(cwd, 'other/api.ts', 'export const nameOf = (): string | null => null;');
    writeTestFile(cwd, 'other/caller.ts', 'import {nameOf} from "./api"; nameOf().length;');
    expect(turn()).toContain('app.ts');
    expect(turn()).not.toContain(ADVICE_MARKER);
    expect(turn(`other-${SESSION_ID}`)).toContain('app.ts');

    writeTestFile(
      cwd,
      'other/tsconfig.json',
      '{"compilerOptions":{"strict":true,"skipLibCheck":true}}',
    );
    const newFailure = turn();
    expect(newFailure).toContain('caller.ts');
    expect(newFailure).not.toContain('app.ts');
    // Same diagnostic in an untouched caller, but a different implementation.
    writeTestFile(cwd, 'other/api.ts', 'export const nameOf = (): string | null => "Ada";');
    expect(turn()).toContain('caller.ts');
    writeTestFile(cwd, 'other/caller.ts', 'import {nameOf} from "./api"; nameOf()?.length;');
    expect(turn()).not.toContain(ADVICE_MARKER);
    writeTestFile(cwd, 'other/caller.ts', 'import {nameOf} from "./api"; nameOf().length;');
    expect(turn()).toContain('caller.ts');
  });

  it('consumes editedSinceLastStop so a subsequent non-edit stop stays silent', () => {
    cwd = buildProject('implement');

    const first = runStop(cwd);
    const second = runStop(cwd);

    expect(first.stdout).toContain(ADVICE_MARKER);
    expect(second.status).toBe(0);
    expect(second.stdout.trim()).toBe('');
  });

  it('allows the stop on the next cycle (stop_hook_active) — advisory, not a wall (Rule 3)', () => {
    cwd = buildProject('implement');

    const second = runStop(cwd, true);

    expect(second.status).toBe(0);
    expect(second.stdout.trim()).toBe('');
  });

  it('does not fire the typecheck-advice path at the done phase (Rule 4)', () => {
    cwd = buildProject('done');

    const run = runStop(cwd);

    expect(run.stdout).not.toContain(ADVICE_MARKER);
  });

  it('surfaces implement-phase typecheck advice on Codex Stop and clears editedSinceLastStop', () => {
    cwd = buildProject('implement');

    const first = spawnSync('bun', [CODEX_STOP], {
      input: JSON.stringify({ session_id: SESSION_ID, cwd }),
      cwd,
      env: { ...process.env, CLAUDE_PROJECT_DIR: cwd },
      encoding: 'utf8',
      timeout: 60_000,
    });
    const second = spawnSync('bun', [CODEX_STOP], {
      input: JSON.stringify({ session_id: SESSION_ID, cwd }),
      cwd,
      env: { ...process.env, CLAUDE_PROJECT_DIR: cwd },
      encoding: 'utf8',
      timeout: 60_000,
    });

    expect(first.status).toBe(0);
    const parsed = JSON.parse(first.stdout) as { decision?: string; reason?: string };
    expect(parsed.decision).toBe('block');
    expect(parsed.reason).toContain(ADVICE_MARKER);
    expect(parsed.reason).toMatch(/error TS/);
    expect(JSON.parse(second.stdout)).toEqual({});
  });

  it('retains the edit when missing feature evidence preempts typecheck', () => {
    cwd = buildProject('implement');
    writeTestFile(
      cwd,
      '.project/tickets/099-test/ticket.md',
      ['---', 'id: 099', 'status: in_progress', 'type: feature', 'phase: implement', '---'].join(
        '\n',
      ),
    );
    expect(runStop(cwd).stdout).toContain('requires test-definitions.md');
    const state = readFileSync(
      nodePath.join(cwd, `.project/quality-state-${SESSION_ID}.json`),
      'utf8',
    );
    expect(JSON.parse(state).editedSinceLastStop).toBe(true);
  });

  it.each([
    [0, 'implement'],
    [1, 'implement'],
    [0, 'unbound'],
    [0, 'done'],
  ] as const)(
    'checks typecheck advice for a marked edit on Grok Stop loop %i (%s)',
    (loopCount, phase) => {
      cwd = buildProject(
        phase === 'unbound' ? 'implement' : phase,
        {},
        phase === 'done' ? 'done' : 'in_progress',
      );
      if (phase === 'unbound')
        rmSync(nodePath.join(cwd, `.project/quality-state-grok-${SESSION_ID}.json`));
      vi.stubEnv('SAFEWORD_AGENT_RUNTIME', 'grok');
      cursorMarker = cursorEditedMarkerPath({ conversation_id: SESSION_ID });
      writeFileSync(cursorMarker, '');

      const first = spawnSync('bun', [GROK_STOP], {
        input: JSON.stringify({
          workspace_roots: [cwd],
          conversation_id: SESSION_ID,
          status: 'completed',
          loop_count: loopCount,
        }),
        cwd,
        encoding: 'utf8',
        timeout: 60_000,
      });

      expect(existsSync(cursorMarker)).toBe(false);
      expect(first.status).toBe(0);
      const parsed = JSON.parse(first.stdout) as { followup_message?: string };
      if (phase === 'done') {
        expect(parsed.followup_message ?? '').not.toContain(ADVICE_MARKER);
        return;
      }
      expect(parsed.followup_message).toContain(ADVICE_MARKER);
      expect(parsed.followup_message).toMatch(/error TS/);
    },
  );
});
