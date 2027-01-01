#!/usr/bin/env bun
// Safeword: opt-in local retro nudge on UserPromptSubmit.
// When `retro: true` is enabled in `.safeword/config.json` and the user's prompt
// pushes back on Safeword rules, gates, or workflow ceremony, attaches a one-line
// local-only reminder so the active host agent records genuine friction once.

import { existsSync } from 'node:fs';

import { resolveSessionProjectDirectory } from './lib/project-directory.ts';
import { buildRetroFrictionNudge, installCrashCapture } from './lib/self-report.ts';

const crashCapture = installCrashCapture('prompt-retro-nudge');

interface HookInput {
  cwd?: string;
  session_id?: string;
  prompt?: string;
  user_prompt?: string;
}

const PUSHBACK_PATTERN =
  /\b(?:safeword|skip:|ceremony|rough[- ]edge|why did it block|stop asking|don't make a ticket)\b/iu;

let input: HookInput;
try {
  input = (await Bun.stdin.json()) as HookInput;
} catch {
  input = {};
}

const projectDirectory = resolveSessionProjectDirectory({
  sessionId: input.session_id,
  cwd: input.cwd,
});
crashCapture.setProject(projectDirectory);

if (existsSync(`${projectDirectory}/.safeword`)) {
  const promptText = input.prompt ?? input.user_prompt ?? '';
  if (PUSHBACK_PATTERN.test(promptText)) {
    const additionalContext = buildRetroFrictionNudge(projectDirectory);
    if (additionalContext) {
      process.stdout.write(
        `${JSON.stringify({
          hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext },
        })}\n`,
      );
    }
  }
}

process.exit(0);
