#!/usr/bin/env bun
// Safeword: Codex PostToolUse adapter — maintains quality state.
//
// The LOC blast-radius gate and the review-stamp/session-context plumbing read
// per-session state (LOC since last commit, active ticket binding,
// commit-clears-gate) that is written by the Claude post-tool-quality.ts
// accumulator. Codex doesn't run that Claude hook, so this adapter translates
// the Codex payload (notably apply_patch, whose target paths are embedded in
// the patch text) and spawns it as the source of truth after each edit/shell.
// Mirrors the Cursor postToolUse adapter; keyed on session_id to match the
// PreToolUse adapter's `codex-<id>` state key.
//
// Every translated target runs (each updates state), and everything the
// accumulator emits is forwarded — Codex PostToolUse shares Claude's
// hookSpecificOutput.additionalContext output shape.

import nodePath from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  type CodexHookInput,
  runClaudeHookAsCodex,
  translateCodexInputToClaudeInputs,
} from './pre-tool-quality-helpers.ts';
import { resolveProjectDirectory } from '../lib/project-directory.ts';
import { installCrashCapture } from '../lib/self-report.ts';

const crashCapture = installCrashCapture(
  'codex-post-tool-quality',
  undefined,
  process.env.SAFEWORD_AGENT_RUNTIME === 'opencode' ? 'opencode' : 'codex',
);

async function readInput(): Promise<CodexHookInput | undefined> {
  try {
    return JSON.parse(await Bun.stdin.text()) as CodexHookInput;
  } catch {
    return undefined;
  }
}

const input = await readInput();
if (!input) process.exit(0);
crashCapture.setProject(resolveProjectDirectory({ cwd: input.cwd }));

const translatedInputs = translateCodexInputToClaudeInputs(input);
if (translatedInputs.length === 0) process.exit(0);

const hookDirectory = nodePath.dirname(fileURLToPath(import.meta.url));
const claudeHookPath = nodePath.join(hookDirectory, '..', 'post-tool-quality.ts');

function extractPostToolContext(
  result: ReturnType<typeof runClaudeHookAsCodex>,
): string | undefined {
  if ((result.status ?? 0) !== 0) return undefined;
  const output = (result.stdout ?? '').trim();
  if (output === '') return undefined;
  try {
    const parsed = JSON.parse(output) as {
      hookSpecificOutput?: { additionalContext?: unknown };
    };
    return typeof parsed.hookSpecificOutput?.additionalContext === 'string' &&
      parsed.hookSpecificOutput.additionalContext.trim() !== ''
      ? parsed.hookSpecificOutput.additionalContext
      : undefined;
  } catch {
    return undefined;
  }
}

// Run ALL targets — each spawn accumulates state — then forward every context:
// one patch can earn a commit reminder on one file and a phase review on another.
const contexts = translatedInputs
  .map(translated => extractPostToolContext(runClaudeHookAsCodex(claudeHookPath, translated)))
  .filter((context): context is string => context !== undefined);
if (contexts.length > 0) {
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PostToolUse',
        additionalContext: contexts.join('\n\n'),
      },
    }),
  );
}

process.exit(0);
