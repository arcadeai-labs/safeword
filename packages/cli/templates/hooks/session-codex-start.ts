#!/usr/bin/env bun
// Safeword: Codex SessionStart dispatcher.
//
// Session hooks are observation-only: upgrades are explicit CLI operations.

import process from 'node:process';

import {
  readHookInput,
  readSafewordContext,
  reportMissingPackagedHandbook,
  resolveProjectDir,
  withCodexAuthority,
} from './lib/safeword-context.ts';
import { toCodexSessionStartResponse } from './lib/auto-upgrade.ts';

const hookInput = await readHookInput();
const projectDir = resolveProjectDir(hookInput);
let context: string | null;
try {
  context = readSafewordContext(projectDir);
} catch (error) {
  process.exit(reportMissingPackagedHandbook(error));
}
const response = toCodexSessionStartResponse({
  outcome: { kind: 'skipped', reason: 'upgrades require an explicit CLI command' },
  additionalContext: withCodexAuthority(context),
});

if (response.stdout) {
  process.stdout.write(response.stdout);
}
if (response.stderr) {
  process.stderr.write(response.stderr);
}

process.exit(response.exitCode);
