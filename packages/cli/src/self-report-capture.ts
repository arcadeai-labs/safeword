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

export function recordCliCrash(
  error: unknown,
  argv: readonly string[] = process.argv,
  cwd: string = resolveProjectDirectory({ cwd: process.cwd() }),
): void {
  if (!existsSync(nodePath.join(cwd, '.safeword')) || !readRetroConfig(cwd).capture) return;
  const thrown = error instanceof Error ? error : new Error(String(error));
  const subcommand = argv[2] && !argv[2].startsWith('-') ? argv[2] : 'cli';
  recordRetroEntry(cwd, {
    source: 'auto',
    type: 'bug',
    component: `cli:${subcommand}`,
    summary: `Uncaught ${thrown.name || 'Error'} in safeword ${subcommand}`,
    evidence: sanitizeInternalStack(thrown.stack),
    agent: detectAgent(),
    version: VERSION,
  });
}

export function installCliCrashCapture(): void {
  const handler = (reason: unknown): void => {
    recordCliCrash(reason);
    console.error(reason instanceof Error ? (reason.stack ?? reason.message) : reason);
    process.exit(1);
  };
  process.on('uncaughtException', handler);
  process.on('unhandledRejection', handler);
}
