import { existsSync } from 'node:fs';
import nodePath from 'node:path';
import process from 'node:process';

import { resolveProjectDirectory } from '../templates/hooks/lib/project-directory.js';
import {
  detectAgent,
  readRetroConfig,
  recordRetroEntry,
  sanitizeInternalStack,
} from '../templates/hooks/lib/self-report.js';
import { VERSION } from './version.js';

const GLOBAL_BOOLEAN_FLAGS = new Set([
  '--json',
  '--quiet',
  '--no-input',
  '--offline',
  '-y',
  '--yes',
]);

function extractExplicitCwd(argumentsList: readonly string[]): string | undefined {
  for (let index = 0; index < argumentsList.length; index += 1) {
    const item = argumentsList[index] ?? '';
    if (item === '--') return undefined;
    if (item === '--cwd') {
      const next = argumentsList[index + 1];
      return next && !next.startsWith('-') ? next : undefined;
    }
    if (item.startsWith('--cwd=')) {
      const inline = item.slice('--cwd='.length);
      return inline.length > 0 ? inline : undefined;
    }
  }
  return undefined;
}

export function resolveCliProjectDirectory(
  argv: readonly string[] = process.argv,
  fallbackCwd: string = process.cwd(),
): string {
  const explicitCwd = extractExplicitCwd(argv.slice(2));
  if (explicitCwd !== undefined) {
    return nodePath.resolve(fallbackCwd, explicitCwd);
  }
  return resolveProjectDirectory({ cwd: fallbackCwd });
}

function firstPositionalSubcommand(argv: readonly string[]): string | undefined {
  const items = argv.slice(2);
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index] ?? '';
    if (item.length === 0 || item === '--') return undefined;
    if (item === '--cwd') {
      index += 1;
      continue;
    }
    if (!item.startsWith('--cwd=') && !GLOBAL_BOOLEAN_FLAGS.has(item) && !item.startsWith('-')) {
      return redactAttachedCommandValue(item);
    }
  }
  return undefined;
}

function extractSingleQuotedLabel(line: string, prefix: string): string | undefined {
  if (!line.startsWith(prefix)) return undefined;
  const closingQuote = line.indexOf("'", prefix.length);
  return closingQuote === -1 ? undefined : line.slice(prefix.length, closingQuote);
}

function stripAttachedOptionValue(label: string): string {
  const equalsIndex = label.indexOf('=');
  return equalsIndex === -1 ? label : label.slice(0, equalsIndex);
}

