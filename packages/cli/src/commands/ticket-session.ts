import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';

import { getTicketInfo } from '../../templates/hooks/lib/active-ticket.js';
import { hasSafewordProjectMarker } from '../../templates/hooks/lib/namespace-root.js';
import { resolveProjectDirectory } from '../../templates/hooks/lib/project-directory.js';
import {
  featurePausePath,
  isFeatureSessionPaused,
  safeSessionOperand,
  sessionStatePathForKey,
} from '../../templates/hooks/lib/quality-state.js';
import type { CommandInvocation } from '../cli-protocol/handler.js';
import { type CliResult, createResult, invalidOperand } from '../cli-protocol/result.js';
import { writeDurableFile } from '../codex-plugin/durable-write.js';

function compatibleSessionKeys(session: string): string[] {
  if (session.startsWith('grok-')) {
    return [session, `cursor-${session.slice('grok-'.length)}`];
  }
  return [session];
}

function boundFeature(project: string, stateFile: string, ticket: string): boolean {
  if (!hasSafewordProjectMarker(project)) return false;
  try {
    const state = JSON.parse(readFileSync(stateFile, 'utf8')) as { activeTicket?: unknown };
    return state.activeTicket === ticket && getTicketInfo(project, ticket).type === 'feature';
  } catch {
    return false;
  }
}

function restorePausedTicket(stateFiles: string[], primary: string, ticket: string): void {
  let state: Record<string, unknown> = {};
  for (const stateFile of stateFiles) {
    try {
      const parsed = JSON.parse(readFileSync(stateFile, 'utf8')) as unknown;
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        state = parsed as Record<string, unknown>;
        break;
      }
    } catch {
      // Try the next compatible state file before recreating a binding.
    }
  }
  state.activeTicket = ticket;
  writeDurableFile(primary, JSON.stringify(state), { mode: 0o600 });
}

function sessionAllowsTicketAction(
  action: 'pause' | 'resume',
  bound: boolean,
  paused: boolean,
): boolean {
  return bound || (action === 'resume' && paused);
}

function applyPauseChange(
  action: 'pause' | 'resume',
  ticket: string,
  markers: string[],
  stateFiles: string[],
  primary: string,
): void {
  if (action === 'pause') {
    writeDurableFile(featurePausePath(primary), JSON.stringify(ticket), { mode: 0o600 });
    return;
  }
  for (const pauseMarker of markers) rmSync(pauseMarker, { force: true });
  restorePausedTicket(stateFiles, primary, ticket);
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
  const stateFiles = compatibleSessionKeys(session).map(key =>
    sessionStatePathForKey(project, key),
  );
  const markers = stateFiles.map(file => featurePausePath(file));
  const marker = featurePausePath(sessionStatePathForKey(project, session));
  const paused = stateFiles.some(file => isFeatureSessionPaused(file, ticket));
  const bound = stateFiles.some(file => boundFeature(project, file, ticket));
  if (!sessionAllowsTicketAction(action, bound, paused)) {
    return invalidOperand(
      command,
      'This conversation is not bound to that feature in this checkout.',
    );
  }
  const changed = paused !== (action === 'pause');
  const markerOperation = action === 'pause' ? 'write' : 'remove';
  if (changed) {
    applyPauseChange(action, ticket, markers, stateFiles, sessionStatePathForKey(project, session));
  }
  return createResult({
    state: changed ? 'changed' : 'healthy',
    changed,
    data: { command, ticket, session, paused: action === 'pause' },
    effects: {
      files: changed
        ? [
            {
              kind: 'file',
              target: path.relative(invocation.cwd, marker),
              operation: markerOperation,
            },
          ]
        : [],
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
