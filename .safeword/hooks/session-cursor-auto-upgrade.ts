#!/usr/bin/env bun
// Safeword: Grok Build update notice wrapper (sessionStart).

import process from 'node:process';

import { runAutoUpgrade } from './lib/auto-upgrade.ts';
import { readHookInput, resolveProjectDir } from './lib/safeword-context.ts';

export async function runCursorAutoUpgrade(): Promise<number> {
  const hookInput = await readHookInput();
  const projectDir = resolveProjectDir(hookInput);
  try {
    const outcome = await runAutoUpgrade({ projectDir });
    if (outcome.kind === 'notify') {
      console.log(JSON.stringify({ additional_context: outcome.message }));
    }
  } catch {
    // A failed update check must not block the session.
  }
  return 0;
}

if (import.meta.main) {
  process.exit(await runCursorAutoUpgrade());
}
