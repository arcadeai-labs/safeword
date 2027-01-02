import { existsSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';

import { afterEach, describe, expect, it } from 'vitest';

import {
  cursorConversationStashPath,
  cursorEditedMarkerPath,
  cursorEditedMarkerReadPath,
  cursorProjectStashPath,
  cursorSessionStashReadPaths,
  cursorShellCwdStashPath,
  cursorStateKey,
  cursorTranscriptStashPath,
  readCursorShellCwd,
  recordCursorEdit,
  stashCursorShellCwd,
  stashCursorTranscript,
} from '../../templates/hooks/lib/cursor-state.js';

// Unique per process so a real /tmp round-trip can't collide with a live session or another checkout.
const CONVERSATION_ID = `test-cursor-state-conv-${process.pid}`;
const STASH_PATH = cursorTranscriptStashPath({ conversation_id: CONVERSATION_ID });
const IDENTITY_PATH = cursorConversationStashPath({ conversation_id: CONVERSATION_ID });
const PROJECT_PATH = cursorProjectStashPath({ conversation_id: CONVERSATION_ID });
const SHELL_CWD_PATH = cursorShellCwdStashPath({ conversation_id: CONVERSATION_ID });
const SYMLINK_TARGET = `/tmp/safeword-cursor-state-target-${process.pid}`;

afterEach(() => {
  rmSync(STASH_PATH, { force: true });
  rmSync(IDENTITY_PATH, { force: true });
  rmSync(PROJECT_PATH, { force: true });
  rmSync(SHELL_CWD_PATH, { force: true });
  rmSync(SYMLINK_TARGET, { force: true });
});

describe('cursor /tmp state keying (RTSK9C / #624)', () => {
  it('keys every state file off one shared per-conversation key', () => {
    const input = { conversation_id: CONVERSATION_ID };
    const key = cursorStateKey(input);

    // The edited marker and transcript stash must share the key so a writer and
    // reader of the same file can never drift.
    expect(cursorEditedMarkerPath(input)).toBe(`/tmp/safeword-grok-edited-${key}`);
    expect(cursorTranscriptStashPath(input)).toBe(`/tmp/safeword-grok-transcript-${key}`);
    expect(cursorConversationStashPath(input)).toBe(`/tmp/safeword-grok-conversation-${key}`);
    expect(cursorProjectStashPath(input)).toBe(`/tmp/safeword-grok-project-${key}`);
    expect(key).toBe(`grok-${CONVERSATION_ID}`);
  });

  it('falls back to a stable default key when no conversation id is present', () => {
    expect(cursorStateKey({ transcript_path: '/x.jsonl' })).toBe('grok-default');
  });
});

describe('stashCursorTranscript (RTSK9C / #624)', () => {
  it('round-trips transcript_path so /retro can read it back', () => {
    const transcript = '/home/user/.cursor/transcripts/abc.jsonl';
    stashCursorTranscript(
      { conversation_id: CONVERSATION_ID, transcript_path: transcript },
      '/home/user/project',
    );

    expect(readFileSync(STASH_PATH, 'utf8')).toBe(transcript);
    expect(readFileSync(IDENTITY_PATH, 'utf8')).toBe(CONVERSATION_ID);
    expect(readFileSync(PROJECT_PATH, 'utf8')).toBe('/home/user/project');
  });

  it('is a no-op when the payload carries no transcript_path', () => {
    stashCursorTranscript({ conversation_id: CONVERSATION_ID });

    expect(existsSync(STASH_PATH)).toBe(false);
  });

  it('ignores a blank transcript_path', () => {
    stashCursorTranscript({ conversation_id: CONVERSATION_ID, transcript_path: ' '.repeat(3) });

    expect(existsSync(STASH_PATH)).toBe(false);
  });

  it('does not follow a pre-created state symlink', () => {
    writeFileSync(SYMLINK_TARGET, 'do-not-overwrite');
    symlinkSync(SYMLINK_TARGET, STASH_PATH);

    stashCursorTranscript({
      conversation_id: CONVERSATION_ID,
      transcript_path: '/private/transcript.jsonl',
    });

    expect(readFileSync(SYMLINK_TARGET, 'utf8')).toBe('do-not-overwrite');
    expect(existsSync(IDENTITY_PATH)).toBe(false);
  });
});

describe('stashCursorShellCwd (#5392)', () => {
  const input = { conversation_id: CONVERSATION_ID };

  it('hands the shell cwd from beforeShellExecution to postToolUse', () => {
    stashCursorShellCwd({ ...input, cwd: '/repo/.claude/worktrees/a' });

    expect(readCursorShellCwd(input)).toBe('/repo/.claude/worktrees/a');
  });

  it('keeps a worktree path byte-for-byte, including surrounding spaces', () => {
    stashCursorShellCwd({ ...input, cwd: ' /repo/.claude/worktrees/a ' });

    expect(readCursorShellCwd(input)).toBe(' /repo/.claude/worktrees/a ');
  });

  it.each([
    ['no cwd', {}],
    ['a blank cwd', { cwd: '  ' }],
  ])('forgets an earlier worktree when the next command carries %s', (_label, next) => {
    stashCursorShellCwd({ ...input, cwd: '/repo/.claude/worktrees/a' });

    stashCursorShellCwd({ ...input, ...next });

    expect(readCursorShellCwd(input)).toBeUndefined();
  });
});

describe('state written before the Grok rename', () => {
  const input = { conversation_id: CONVERSATION_ID };
  const legacy = (kind: string) => `/tmp/safeword-cursor-${kind}-cursor-${CONVERSATION_ID}`;
  const kinds = ['edited', 'shell-cwd', 'transcript', 'conversation', 'project'];

  afterEach(() => {
    for (const kind of kinds) rmSync(legacy(kind), { force: true });
    rmSync(cursorEditedMarkerPath(input), { force: true });
  });

  it('reads an in-flight edit marker and shell cwd', () => {
    writeFileSync(legacy('edited'), '{}');
    writeFileSync(legacy('shell-cwd'), '/repo/worktree');

    expect(cursorEditedMarkerReadPath(input)).toBe(legacy('edited'));
    expect(readCursorShellCwd(input)).toBe('/repo/worktree');
  });

  it('retires in-flight state once a current hook writes', () => {
    writeFileSync(legacy('edited'), '{}');
    writeFileSync(legacy('shell-cwd'), '/repo/worktree');

    recordCursorEdit(input);
    stashCursorShellCwd(input);

    expect(cursorEditedMarkerReadPath(input)).toBe(cursorEditedMarkerPath(input));
    expect(existsSync(legacy('edited'))).toBe(false);
    expect(readCursorShellCwd(input)).toBeUndefined();
  });

  it('reads the session stashes from one generation', () => {
    writeFileSync(legacy('transcript'), '/old.jsonl');
    expect(cursorSessionStashReadPaths(input)).toEqual({
      transcript: legacy('transcript'),
      conversation: legacy('conversation'),
      project: legacy('project'),
    });

    stashCursorTranscript({ ...input, transcript_path: '/new.jsonl' }, '/repo');
    expect(cursorSessionStashReadPaths(input)).toEqual({
      transcript: STASH_PATH,
      conversation: IDENTITY_PATH,
      project: PROJECT_PATH,
    });
  });
});
