import { existsSync, readdirSync } from 'node:fs';

import { resolveTicketsDirectory } from '../utils/configured-paths.js';
import type { CommandInvocation } from './handler.js';
import { type CliResult, createResult } from './result.js';

export function ticketListHandler(invocation: CommandInvocation): Promise<CliResult> {
  const ticketsRoot = resolveTicketsDirectory(invocation.cwd);
  const tickets = existsSync(ticketsRoot)
    ? readdirSync(ticketsRoot, { withFileTypes: true })
        .filter(entry => entry.isDirectory() && entry.name !== 'completed')
        .map(entry => entry.name)
        .toSorted((left, right) => left.localeCompare(right))
    : [];
  return Promise.resolve(
    createResult({
      state: 'healthy',
      data: { command: 'ticket list', tickets },
    }),
  );
}

export async function ticketNewHandler(invocation: CommandInvocation): Promise<CliResult> {
  const { createTicketResult } = await import('../commands/ticket-new.js');
  return createTicketResult(String(invocation.operands[0]), invocation.options, invocation.cwd);
}

export async function ticketReconcileParentHandler(
  invocation: CommandInvocation,
): Promise<CliResult> {
  const { reconcileParentResult } = await import('../commands/ticket-reconcile-parent.js');
  return reconcileParentResult(
    String(invocation.operands[0]),
    { accept: invocation.options.accept === true },
    invocation.cwd,
  );
}
