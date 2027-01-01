import { existsSync, readFileSync, rmSync } from 'node:fs';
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

function boundFeature(project: string, stateFile: string, ticket: string): boolean {
  if (!hasSafewordProjectMarker(project)) return false;
  try {
    const state = JSON.parse(readFileSync(stateFile, 'utf8')) as { activeTicket?: unknown };
    return state.activeTicket === ticket && getTicketInfo(project, ticket).type === 'feature';
  } catch {
    return false;
  }
}

/** A Grok session upgraded midway can still be paused under its former cursor key. */
function formerStateFiles(project: string, session: string): string[] {
  if (!session.startsWith('grok-')) return [];
  return [sessionStatePathForKey(project, session.replace(/^grok-/u, 'cursor-'))];
}

/** Pause or resume the binding, returning the markers that changed. */
function switchMarkers(
  action: 'pause' | 'resume',
  stateFiles: readonly string[],
  ticket: string,
): string[] {
  const paused = stateFiles.filter(file => isFeatureSessionPaused(file, ticket));
  if (action === 'resume') {
    const markers = paused.map(file => featurePausePath(file));
    for (const marker of markers) rmSync(marker, { force: true });
    return markers;
  }
  if (paused.length > 0) return [];
  const markers = stateFiles.slice(0, 1).map(file => featurePausePath(file));
  for (const marker of markers) {
    writeDurableFile(marker, JSON.stringify(ticket), { mode: 0o600 });
  }
  return markers;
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
  const stateFile = sessionStatePathForKey(project, session);
  const stateFiles = [stateFile, ...formerStateFiles(project, session)];
  const savedState = stateFiles.find(file => existsSync(file)) ?? stateFile;
  if (!boundFeature(project, savedState, ticket)) {
    return invalidOperand(
      command,
      'This conversation is not bound to that feature in this checkout.',
    );
  }
  const markers = switchMarkers(action, stateFiles, ticket);
  const changed = markers.length > 0;
  return createResult({
    state: changed ? 'changed' : 'healthy',
    changed,
    data: { command, ticket, session, paused: action === 'pause' },
    effects: {
      files: markers.map(marker => ({
        kind: 'file',
        target: path.relative(invocation.cwd, marker),
        operation: action === 'pause' ? 'write' : 'remove',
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
