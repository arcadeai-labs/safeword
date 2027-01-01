/**
 * Unit tests for readSessionState — the shared per-session quality-state reader.
 *
 * Read-only hooks (stop-reentry, pre-tool, session-compact, stop-quality readers)
 * rely on this returning the parsed state or `null` (absent / unreadable /
 * unparseable) without throwing.
 */

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  featurePausePath,
  getStateFilePath,
  readSessionState,
  recordFailure,
  updateSessionState,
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

function readStoredState(key: string): { activeTicket?: string } {
  return JSON.parse(readFileSync(stateFile(key), 'utf8'));
}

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

  it('preserves an unscoped Claude binding on its first scoped update', () => {
    const identity = resolveRunIdentity({ session_id: 'old' }, { runtime: 'claude', env: {} });
    writeFileSync(stateFile('old'), JSON.stringify({ activeTicket: 'BOUND' }));
    updateSessionState(context.projectDirectory, identity, state => {
      state.locSinceCommit = 5;
    });
    expect(readStoredState('claude-old')).toMatchObject({
      activeTicket: 'BOUND',
      locSinceCommit: 5,
    });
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

  it('keeps an in-flight Grok binding on raw reads and the first partial update', () => {
    process.env.SAFEWORD_AGENT_RUNTIME = 'grok';
    const legacy = { activeTicket: 'TICKET', locSinceCommit: 75 };
    writeFileSync(stateFile('cursor-conv'), JSON.stringify(legacy));

    expect(readSessionState(context.projectDirectory, 'conv')).toMatchObject(legacy);
    updateSessionState(context.projectDirectory, 'conv', state => {
      state.lastCommitHash = 'abc';
    });
    const identity = resolveRunIdentity({ conversation_id: 'conv' }, { runtime: 'grok' });
    expect(readSessionState(context.projectDirectory, identity)).toMatchObject({
      ...legacy,
      lastCommitHash: 'abc',
    });
    expect(readStoredState('cursor-conv')).toEqual(legacy);
    expect(readStoredState('grok-conv')).toMatchObject(legacy);
  });

  it('records a Grok failure without dropping a historical ticket or modifying Cursor state', () => {
    process.env.SAFEWORD_AGENT_RUNTIME = 'grok';
    const legacy = { activeTicket: 'TICKET' };
    writeFileSync(stateFile('cursor-conv'), JSON.stringify(legacy));
    recordFailure(context.projectDirectory, 'conv', 'loc-exceeded');

    expect(readSessionState(context.projectDirectory, 'conv')).toMatchObject({
      ...legacy,
      recentFailures: [expect.objectContaining({ pattern: 'loc-exceeded' })],
    });
    expect(readStoredState('cursor-conv')).toEqual(legacy);
  });

  it('honors the original pause and resume across the first Grok state write', () => {
    process.env.SAFEWORD_AGENT_RUNTIME = 'grok';
    writeFileSync(stateFile('cursor-conv'), JSON.stringify({ activeTicket: 'PAUSED' }));
    writeFileSync(featurePausePath(stateFile('cursor-conv')), JSON.stringify('PAUSED'));
    expect(readSessionState(context.projectDirectory, 'conv')?.activeTicket).toBeNull();

    updateSessionState(context.projectDirectory, 'conv', state => {
      state.locSinceCommit = 20;
    });
    expect(readSessionState(context.projectDirectory, 'conv')?.activeTicket).toBeNull();
    expect(readStoredState('grok-conv').activeTicket).toBe('PAUSED');

    // The pre-upgrade resume command removes only the original marker.
    const original = featurePausePath(stateFile('cursor-conv'));
    rmSync(original);
    expect(readSessionState(context.projectDirectory, 'conv')?.activeTicket).toBe('PAUSED');

    // A later pause from Cursor does not affect the migrated conversation.
    writeFileSync(original, JSON.stringify('PAUSED'));
    expect(readSessionState(context.projectDirectory, 'conv')?.activeTicket).toBe('PAUSED');
  });

  it('prefers newer Grok state and keeps raw Claude sessions separate', () => {
    writeFileSync(stateFile('cursor-conv'), JSON.stringify({ activeTicket: 'OLD' }));
    expect(readSessionState(context.projectDirectory, 'grok-conv')).toBeNull();
    process.env.SAFEWORD_AGENT_RUNTIME = 'grok';
    writeFileSync(stateFile('grok-conv'), JSON.stringify({ activeTicket: 'NEW' }));
    expect(readSessionState(context.projectDirectory, 'conv')?.activeTicket).toBe('NEW');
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
