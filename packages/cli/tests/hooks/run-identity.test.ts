import { describe, expect, it } from 'vitest';

import {
  confirmedAgent,
  cursorPluginRuntime,
  getRunStorageKey,
  resolveRunIdentity,
} from '../../templates/hooks/lib/run-identity.js';

describe('confirmed agent', () => {
  it.each([
    ['its own launcher', { SAFEWORD_AGENT_RUNTIME: 'codex' }, 'codex'],
    ['Claude Code', { CLAUDECODE: '1' }, 'claude'],
    ['a launcher inside Claude Code', { CLAUDECODE: '1', SAFEWORD_AGENT_RUNTIME: 'grok' }, 'grok'],
  ])('names the agent from %s', (_source, env, agent) => {
    expect(confirmedAgent(env)).toBe(agent);
  });

  // Codex sets CLAUDE_PLUGIN_ROOT, and Grok runs Claude's hooks, so neither proves Claude.
  it.each([
    ['nothing', {}],
    ['a shared plugin variable', { CLAUDE_PLUGIN_ROOT: '/plugin', CLAUDE_PROJECT_DIR: '/project' }],
    ['an unknown launcher', { SAFEWORD_AGENT_RUNTIME: 'unknown' }],
    ['Claude hooks run by Grok', { CLAUDECODE: '1', GROK_HOOK_EVENT: 'PreToolUse' }],
    ['Claude hooks run by Cursor', { CLAUDECODE: '1', CURSOR_VERSION: '3.1.0' }],
  ])('leaves the agent unconfirmed given %s', (_source, env) => {
    expect(confirmedAgent(env)).toBeUndefined();
  });
});

