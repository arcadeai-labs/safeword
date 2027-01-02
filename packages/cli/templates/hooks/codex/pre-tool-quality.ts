#!/usr/bin/env bun
// Safeword: Codex PreToolUse adapter for the existing quality gate.
//
// This spike keeps pre-tool-quality.ts as the source of truth and translates
// supported Codex edit payloads into the Claude-shaped hook input it already
// understands.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import nodePath from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  type ClaudeHookInput,
  type CodexHookInput,
  denialReasonFromHookOutput,
  runClaudeHookAsCodex,
  translateCodexInputToClaudeInputs,
} from './pre-tool-quality-helpers.ts';
import { classifyDoneTransition, parseTicketType } from '../grok/gate-adapter.ts';
import { typecheckEvidenceError, typecheckInputs } from '../lib/typecheck-evidence.ts';
import { checkFeatureScenarios } from '../lib/done-gate.ts';
import { canonicalPathForGate, resolveNamespaceRoot } from '../lib/namespace-root.ts';
import { canonicalEditTarget, resolveProjectDirectory } from '../lib/project-directory.ts';
import { recordFailure, resolveQualityStateIdentity } from '../lib/quality-state.ts';
import {
  commandInvokesWriteReviewStamp,
  parseRecordSkillInvocationCommand,
  rememberCodexReviewStampIdentity,
  rememberCodexRunIdentity,
} from '../lib/cursor-run-identity.ts';
import {
  CRASH_CAPTURE_ACK_ENV,
  formatPolicyDenialAck,
  installCrashCapture,
} from '../lib/self-report.ts';

const crashCapture = installCrashCapture(
  'codex-pre-tool-quality',
  undefined,
  process.env.SAFEWORD_AGENT_RUNTIME === 'opencode' ? 'opencode' : 'codex',
  2,
);

const EXIT_CODE_DENY_MODE = 'exit-code';
// Exit 2 is a generic denial; exit 3 lets OpenCode show bounded close recovery.
const INCOMPLETE_FEATURE_EVIDENCE_EXIT_CODE = 3;
const CLAUDE_EXPLAIN_HINT = 'Run `/explain` for a plain-English version of this block.';
const CODEX_EXPLAIN_HINT = 'Run `$explain` for a plain-English version of this block.';

async function readInput(): Promise<CodexHookInput | undefined> {
  try {
    return JSON.parse(await Bun.stdin.text()) as CodexHookInput;
  } catch {
    return undefined;
  }
}

function writeHookOutput(result: { stdout?: string | null; stderr?: string | null }): void {
  if (result.stdout !== '') process.stdout.write(result.stdout ?? '');
  if (result.stderr !== '') process.stderr.write(result.stderr ?? '');
}

function formatCodexReason(reason: string): string {
  return reason.replaceAll(CLAUDE_EXPLAIN_HINT, CODEX_EXPLAIN_HINT);
}

function proposedContent(input: ClaudeHookInput): string | undefined {
  const direct = input.tool_input.content ?? input.tool_input.new_string;
  if (direct) return direct;
  const edits = input.tool_input.edits?.flatMap(edit => edit.new_string ?? []) ?? [];
  return edits.length > 0 ? edits.join('\n') : undefined;
}

function denyDoneTransition(projectRoot: string, reason: string): never {
  if (
    existsSync(nodePath.join(projectRoot, '.safeword')) ||
    existsSync(nodePath.join(projectRoot, '.safeword-project')) ||
    existsSync(nodePath.join(projectRoot, '.project'))
  ) {
    recordFailure(projectRoot, resolveQualityStateIdentity(input ?? {}), 'done-gate-tests-failed');
  }
  const fullReason = `${reason}\n\n${CODEX_EXPLAIN_HINT}`;
  if (process.env.SAFEWORD_CODEX_DENY_MODE === EXIT_CODE_DENY_MODE) {
    console.error(fullReason);
    process.exit(INCOMPLETE_FEATURE_EVIDENCE_EXIT_CODE);
  }
  console.log(
    JSON.stringify({
      systemMessage: CODEX_EXPLAIN_HINT,
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: fullReason,
      },
    }),
  );
  process.exit(0);
}

// Resolve the project root the same way the record-skill-invocation.ts fallback
// command does (`${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel || pwd)}`),
// so the cache the helper reads back lands at the matching namespace root even
// when Codex runs this hook from a subdirectory of the repo.
function resolveProjectRoot(): string {
  if (process.env.CLAUDE_PROJECT_DIR) return process.env.CLAUDE_PROJECT_DIR;
  const toplevel = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  const root = toplevel.status === 0 ? (toplevel.stdout ?? '').trim() : '';
  return root.length > 0 ? root : process.cwd();
}

const input = await readInput();
if (!input) process.exit(0);
const launchDirectory = resolveProjectRoot();
crashCapture.setProject(resolveProjectDirectory({ launchDirectory, cwd: input.cwd }));

// Gate-proof bridge: Codex exposes session_id only to this hook, not to the
// record-skill-invocation.ts command it precedes. Stash it in a short-lived,
// per-skill cache so the helper can bind the gate proof to the current session
// (mirrors the Cursor beforeShellExecution bridge). The cache must land at the
// SAME namespace root the helper resolves from, so derive the project root the
// way the helper command does — CLAUDE_PROJECT_DIR, else the git toplevel, else
// cwd — never the raw hook cwd, which can be a subdirectory of the repo.
const proofCommand = parseRecordSkillInvocationCommand(input.tool_input?.command ?? '');
if (proofCommand !== undefined) {
  rememberCodexRunIdentity({
    projectDirectory: resolveProjectRoot(),
    sessionId: input.session_id,
    skillName: proofCommand.skillName,
  });
}

