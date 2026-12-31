// Safeword: per-conversation Grok Build /tmp state paths + shared keying.
//
// Grok Build hooks persist a little per-conversation state under /tmp so later-firing
// hooks — and the user-invoked `/retro` command, which receives no payload — can
// pick it up:
//   - the *edited* marker: after-file-edit writes it, stop reads it, to know the
//     session made edits;
//   - the *shell cwd* stash: beforeShellExecution writes the directory a shell
//     command runs in, postToolUse reads it, because Cursor's postToolUse payload
//     carries no cwd and the gates must root at the worktree the shell is in;
//   - the *transcript* stash: Cursor delivers transcript_path only in hook
//     payloads (never env), so the constantly-firing hooks stash it for `/retro`
//     to resolve THIS session's transcript (RTSK9C / #624).
//
// Every file shares one key (the run-storage key, with a stable fallback) so the
// writer and reader of a given file can never drift.

import {
  closeSync,
  constants,
  existsSync,
  fchmodSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';

import { cursorPluginRuntime, getRunStorageKey, resolveRunIdentity } from './run-identity.js';

const CURSOR_STATE_FALLBACK_KEY = 'grok-default';

type StateKind = 'edited' | 'conversation' | 'project' | 'transcript' | 'shell-cwd';

interface CursorStateInput {
  transcript_path?: unknown;
  conversation_id?: unknown;
  generation_id?: unknown;
}

/** The per-conversation key shared by every Cursor /tmp state file. */
export function cursorStateKey(input: CursorStateInput): string {
  const identity = resolveRunIdentity(input, { runtime: cursorPluginRuntime() });
  return getRunStorageKey(identity) ?? CURSOR_STATE_FALLBACK_KEY;
}

function statePath(kind: StateKind, input: CursorStateInput): string {
  return `/tmp/safeword-grok-${kind}-${cursorStateKey(input)}`;
}

/** Where releases before the Grok rename kept this file, for sessions upgraded midway. */
function legacyStatePath(kind: StateKind, input: CursorStateInput): string {
  const key = getRunStorageKey(resolveRunIdentity(input, { runtime: 'cursor' }));
  return `/tmp/safeword-cursor-${kind}-${key ?? 'cursor-default'}`;
}

function readableStatePath(kind: StateKind, input: CursorStateInput): string {
  const current = statePath(kind, input);
  return existsSync(current) ? current : legacyStatePath(kind, input);
}

/** Path of the marker after-file-edit writes and stop reads to detect edits. */
export function cursorEditedMarkerPath(input: CursorStateInput): string {
  return statePath('edited', input);
}

/** Preserve session edit presence while recording only an observed raw generation. */
export function recordCursorEdit(input: CursorStateInput): void {
  writeFileSync(
    cursorEditedMarkerPath(input),
    JSON.stringify({ generation_id: rawGeneration(input) }),
  );
  try {
    rmSync(legacyStatePath('edited', input), { force: true });
  } catch {
    // Best-effort cleanup of pre-rename state.
  }
}

/** The edit marker stop consumes, including one written before the Grok rename. */
export function cursorEditedMarkerReadPath(input: CursorStateInput): string {
  return readableStatePath('edited', input);
}

/** Unknown or earlier-turn metadata cannot supply handoff's current-edit evidence. */
export function hasCurrentCursorEdit(input: CursorStateInput): boolean {
  const generation = rawGeneration(input);
  if (generation === undefined) return false;
  try {
    const marker = JSON.parse(readFileSync(cursorEditedMarkerReadPath(input), 'utf8')) as {
      generation_id?: unknown;
    } | null;
    return marker?.generation_id === generation;
  } catch {
    return false;
  }
}

function rawGeneration(input: CursorStateInput): string | undefined {
  const generation = input.generation_id;
  return typeof generation === 'string' && generation.trim().length > 0 ? generation : undefined;
}

/** Path of the transcript stash `/retro` reads to resolve the session transcript. */
export function cursorTranscriptStashPath(input: CursorStateInput): string {
  return statePath('transcript', input);
}

/** Path of the conversation-id stash paired with the transcript stash. */
export function cursorConversationStashPath(input: CursorStateInput): string {
  return statePath('conversation', input);
}

/** Path of the project-directory stash paired with the transcript stash. */
export function cursorProjectStashPath(input: CursorStateInput): string {
  return statePath('project', input);
}

/** The transcript, conversation, and project stashes to read, all from one generation. */
export function cursorSessionStashReadPaths(input: CursorStateInput): {
  transcript: string;
  conversation: string;
  project: string;
} {
  const pathFor = existsSync(cursorTranscriptStashPath(input)) ? statePath : legacyStatePath;
  return {
    transcript: pathFor('transcript', input),
    conversation: pathFor('conversation', input),
    project: pathFor('project', input),
  };
}

/** Path of the stash holding the directory this conversation's last shell ran in. */
export function cursorShellCwdStashPath(input: CursorStateInput): string {
  return statePath('shell-cwd', input);
}

/**
 * Remember where this conversation's shell command runs. A command without a
 * cwd clears the stash, so its postToolUse cannot inherit an earlier command's
 * worktree while its gate ran against the launch checkout. The path is kept
 * exactly as the gate saw it — trimming could name a different directory.
 * Best-effort.
 */
export function stashCursorShellCwd(input: CursorStateInput & { cwd?: unknown }): void {
  const cwd = typeof input.cwd === 'string' ? input.cwd : '';
  try {
    rmSync(legacyStatePath('shell-cwd', input), { force: true });
    if (cwd.trim().length === 0) {
      rmSync(cursorShellCwdStashPath(input), { force: true });
      return;
    }
    writePrivateState(cursorShellCwdStashPath(input), cwd);
  } catch {
    // Best-effort stash — never block the hook.
  }
}

/** The directory this conversation's last shell command ran in, if one was stashed. */
export function readCursorShellCwd(input: CursorStateInput): string | undefined {
  try {
    const cwd = readFileSync(readableStatePath('shell-cwd', input), 'utf8');
    return cwd.trim().length > 0 ? cwd : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Persist `transcript_path` for this conversation if present. Best-effort: a
 * write failure must never break the gate the caller is running, so errors are
 * swallowed. No-op when the payload carries no transcript_path.
 */
export function stashCursorTranscript(
  input: CursorStateInput,
  projectDirectory = process.cwd(),
): void {
  const path = typeof input.transcript_path === 'string' ? input.transcript_path.trim() : '';
  if (path.length === 0) return;
  const conversationId =
    typeof input.conversation_id === 'string' ? input.conversation_id.trim() : '';

  try {
    writePrivateState(cursorTranscriptStashPath(input), path);
    if (conversationId !== '') {
      writePrivateState(cursorConversationStashPath(input), conversationId);
      writePrivateState(cursorProjectStashPath(input), projectDirectory);
    }
  } catch {
    // Best-effort stash — never block the hook.
  }
}

function writePrivateState(path: string, value: string): void {
  const descriptor = openSync(
    path,
    constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW,
    0o600,
  );
  try {
    fchmodSync(descriptor, 0o600);
    writeFileSync(descriptor, value);
  } finally {
    closeSync(descriptor);
  }
}
