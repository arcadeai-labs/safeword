import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { getTicketInfo } from '../../templates/hooks/lib/active-ticket.js';
import { hasSafewordProjectMarker } from '../../templates/hooks/lib/namespace-root.js';
import { resolveProjectDirectory } from '../../templates/hooks/lib/project-directory.js';
import {
  featurePausePath,
  forgetPausedFeature,
  pausedFeatures,
  readPauseNote,
  resolveActiveStateFilePath,
  safeSessionOperand,
  sessionStatePathForKey,
  withSessionStateLock,
} from '../../templates/hooks/lib/quality-state.js';
import { resolveRunIdentity } from '../../templates/hooks/lib/run-identity.js';
import type { CommandInvocation } from '../cli-protocol/handler.js';
import { type CliResult, createResult, invalidOperand } from '../cli-protocol/result.js';
import { writeDurableFile } from '../codex-plugin/durable-write.js';

/**
 * State files one conversation key may use, write target first. Claude sessions can
 * hold a raw or a scoped key; a Grok session upgraded midway can still be bound or
 * paused under its former cursor key.
 */
function sessionStateFiles(project: string, session: string): string[] {
  if (session.startsWith('grok-')) {
    return [
      sessionStatePathForKey(project, session),
      sessionStatePathForKey(project, session.replace(/^grok-/u, 'cursor-')),
    ];
  }
  if (/^(?:codex|cursor|opencode|antigravity)-/u.test(session)) {
    return [sessionStatePathForKey(project, session)];
  }
  const claudeKey = session.replace(/^claude-(?=.)/u, '');
  const active = resolveActiveStateFilePath(
    project,
    resolveRunIdentity({ session_id: claudeKey }, { runtime: 'claude' }),
  );
  return [
    ...new Set([
      active,
      sessionStatePathForKey(project, claudeKey),
      sessionStatePathForKey(project, `claude-${claudeKey}`),
    ]),
  ];
}

function readState(stateFiles: readonly string[]): { activeTicket?: unknown } {
  const saved = stateFiles.find(file => existsSync(file));
  try {
    const state: unknown = saved ? JSON.parse(readFileSync(saved, 'utf8')) : {};
    return typeof state === 'object' && state !== null && !Array.isArray(state) ? state : {};
  } catch {
    return {};
  }
}

function sessionPaused(project: string, session: string, ticket: string): boolean {
  return pausedFeatures(sessionStateFiles(project, session)).includes(ticket);
}

// A list under the Cursor key belongs to Cursor. A string note predates the split.
function cursorOwnsPause(project: string, session: string, ticket: string): boolean {
  const note = readPauseNote(sessionStatePathForKey(project, session));
  return Array.isArray(note) && note.includes(ticket);
}

// An old Cursor key must not report success while Grok still has the feature paused,
// and it must not clear a legacy note while Grok is on a detour.
function migratedResumeKey(project: string, session: string, ticket: string): string | undefined {
  if (!session.startsWith('cursor-')) return;
  const grok = session.replace(/^cursor-/u, 'grok-');
  const grokFile = sessionStatePathForKey(project, grok);
  if (existsSync(grokFile) && !cursorOwnsPause(project, session, ticket)) {
    if (sessionPaused(project, grok, ticket)) return grok;
    const cursorNote = readPauseNote(sessionStatePathForKey(project, session));
    if (cursorNote === ticket && readState([grokFile]).activeTicket !== ticket) return grok;
  }
  return undefined;
}

interface FileChange {
  target: string;
  operation: 'write' | 'remove';
}

function addPause(stateFile: string, ticket: string): FileChange {
  const note = featurePausePath(stateFile);
  const paused = new Set(pausedFeatures([stateFile]));
  paused.add(ticket);
  writeDurableFile(note, JSON.stringify([...paused]), { mode: 0o600 });
  return { target: note, operation: 'write' };
}

function pause(project: string, session: string, stateFile: string, ticket: string): FileChange[] {
  const changes: FileChange[] = [];
  // Both hosts could read a legacy pause. Preserve it before Cursor writes its own list.
  if (session.startsWith('cursor-')) {
    const legacy = readPauseNote(stateFile);
    if (typeof legacy === 'string') {
      const grok = session.replace(/^cursor-/u, 'grok-');
      changes.push(addPause(sessionStatePathForKey(project, grok), legacy));
    }
  }
  changes.push(addPause(stateFile, ticket));
  return changes;
}

/** Make the paused feature current again, whatever ticket replaced it during the detour. */
function resume(stateFile: string, stateFiles: readonly string[], ticket: string): FileChange[] {
  const state = { ...readState(stateFiles), activeTicket: ticket };
  writeDurableFile(stateFile, JSON.stringify(state, undefined, 2), { mode: 0o600 });
  const notes = forgetPausedFeature(stateFiles, ticket);
  return [
    { target: stateFile, operation: 'write' },
    ...notes.map((note): FileChange => ({
      target: note,
      operation: existsSync(note) ? 'write' : 'remove',
    })),
  ];
}

/** Apply the switch, or return `undefined` when this conversation has no claim to the feature. */
function applySwitch(
  action: 'pause' | 'resume',
  project: string,
  ticket: string,
  session: string,
): FileChange[] | undefined {
  if (!hasSafewordProjectMarker(project)) return undefined;
  if (getTicketInfo(project, ticket).type !== 'feature') return undefined;
  // Hooks lock Claude state under its raw key, whichever key holds the file.
  const lockFile = sessionStatePathForKey(project, session.replace(/^claude-(?=.)/u, ''));
  return withSessionStateLock(lockFile, (): FileChange[] | undefined => {
    const stateFiles = sessionStateFiles(project, session);
    const [stateFile = lockFile] = stateFiles;
    const isPaused = pausedFeatures(stateFiles).includes(ticket);
    if (!isPaused && readState(stateFiles).activeTicket !== ticket) return undefined;
    if (isPaused === (action === 'pause')) return [];
    return action === 'pause'
      ? pause(project, session, stateFile, ticket)
      : resume(stateFile, stateFiles, ticket);
  });
}

export function switchFeatureSession(
  action: 'pause' | 'resume',
  invocation: CommandInvocation,
): CliResult {
  const command = `ticket ${action}`;
  const [ticket, session] = invocation.operands;
  if (!safeSessionOperand(ticket) || !safeSessionOperand(session)) {
    return invalidOperand(
      command,
      'Supply the ticket ID and the conversation key from the feature gate.',
    );
  }
  const project = resolveProjectDirectory({ launchDirectory: invocation.cwd, cwd: invocation.cwd });
  const migrated = action === 'resume' && migratedResumeKey(project, session, ticket);
  if (migrated) {
    return invalidOperand(
      command,
      `This feature is paused in Grok. Run safeword ticket resume ${ticket} ${migrated} to restore it in Grok.`,
    );
  }
  const changes = applySwitch(action, project, ticket, session);
  if (!changes) {
    return invalidOperand(
      command,
      action === 'pause'
        ? 'This conversation is not bound to that feature in this checkout.'
        : 'This conversation has not paused that feature in this checkout.',
    );
  }
  const changed = changes.length > 0;
  return createResult({
    state: changed ? 'changed' : 'healthy',
    changed,
    data: { command, ticket, session, paused: action === 'pause' },
    effects: {
      files: changes.map(({ target, operation }) => ({
        kind: 'file',
        target: path.relative(invocation.cwd, target),
        operation,
      })),
    },
    nextActions:
      action === 'pause'
        ? [
            {
              command: `safeword ticket resume ${ticket} ${session}`,
              mutates: true,
              requiresHuman: false,
            },
          ]
        : [],
  });
}
