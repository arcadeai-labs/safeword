/**
 * Frozen Transcript Fixture Test: Stop Hook Format Compatibility & Ticket Context
 *
 * Verifies done-phase artifact gating, missing-transcript resilience, frozen
 * real-envelope fixture integrity, and session-scoped ticket resolution in
 * stop-quality.ts.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTemporaryDirectory, removeTemporaryDirectory, spawnHookScript } from '../helpers';
import {
  createEditTranscript,
  createStopHookTicket,
  runStopHook,
  writeSessionState,
} from '../helpers/stop-hook';

const FIXTURE_PATH = nodePath.join(import.meta.dirname, '../fixtures/stop-hook-transcript.jsonl');
const STOP_QUALITY = nodePath.resolve(
  import.meta.dirname,
  '../../../../.safeword/hooks/stop-quality.ts',
);

function runStopHookDonePhase(directory: string, lastAssistantMessage: string) {
  const transcriptPath = createEditTranscript(directory);
  createStopHookTicket(directory, {
    id: '099',
    slug: 'done-task',
    phase: 'done',
    status: 'in_progress',
  });
  return runStopHook(directory, transcriptPath, undefined, lastAssistantMessage);
}

const state: { projectDirectory: string; previousCli?: string } = { projectDirectory: '' };

beforeEach(() => {
  state.previousCli = process.env.SAFEWORD_CLI;
  process.env.SAFEWORD_CLI = nodePath.resolve(import.meta.dirname, '../../src/cli.ts');
  state.projectDirectory = createTemporaryDirectory();
  mkdirSync(nodePath.join(state.projectDirectory, '.safeword'), { recursive: true });
});

afterEach(() => {
  if (state.previousCli === undefined) delete process.env.SAFEWORD_CLI;
  else process.env.SAFEWORD_CLI = state.previousCli;
  removeTemporaryDirectory(state.projectDirectory);
});

describe('Stop Hook: Done-phase verify.md artifact gate', () => {
  it('hard blocks done-phase without verify.md regardless of transcript content', () => {
    const result = runStopHookDonePhase(
      state.projectDirectory,
      'I updated the configuration file.',
    );
    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout.trim()) as { decision?: string; reason?: string };
    expect(parsed.decision).toBe('block');
    expect(parsed.reason).toMatch(/verify/i);
  });
});

describe('Stop Hook: Done-gate fires without recent edit tools (AP3FGJ)', () => {
  function writeNoEditTranscript(directory: string): string {
    const transcriptLine = JSON.stringify({
      type: 'assistant',
      message: {
        role: 'assistant',
        content: [
          { type: 'tool_use', name: 'Bash', id: 'b1' },
          { type: 'text', text: 'committed and done' },
        ],
      },
    });
    const transcriptPath = nodePath.join(directory, 'transcript.jsonl');
    writeFileSync(transcriptPath, transcriptLine);
    return transcriptPath;
  }

  it('evaluates the done-gate on a no-edit transcript (blocks on missing verify.md)', () => {
    const transcriptPath = writeNoEditTranscript(state.projectDirectory);
    createStopHookTicket(state.projectDirectory, {
      id: '099',
      slug: 'done-task',
      phase: 'done',
      status: 'in_progress',
      type: 'task',
    });

    const result = runStopHook(state.projectDirectory, transcriptPath);

    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout.trim()) as { decision?: string; reason?: string };
    expect(parsed.decision).toBe('block');
    expect(parsed.reason).toMatch(/verify/i);
  });

  it('exits silently on a no-edit transcript at a non-done phase', () => {
    const transcriptPath = writeNoEditTranscript(state.projectDirectory);
    createStopHookTicket(state.projectDirectory, {
      id: '098',
      slug: 'impl-task',
      phase: 'implement',
      status: 'in_progress',
      type: 'task',
    });

    const result = runStopHook(state.projectDirectory, transcriptPath);

    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('');
  });
});

describe('Stop Hook: Frozen Transcript Format Compatibility', () => {
  it('fails open when the host omits the final assistant message', () => {
    const transcriptPath = createEditTranscript(state.projectDirectory);
    const result = spawnHookScript(STOP_QUALITY, state.projectDirectory, {
      transcript_path: transcriptPath,
    });

    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('');
  });

  it('does not demand a rewrite when the transcript is missing', () => {
    const result = runStopHook(
      state.projectDirectory,
      nodePath.join(state.projectDirectory, 'missing.jsonl'),
      undefined,
      'The change is ready.',
    );
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('');
  });

  it('fixture uses real transcript envelope fields (format regression guard)', () => {
    const lines = readFileSync(FIXTURE_PATH, 'utf8').trim().split('\n');
    const hasRealEnvelope = lines.some(line => {
      try {
        return (JSON.parse(line) as Record<string, unknown>).parentUuid !== undefined;
      } catch {
        return false;
      }
    });
    expect(hasRealEnvelope).toBe(true);
  });
});

describe('Stop Hook: Ticket Resolution Context', () => {
  it('shows done-phase hard block when active ticket at done phase', () => {
    createStopHookTicket(state.projectDirectory, {
      id: '099',
      slug: 'test',
      phase: 'done',
      status: 'in_progress',
    });
    const transcriptPath = createEditTranscript(state.projectDirectory);
    const result = runStopHook(state.projectDirectory, transcriptPath);

    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout.trim());
    expect(parsed.decision).toBe('block');
    expect(parsed.reason).toMatch(/evidence|verify/i);
  });

  it('uses session binding when session_id and state file exist (ignores unrelated done ticket)', () => {
    createStopHookTicket(state.projectDirectory, {
      id: '099',
      slug: 'session-ticket',
      phase: 'implement',
      status: 'in_progress',
    });
    createStopHookTicket(state.projectDirectory, {
      id: '100',
      slug: 'other-ticket',
      phase: 'done',
      status: 'in_progress',
    });
    writeSessionState(state.projectDirectory, 'test-session', {
      locSinceCommit: 100,
      lastCommitHash: '',
      activeTicket: '099',
      // eslint-disable-next-line unicorn/no-null -- QualityState interface uses null
      gate: null,
    });

    const transcriptPath = createEditTranscript(state.projectDirectory);
    const result = runStopHook(state.projectDirectory, transcriptPath, 'test-session');

    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('');
  });

  it('skips done-phase hard block when session ticket already has done status', () => {
    createStopHookTicket(state.projectDirectory, {
      id: '099',
      slug: 'done-ticket',
      phase: 'done',
      status: 'done',
    });
    writeSessionState(state.projectDirectory, 'test-session', {
      locSinceCommit: 0,
      lastCommitHash: '',
      activeTicket: '099',
      // eslint-disable-next-line unicorn/no-null -- QualityState interface uses null
      gate: null,
    });

    const transcriptPath = createEditTranscript(state.projectDirectory);
    const result = runStopHook(state.projectDirectory, transcriptPath, 'test-session');

    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('');
  });
});