describe('run identity normalization (WHFTDK)', () => {
  it('normalizes Claude session_id into the shared identity contract', () => {
    const identity = resolveRunIdentity(
      { session_id: 'claude-session' },
      { runtime: 'claude', env: {} },
    );

    expect(identity.runtime).toBe('claude');
    expect(identity.sessionKey).toBe('claude-session');
    expect(identity.turnKey).toBeNull();
    expect(identity.source).toBe('input.session_id');
    expect(getRunStorageKey(identity)).toBe('claude-claude-session');
  });

  it('normalizes Codex session_id and turn_id into durable and turn keys', () => {
    const identity = resolveRunIdentity(
      { session_id: 'codex-session', turn_id: 'turn-42' },
      { runtime: 'codex', env: {} },
    );

    expect(identity).toEqual({
      runtime: 'codex',
      sessionKey: 'codex-session',
      turnKey: 'turn-42',
      source: 'input.session_id',
    });
    expect(getRunStorageKey(identity)).toBe('codex-codex-session');
  });

  it('normalizes OpenCode session_id and turn_id without colliding with other runtimes', () => {
    const identity = resolveRunIdentity(
      { session_id: 'shared-session', turn_id: 'turn-9' },
      { runtime: 'opencode', env: {} },
    );

    expect(identity).toEqual({
      runtime: 'opencode',
      sessionKey: 'shared-session',
      turnKey: 'turn-9',
      source: 'input.session_id',
    });
    expect(getRunStorageKey(identity)).toBe('opencode-shared-session');
  });

  it('falls back to CODEX_THREAD_ID as a Codex session when the payload omits session_id', () => {
    const identity = resolveRunIdentity(
      { turn_id: 'per-turn-id' },
      { runtime: 'codex', env: { CODEX_THREAD_ID: 'desktop-thread' } },
    );

    expect(identity).toEqual({
      runtime: 'codex',
      sessionKey: 'desktop-thread',
      turnKey: 'per-turn-id',
      source: 'CODEX_THREAD_ID',
    });
    expect(getRunStorageKey(identity)).toBe('codex-desktop-thread');
  });

  it('keeps a Codex payload session_id ahead of CODEX_THREAD_ID', () => {
    const identity = resolveRunIdentity(
      { session_id: 'hook-session' },
      { runtime: 'codex', env: { CODEX_THREAD_ID: 'desktop-thread' } },
    );

    expect(identity.sessionKey).toBe('hook-session');
    expect(identity.source).toBe('input.session_id');
  });

  it('does not treat a Codex turn id as a session when no durable identity is available', () => {
    const identity = resolveRunIdentity({ turn_id: 'per-turn-id' }, { runtime: 'codex', env: {} });

    expect(identity.sessionKey).toBeNull();
    expect(identity.turnKey).toBe('per-turn-id');
    expect(identity.source).toBe('missing');
  });

  it('does not let CODEX_THREAD_ID override an explicitly selected non-Codex runtime', () => {
    const identity = resolveRunIdentity(
      {},
      { runtime: 'claude', env: { CODEX_THREAD_ID: 'desktop-thread' } },
    );

    expect(identity.runtime).toBe('claude');
    expect(identity.sessionKey).toBeNull();
    expect(identity.turnKey).toBeNull();
    expect(identity.source).toBe('missing');
  });

  it('keeps a detected Claude environment ahead of CODEX_THREAD_ID', () => {
    const identity = resolveRunIdentity(
      {},
      {
        env: { CLAUDE_SESSION_ID: 'claude-session', CODEX_THREAD_ID: 'desktop-thread' },
      },
    );

    expect(identity.runtime).toBe('claude');
    expect(identity.sessionKey).toBe('claude-session');
  });

  it('selects Grok for Cursor-plugin hooks when the runtime env is grok', () => {
    expect(cursorPluginRuntime({ SAFEWORD_AGENT_RUNTIME: 'grok' })).toBe('grok');
  });

  it('selects Grok for Cursor-plugin hooks when the runtime env is unset', () => {
    expect(cursorPluginRuntime({})).toBe('grok');
  });

  it('keeps an explicit historical cursor runtime on Cursor-plugin hooks', () => {
    expect(cursorPluginRuntime({ SAFEWORD_AGENT_RUNTIME: 'cursor' })).toBe('cursor');
  });

  it('detects a Grok session from SAFEWORD_AGENT_RUNTIME when the payload looks like Cursor', () => {
    const identity = resolveRunIdentity(
      {
        conversation_id: 'grok-conversation',
        generation_id: 'generation-3',
      },
      { env: { SAFEWORD_AGENT_RUNTIME: 'grok' } },
    );

    expect(identity).toEqual({
      runtime: 'grok',
      sessionKey: 'grok-conversation',
      turnKey: 'generation-3',
      source: 'input.conversation_id',
    });
    expect(getRunStorageKey(identity)).toBe('grok-grok-conversation');
  });

  it('normalizes Grok conversation_id and generation_id into durable and turn keys', () => {
    const identity = resolveRunIdentity(
      {
        conversation_id: 'grok-conversation',
        generation_id: 'generation-3',
      },
      { runtime: 'grok', env: {} },
    );

    expect(identity).toEqual({
      runtime: 'grok',
      sessionKey: 'grok-conversation',
      turnKey: 'generation-3',
      source: 'input.conversation_id',
    });
    expect(getRunStorageKey(identity)).toBe('grok-grok-conversation');
  });

  it('treats a conversation_id payload as Grok when no runtime is declared', () => {
    const identity = resolveRunIdentity({
      conversation_id: 'grok-conversation',
      generation_id: 'generation-7',
    });

    expect(identity).toEqual({
      runtime: 'grok',
      sessionKey: 'grok-conversation',
      turnKey: 'generation-7',
      source: 'input.conversation_id',
    });
    expect(getRunStorageKey(identity)).toBe('grok-grok-conversation');
  });

  it('normalizes an explicit historical Cursor conversation_id into durable and turn keys', () => {
    const identity = resolveRunIdentity(
      {
        conversation_id: 'cursor-conversation',
        generation_id: 'generation-7',
      },
      { runtime: 'cursor', env: {} },
    );

    expect(identity).toEqual({
      runtime: 'cursor',
      sessionKey: 'cursor-conversation',
      turnKey: 'generation-7',
      source: 'input.conversation_id',
    });
    expect(getRunStorageKey(identity)).toBe('cursor-cursor-conversation');
  });

  it('falls back to ANTIGRAVITY_CONVERSATION_ID as an Antigravity session when the payload omits session_id', () => {
    const identity = resolveRunIdentity(
      { turn_id: 'step-12' },
      { runtime: 'antigravity', env: { ANTIGRAVITY_CONVERSATION_ID: 'agy-conv-1' } },
    );

    expect(identity).toEqual({
      runtime: 'antigravity',
      sessionKey: 'agy-conv-1',
      turnKey: 'step-12',
      source: 'ANTIGRAVITY_CONVERSATION_ID',
    });
    expect(getRunStorageKey(identity)).toBe('antigravity-agy-conv-1');
  });

  it('detects Antigravity from ANTIGRAVITY_CONVERSATION_ID while keeping explicit non-Antigravity runtimes isolated', () => {
    const detected = resolveRunIdentity({}, { env: { ANTIGRAVITY_CONVERSATION_ID: 'agy-conv-2' } });
    expect(detected.runtime).toBe('antigravity');
    expect(detected.sessionKey).toBe('agy-conv-2');
    expect(detected.turnKey).toBeNull();
    expect(detected.source).toBe('ANTIGRAVITY_CONVERSATION_ID');

    const isolated = resolveRunIdentity(
      {},
      { runtime: 'claude', env: { ANTIGRAVITY_CONVERSATION_ID: 'agy-conv-2' } },
    );
    expect(isolated.runtime).toBe('claude');
    expect(isolated.sessionKey).toBeNull();
  });

  it('keeps identical raw ids distinct by runtime when computing storage keys', () => {
    const rawId = 'same-id';
    const keys = [
      getRunStorageKey(resolveRunIdentity({ session_id: rawId }, { runtime: 'claude', env: {} })),
      getRunStorageKey(resolveRunIdentity({ session_id: rawId }, { runtime: 'codex', env: {} })),
      getRunStorageKey(resolveRunIdentity({ session_id: rawId }, { runtime: 'opencode', env: {} })),
      getRunStorageKey(
        resolveRunIdentity({ session_id: rawId }, { runtime: 'antigravity', env: {} }),
      ),
      getRunStorageKey(
        resolveRunIdentity({ conversation_id: rawId }, { runtime: 'cursor', env: {} }),
      ),
      getRunStorageKey(
        resolveRunIdentity({ conversation_id: rawId }, { runtime: 'grok', env: {} }),
      ),
    ];

    expect(new Set(keys).size).toBe(6);
    expect(keys).toEqual([
      'claude-same-id',
      'codex-same-id',
      'opencode-same-id',
      'antigravity-same-id',
      'cursor-same-id',
      'grok-same-id',
    ]);
  });

  it('reports unknown when no durable runtime identity is available', () => {
    const identity = resolveRunIdentity({}, { env: {} });

    expect(identity.runtime).toBe('unknown');
    expect(identity.sessionKey).toBeNull();
    expect(identity.turnKey).toBeNull();
    expect(identity.source).toBe('missing');
    expect(getRunStorageKey(identity)).toBeNull();
  });
});