const translatedInputs = translateCodexInputToClaudeInputs(input);
if (translatedInputs.length === 0) process.exit(0);

for (const translated of translatedInputs) {
  const filePath = translated.tool_input.file_path;
  if (!filePath || nodePath.basename(filePath) !== 'ticket.md') continue;
  let content = proposedContent(translated);
  const directClose = classifyDoneTransition({ content }) === 'done';
  if (!directClose && process.env.SAFEWORD_AGENT_RUNTIME !== 'opencode') continue;
  const projectRoot = resolveProjectDirectory({
    launchDirectory,
    editedFile: filePath,
    cwd: translated.cwd,
  });
  const ticketPath = canonicalEditTarget(launchDirectory, filePath, translated.cwd);
  const relativeTicketPath = nodePath.relative(
    canonicalPathForGate(nodePath.join(resolveNamespaceRoot(projectRoot), 'tickets')),
    ticketPath,
  );
  if (nodePath.isAbsolute(relativeTicketPath) || relativeTicketPath.startsWith('..')) continue;
  // Leave invalid edit targets to the shared hook that reports those failures.
  const prior = statSync(ticketPath, { throwIfNoEntry: false })?.isFile()
    ? readFileSync(ticketPath, 'utf8')
    : undefined;
  // Rewriting an already closed ticket is not a new completion.
  if (classifyDoneTransition({ content: prior }) === 'done') continue;
  if (!directClose) {
    // An OpenCode Edit can replace just the status value.
    const { old_string: before, new_string: after } = translated.tool_input;
    if (!before || !after || !prior) continue;
    content = prior.replaceAll(before, () => after);
    if (classifyDoneTransition({ content }) !== 'done') continue;
  }
  const ticketDirectory = nodePath.dirname(ticketPath);
  const ticketType = parseTicketType(content) ?? parseTicketType(prior);
  if (ticketType === 'feature') {
    const verdict = checkFeatureScenarios(projectRoot, ticketDirectory);
    if (!verdict.ok)
      denyDoneTransition(projectRoot, verdict.reason ?? 'Feature scenario evidence is incomplete.');
  }
  // OpenCode has no Stop gate to catch missing proof after the edit.
  if (process.env.SAFEWORD_AGENT_RUNTIME === 'opencode') {
    // Evidence describes the tree before this patch, never its pending edits.
    const root = canonicalPathForGate(projectRoot);
    const pending = translatedInputs.flatMap(({ tool_input, cwd }) =>
      tool_input.file_path
        ? [nodePath.relative(root, canonicalEditTarget(launchDirectory, tool_input.file_path, cwd))]
        : [],
    );
    if (typecheckInputs(projectRoot, pending).length > 0)
      denyDoneTransition(
        projectRoot,
        'Apply the TypeScript edits first, run safeword project verify, then close the ticket separately.',
      );
    const reason = typecheckEvidenceError(projectRoot);
    if (reason) denyDoneTransition(projectRoot, reason);
  }
}

const hookDirectory = nodePath.dirname(fileURLToPath(import.meta.url));
const claudeHookPath = nodePath.join(hookDirectory, '..', 'pre-tool-quality.ts');

// Stop at the first refusal, which refuses the whole patch. Codex lets an edit through
// when this hook runs past its time limit, so checking the rest could undo the refusal.
if (crashCapture.ackToken !== undefined) {
  process.env[CRASH_CAPTURE_ACK_ENV] = crashCapture.ackToken;
}
const results: ReturnType<typeof runClaudeHookAsCodex>[] = [];
for (const translated of translatedInputs) {
  const result = runClaudeHookAsCodex(claudeHookPath, translated);
  results.push(result);
  if (result.status !== 0) break;
  const reason = denialReasonFromHookOutput(result.stdout ?? '');
  if (reason === undefined) continue;
  const codexReason = formatCodexReason(reason);

  if (process.env.SAFEWORD_CODEX_DENY_MODE === EXIT_CODE_DENY_MODE) {
    if (crashCapture.ackToken !== undefined) {
      process.stderr.write(`${formatPolicyDenialAck(crashCapture.ackToken)}\n`);
    }
    console.error(codexReason);
    process.exit(2);
  }

  process.stdout.write(formatCodexReason(result.stdout ?? ''));
  if (result.stderr !== '') process.stderr.write(formatCodexReason(result.stderr ?? ''));
  process.exit(result.status);
}

for (const result of results) {
  writeHookOutput(result);
}

const failedResult = results.find(result => result.status !== 0);

// Same one-step bridge for write-review-stamp.ts (#630): the stamp helper's
// process env has no run identity on Codex, so stash the session id right
// before its command runs. Armed only after the gate allowed the command AND
// ran cleanly (mirroring the Cursor adapter) so neither a denied stamp nor a
// crashed gate leaves a live cache another session could adopt. Separate cache
// from the proof bridge, so a chained `record-skill-invocation &&
// write-review-stamp` feeds both consumers.
if (failedResult === undefined && commandInvokesWriteReviewStamp(input.tool_input?.command ?? '')) {
  rememberCodexReviewStampIdentity({
    projectDirectory: resolveProjectRoot(),
    id: input.session_id,
  });
}

process.exit(failedResult?.status ?? 0);
