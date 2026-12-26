#!/usr/bin/env bun
// Safeword: Dependency readiness check (SessionStart)
// Detects missing/stale dependencies in fresh worktrees before tools fail.

import { existsSync } from 'node:fs';

import {
  formatDependencyRecovery,
  getDependencyReadiness,
  gitHooksWiringDecision,
} from './lib/dependency-readiness.ts';
import { readSessionProjectDirectory } from './lib/project-directory.ts';

interface SessionStartOutput {
  hookSpecificOutput: {
    hookEventName: 'SessionStart';
    additionalContext: string;
  };
}

const projectDirectory = readSessionProjectDirectory();

if (!existsSync(`${projectDirectory}/.safeword`)) {
  process.exit(0);
}

const readiness = getDependencyReadiness(projectDirectory, { readOnly: true });
const notices: string[] = [];
if (readiness.status === 'missing' || readiness.status === 'stale') {
  notices.push(formatDependencyRecovery(readiness));
}
if (gitHooksWiringDecision(projectDirectory).action === 'wire') {
  notices.push(
    'The committed .husky/pre-commit hook is inactive. Run the project setup to enable it before committing.',
  );
}
if (notices.length > 0) {
  emitContext(
    ['Tell the user about these setup issues. Only make changes if they ask.', ...notices].join(
      '\n',
    ),
  );
}

function emitContext(additionalContext: string): never {
  const output: SessionStartOutput = {
    hookSpecificOutput: {
      hookEventName: 'SessionStart',
      additionalContext,
    },
  };
  console.log(JSON.stringify(output));
  process.exit(0);
}
