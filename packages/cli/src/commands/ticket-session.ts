import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { getTicketInfo } from '../../templates/hooks/lib/active-ticket.js';
import { hasSafewordProjectMarker } from '../../templates/hooks/lib/namespace-root.js';
import { resolveProjectDirectory } from '../../templates/hooks/lib/project-directory.js';
import {
  featurePausePath,
  forgetPausedFeature,
  pausedFeatures,
  safeSessionOperand,
  sessionStatePathForKey,
  withLockedQualityState,
} from '../../templates/hooks/lib/quality-state.js';
import type { CommandInvocation } from '../cli-protocol/handler.js';
import { type CliResult, createResult, invalidOperand } from '../cli-protocol/result.js';
import { writeDurableFile } from '../codex-plugin/durable-write.js';

/** A Grok session upgraded midway can still be paused under its former cursor key. */
function formerStateFiles(project: string, session: string): string[] {
  if (!session.startsWith('grok-')) return [];
  return [sessionStatePathForKey(project, session.replace(/^grok-/u, 'cursor-'))];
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

interface FileChange {
  target: string;
  operation: 'write' | 'remove';
}

function pause(stateFile: string, ticket: string): FileChange[] {
  const note = featurePausePath(stateFile);
  const paused = [...pausedFeatures([stateFile]), ticket];
  writeDurableFile(note, JSON.stringify(paused), { mode: 0o600 });
  return [{ target: note, operation: 'write' }];
}

/** Make the paused feature current again, whatever ticket replaced it during the detour. */
function resume(stateFile: string, stateFiles: readonly string[], ticket: string): FileChange[] {
  withLockedQualityState(stateFiles, state => {
    state.activeTicket = ticket;
    writeDurableFile(stateFile, JSON.stringify(state, undefined, 2), { mode: 0o600 });
  });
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
  const stateFile = sessionStatePathForKey(project, session);
  const stateFiles = [stateFile, ...formerStateFiles(project, session)];
  const isPaused = pausedFeatures(stateFiles).includes(ticket);
  if (!isPaused && readState(stateFiles).activeTicket !== ticket) return undefined;
  if (isPaused === (action === 'pause')) return [];
  return action === 'pause' ? pause(stateFile, ticket) : resume(stateFile, stateFiles, ticket);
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
  let changes: FileChange[] | undefined;
  try {
    changes = applySwitch(action, project, ticket, session);
  } catch (error) {
    return invalidOperand(
      command,
      `Cannot ${action} ${ticket} (${String(error)}). Repair ${sessionStatePathForKey(project, session)} and retry.`,
    );
  }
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