function redactAttachedCommandValue(label: string): string {
  if (/^[a-z][a-z\d+.-]*:\/\//iu.test(label)) return label;
  const separatorMatch = /[=:]/u.exec(label);
  if (!separatorMatch) return label;
  const index = separatorMatch.index;
  return `${label.slice(0, index)}${separatorMatch[0]}[REDACTED]`;
}

function buildUnknownOptionGap(firstLine: string, positional: string | undefined) {
  const rawOption = extractSingleQuotedLabel(firstLine, "error: unknown option '");
  const cleanOption = stripAttachedOptionValue(rawOption ?? '--unknown');
  const cleanPositional = positional ? redactAttachedCommandValue(positional) : undefined;
  const component = cleanPositional ? `cli:${cleanPositional}` : 'cli';
  const summary = cleanPositional
    ? `Unknown CLI option '${cleanOption}' in safeword ${cleanPositional}`
    : `Unknown CLI option '${cleanOption}'`;
  const evidence = rawOption === undefined ? firstLine : `error: unknown option '${cleanOption}'`;
  return { component, summary, evidence };
}

function buildUnknownCommandGap(firstLine: string, positional: string | undefined) {
  const rawCommand = extractSingleQuotedLabel(firstLine, "error: unknown command '");
  const cleanCommand = redactAttachedCommandValue(rawCommand ?? positional ?? 'unknown');
  const cleanPositional = positional ? redactAttachedCommandValue(positional) : undefined;
  const parent =
    cleanPositional && rawCommand && cleanPositional !== cleanCommand ? cleanPositional : undefined;
  const component = parent ? `cli:${parent}` : 'cli';
  const summary = parent
    ? `Unknown CLI command '${cleanCommand}' in safeword ${parent}`
    : `Unknown CLI command '${cleanCommand}'`;
  const evidence =
    rawCommand === undefined ? firstLine : `error: unknown command '${cleanCommand}'`;
  return { component, summary, evidence };
}

function isRootUnknownCommandError(code: string, firstLine: string, positional?: string): boolean {
  return (
    code === 'commander.excessArguments' && positional !== undefined && !firstLine.includes("for '")
  );
}

function firstMessageLine(message: string): string {
  const newlineIndex = message.indexOf('\n');
  return (newlineIndex === -1 ? message : message.slice(0, newlineIndex)).trim();
}

function classifyCliGap(
  parseError: { code: string; message: string },
  argv: readonly string[],
): { component: string; summary: string; evidence: string } | undefined {
  const firstLine = firstMessageLine(parseError.message);
  const positional = firstPositionalSubcommand(argv);
  if (parseError.code === 'commander.unknownOption') {
    return buildUnknownOptionGap(firstLine, positional);
  }
  if (parseError.code === 'commander.unknownCommand') {
    return buildUnknownCommandGap(firstLine, positional);
  }
  if (isRootUnknownCommandError(parseError.code, firstLine, positional)) {
    return buildUnknownCommandGap(
      `error: unknown command '${positional ?? 'unknown'}'`,
      positional,
    );
  }
  return undefined;
}

export function recordCliGap(
  parseError: { code: string; message: string },
  argv: readonly string[] = process.argv,
  cwd: string = resolveCliProjectDirectory(argv),
): void {
  const gap = classifyCliGap(parseError, argv);
  if (!gap) return;
  if (!existsSync(nodePath.join(cwd, '.safeword')) || !readRetroConfig(cwd).capture) return;

  recordRetroEntry(cwd, {
    source: 'auto',
    type: 'gap',
    component: gap.component,
    summary: gap.summary,
    evidence: gap.evidence,
    agent: detectAgent(),
    version: VERSION,
  });
}

const recordedCliCrashes = new WeakSet<object>();

export function markCliCrashAlreadyRecorded(error: unknown): void {
  if (typeof error === 'object' && error !== null) {
    recordedCliCrashes.add(error);
  }
}

function claimUnrecordedCrash(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return true;
  if (recordedCliCrashes.has(error)) return false;
  recordedCliCrashes.add(error);
  return true;
}

function hasLocalLedgerOwner(cwd: string): boolean {
  return existsSync(nodePath.join(cwd, '.safeword')) || existsSync(nodePath.join(cwd, '.git'));
}

function isUnexpectedRuntimeDefectInstance(error: unknown): error is Error {
  return (
    error instanceof TypeError ||
    error instanceof ReferenceError ||
    error instanceof RangeError ||
    error instanceof URIError ||
    error instanceof EvalError
  );
}

export function unwrapUnexpectedRuntimeDefect(error: unknown): Error | undefined {
  let current: unknown = error;
  const visited = new Set<unknown>();
  while (typeof current === 'object' && current !== null && !visited.has(current)) {
    visited.add(current);
    if (isUnexpectedRuntimeDefectInstance(current)) {
      return current;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

export function recordCaughtBoundaryCrash(error: unknown, command: string, cwd: string): void {
  const defect = unwrapUnexpectedRuntimeDefect(error);
  if (!defect) return;
  recordCliCrash(defect, ['node', 'safeword', command], cwd);
}

export function recordCliCrash(
  error: unknown,
  argv: readonly string[] = process.argv,
  cwd: string = resolveCliProjectDirectory(argv),
): void {
  if (!claimUnrecordedCrash(error)) return;
  if (!hasLocalLedgerOwner(cwd) || !readRetroConfig(cwd).capture) return;
  const thrown = error instanceof Error ? error : new Error(String(error));
  const subcommand = firstPositionalSubcommand(argv) ?? 'cli';
  recordRetroEntry(cwd, {
    source: 'auto',
    type: 'bug',
    component: subcommand === 'cli' ? 'cli' : `cli:${subcommand}`,
    summary: `Uncaught ${thrown.name || 'Error'} in safeword ${subcommand}`,
    evidence: sanitizeInternalStack(thrown.stack),
    agent: detectAgent(),
    version: VERSION,
  });
}

function handleFatalCliCrash(reason: unknown): void {
  recordCliCrash(reason);
  console.error(reason instanceof Error ? (reason.stack ?? reason.message) : reason);
  process.exit(1);
}

export function installCliCrashCapture(): void {
  if (!process.listeners('uncaughtException').includes(handleFatalCliCrash)) {
    process.on('uncaughtException', handleFatalCliCrash);
  }
  if (!process.listeners('unhandledRejection').includes(handleFatalCliCrash)) {
    process.on('unhandledRejection', handleFatalCliCrash);
  }
}
