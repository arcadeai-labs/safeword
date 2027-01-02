import nodePath from 'node:path';

import { observedFileEffect, observeFile } from './file-snapshot.js';
import type { CommandInvocation } from './handler.js';
import { stringOption } from './option-values.js';
import { type CliResult, createResult, invalidOperand } from './result.js';

export async function retroListHandler(invocation: CommandInvocation): Promise<CliResult> {
  const { readRetroRecords, resolveRetrosPath } =
    await import('../../templates/hooks/lib/self-report.js');
  const ledgerPath = resolveRetrosPath(invocation.cwd);
  const records = readRetroRecords(invocation.cwd).toSorted(
    (left, right) =>
      right.occurrences - left.occurrences ||
      (right.lastSeen ?? '').localeCompare(left.lastSeen ?? ''),
  );
  const displayPath = nodePath.relative(invocation.cwd, ledgerPath) || ledgerPath;
  const body =
    records.length === 0
      ? 'No local Safeword friction findings recorded.'
      : [
          `Safeword local retro ledger (${records.length} finding(s) in ${displayPath}):`,
          ...records.map(
            row =>
              `- [${row.type}] ${row.occurrences}x ${row.component}: ${row.summary} (${row.source}, ${row.agent})`,
          ),
        ].join('\n');
  return createResult({
    state: 'healthy',
    presentation: { kind: 'raw', body },
    data: {
      command: 'retro list',
      ledger_path: displayPath,
      total: records.length,
      records,
    },
  });
}

function toDeterministicRecord(record: {
  id: string;
  source: string;
  type: string;
  component: string;
  summary: string;
  evidence?: string;
  agent: string;
  version?: string;
  occurrences: number;
}) {
  return {
    id: record.id,
    source: record.source,
    type: record.type,
    component: record.component,
    summary: record.summary,
    ...(record.evidence !== undefined && { evidence: record.evidence }),
    agent: record.agent,
    ...(record.version !== undefined && { version: record.version }),
    occurrences: record.occurrences,
  };
}

export async function retroRecordHandler(invocation: CommandInvocation): Promise<CliResult> {
  const { detectAgent, isRetroFindingType, recordRetroEntry, resolveRetrosPath } =
    await import('../../templates/hooks/lib/self-report.js');
  const { VERSION } = await import('../version.js');

  const type = stringOption(invocation.options, 'type');
  if (!isRetroFindingType(type)) {
    return invalidOperand('retro record', '--type must be "bug", "rough-edge", or "gap".');
  }
  const component = stringOption(invocation.options, 'component')?.trim();
  const summary = stringOption(invocation.options, 'summary')?.trim();
  if (!component || !summary) {
    return invalidOperand('retro record', '--component <name> and --summary <text> are required.');
  }
  const evidence = stringOption(invocation.options, 'evidence')?.trim();

  const ledgerPath = resolveRetrosPath(invocation.cwd);
  const before = observeFile(ledgerPath);
  const record = recordRetroEntry(invocation.cwd, {
    source: 'agent',
    type,
    component,
    summary,
    ...(evidence && { evidence }),
    agent: detectAgent(),
    version: VERSION,
  });
  if (!record) {
    return createResult({
      state: 'failed',
      errors: [
        {
          code: 'RETRO_RECORD_FAILED',
          message: 'Could not write to the local retro ledger.',
          retryable: true,
        },
      ],
      data: { command: 'retro record' },
    });
  }
  const files = observedFileEffect(invocation.cwd, ledgerPath, before);
  return createResult({
    state: 'changed',
    changed: true,
    effects: { files },
    data: {
      command: 'retro record',
      ledger_path: nodePath.relative(invocation.cwd, ledgerPath) || ledgerPath,
      record: toDeterministicRecord(record),
    },
  });
}

export async function retroClearHandler(invocation: CommandInvocation): Promise<CliResult> {
  const { clearRetroLedger, resolveRetrosPath } =
    await import('../../templates/hooks/lib/self-report.js');
  const ledgerPath = resolveRetrosPath(invocation.cwd);
  const displayPath = nodePath.relative(invocation.cwd, ledgerPath) || ledgerPath;
  const before = observeFile(ledgerPath);
  const outcome = clearRetroLedger(invocation.cwd);
  if (outcome === 'failed') {
    return createResult({
      state: 'failed',
      errors: [
        {
          code: 'RETRO_CLEAR_FAILED',
          message: 'Could not clear the local retro ledger.',
          retryable: true,
        },
      ],
      data: {
        command: 'retro clear',
        ledger_path: displayPath,
        cleared: false,
      },
    });
  }
  const cleared = outcome === 'cleared';
  const files = observedFileEffect(invocation.cwd, ledgerPath, before);
  return createResult({
    state: cleared ? 'changed' : 'healthy',
    changed: cleared,
    effects: { files },
    data: {
      command: 'retro clear',
      ledger_path: displayPath,
      cleared,
    },
  });
}
