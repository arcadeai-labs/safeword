/**
 * Unit tests for readSessionState — the shared per-session quality-state reader.
 *
 * Read-only hooks (stop-reentry, pre-tool, session-compact, stop-quality readers)
 * rely on this returning the parsed state or `null` (absent / unreadable /
 * unparseable) without throwing.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  featurePausePath,
  getStateFilePath,
  readSessionState,
  recordFailure,
  updateSessionState,
  writeQualityState,
} from '../../templates/hooks/lib/quality-state.js';
import { resolveRunIdentity } from '../../templates/hooks/lib/run-identity.js';
import { createTemporaryDirectory, removeTemporaryDirectory } from '../helpers.js';

const context = { projectDirectory: '' };
const originalRuntime = process.env.SAFEWORD_AGENT_RUNTIME;

beforeEach(() => {
  delete process.env.SAFEWORD_AGENT_RUNTIME;
  context.projectDirectory = createTemporaryDirectory();
  // resolveNamespaceRoot defaults to .project/ when neither namespace dir exists.
  mkdirSync(nodePath.join(context.projectDirectory, '.project'), { recursive: true });
});

afterEach(() => {
  removeTemporaryDirectory(context.projectDirectory);
  if (originalRuntime === undefined) {
    delete process.env.SAFEWORD_AGENT_RUNTIME;
  } else {
    process.env.SAFEWORD_AGENT_RUNTIME = originalRuntime;
  }
});

const stateFile = (sessionId: string): string =>
  nodePath.join(context.projectDirectory, '.project', `quality-state-${sessionId}.json`);

describe('readSessionState', () => {
  it('returns the parsed state when the per-session file exists', () => {
    writeFileSync(stateFile('s1'), JSON.stringify({ activeTicket: 'ABC123' }));

    const state = readSessionState(context.projectDirectory, 's1');

    expect(state?.activeTicket).toBe('ABC123');
  });

  it('returns null when no per-session state file exists', () => {
    expect(readSessionState(context.projectDirectory, 'missing')).toBeNull();
  });

  it('returns null (no throw) when the state file is malformed JSON', () => {
    writeFileSync(stateFile('s2'), '{ not valid json');

    expect(() => readSessionState(context.projectDirectory, 's2')).not.toThrow();
    expect(readSessionState(context.projectDirectory, 's2')).toBeNull();
  });

  it('records Codex state in a runtime-scoped file without overwriting legacy Claude state', () => {
    const baseState = {
      locSinceCommit: 0,
      lastCommitHash: '',
      recentFailures: [],
      incrementedPatterns: [],
    };
    const legacyClaudePath = stateFile('same-session');
    writeFileSync(
      legacyClaudePath,
      JSON.stringify({ ...baseState, activeTicket: 'CLAUDE-TICKET' }),
    );

    const codexIdentity = resolveRunIdentity(
      { session_id: 'same-session', turn_id: 'turn-1' },
      { runtime: 'codex', env: {} },
    );
    const codexPath = getStateFilePath(context.projectDirectory, codexIdentity);
    writeFileSync(codexPath, JSON.stringify(baseState));

    recordFailure(context.projectDirectory, codexIdentity, 'loc-exceeded');

    expect(codexPath).toContain('quality-state-codex-same-session.json');
    expect(JSON.parse(readFileSync(legacyClaudePath, 'utf8')).activeTicket).toBe('CLAUDE-TICKET');
    expect(JSON.parse(readFileSync(codexPath, 'utf8')).recentFailures).toEqual([
      expect.objectContaining({ pattern: 'loc-exceeded' }),
    ]);
  });

  it('maps raw Grok conversation ids to the Grok-scoped state file', () => {
    process.env.SAFEWORD_AGENT_RUNTIME = 'grok';
    writeFileSync(stateFile('grok-conversation'), JSON.stringify({ activeTicket: 'RAW' }));
    writeFileSync(stateFile('grok-grok-conversation'), JSON.stringify({ activeTicket: 'GROK' }));

    const state = readSessionState(context.projectDirectory, 'grok-conversation');

    expect(state?.activeTicket).toBe('GROK');
  });

  it('reads a historical Cursor-scoped state file for a current Grok session', () => {
    const grokIdentity = resolveRunIdentity(
      { conversation_id: 'same-session' },
      { runtime: 'grok', env: {} },
    );
    writeFileSync(
      stateFile('cursor-same-session'),
      JSON.stringify({ activeTicket: 'HISTORICAL-GROK' }),
    );

    const state = readSessionState(context.projectDirectory, grokIdentity);

    expect(state?.activeTicket).toBe('HISTORICAL-GROK');
  });

  it('keeps a paused historical Cursor session paused after Grok state is written', () => {
    const grokIdentity = resolveRunIdentity(
      { conversation_id: 'same-session' },
      { runtime: 'grok', env: {} },
    );
    writeFileSync(
      stateFile('cursor-same-session'),
      JSON.stringify({ activeTicket: 'PAUSED-GROK' }),
    );
    writeFileSync(
      nodePath.join(
        context.projectDirectory,
        '.project',
        'quality-state.pause-cursor-same-session.json',
      ),
      JSON.stringify('PAUSED-GROK'),
    );
    writeFileSync(
      getStateFilePath(context.projectDirectory, grokIdentity),
      JSON.stringify({ activeTicket: 'PAUSED-GROK' }),
    );

    const state = readSessionState(context.projectDirectory, grokIdentity);

    expect(state?.activeTicket).toBeNull();
  });

  it('reads a historical Cursor-scoped state file for a raw Grok conversation id', () => {
    process.env.SAFEWORD_AGENT_RUNTIME = 'grok';
    writeFileSync(
      stateFile('cursor-same-session'),
      JSON.stringify({ activeTicket: 'HISTORICAL-RAW-GROK' }),
    );

    const state = readSessionState(context.projectDirectory, 'same-session');

    expect(state?.activeTicket).toBe('HISTORICAL-RAW-GROK');
  });

  it('finds historical Cursor state for an id that needs sanitizing', () => {
    process.env.SAFEWORD_AGENT_RUNTIME = 'grok';
    const conversation = { conversation_id: 'conv:1' };
    const [cursor, grok] = (['cursor', 'grok'] as const).map(runtime =>
      resolveRunIdentity(conversation, { runtime, env: {} }),
    );
    writeFileSync(
      getStateFilePath(context.projectDirectory, cursor),
      JSON.stringify({ activeTicket: 'HISTORICAL' }),
    );

    for (const session of [grok, 'conv:1']) {
      expect(readSessionState(context.projectDirectory, session)?.activeTicket).toBe('HISTORICAL');
    }
  });

  it('keeps a feature paused under its Cursor key after the state moves to the Grok key', () => {
    const grokIdentity = resolveRunIdentity(
      { conversation_id: 'upgraded' },
      { runtime: 'grok', env: {} },
    );
    const historical = stateFile('cursor-upgraded');
    writeFileSync(historical, JSON.stringify({ activeTicket: 'FTR123' }));
    writeFileSync(featurePausePath(historical), JSON.stringify('FTR123'));

    updateSessionState(context.projectDirectory, grokIdentity, () => {});
    const paused = readSessionState(context.projectDirectory, grokIdentity);
    expect(paused?.activeTicket).toBeNull();

    writeQualityState(context.projectDirectory, grokIdentity, paused ?? {});
    const stored = readFileSync(stateFile('grok-upgraded'), 'utf8');
    expect(JSON.parse(stored)).toMatchObject({ activeTicket: 'FTR123' });
  });

  it('maps raw Cursor conversation ids to the Cursor-scoped state file', () => {
    process.env.SAFEWORD_AGENT_RUNTIME = 'cursor';
    writeFileSync(stateFile('cursor-conversation'), JSON.stringify({ activeTicket: 'RAW' }));
    writeFileSync(
      stateFile('cursor-cursor-conversation'),
      JSON.stringify({ activeTicket: 'CURSOR' }),
    );

    const state = readSessionState(context.projectDirectory, 'cursor-conversation');

    expect(state?.activeTicket).toBe('CURSOR');
  });
});
