#!/usr/bin/env bun
// Safeword: Codex Stop adapter for turn-end work.
//
// Runs owed done gates across the active worktree and linked worktrees (#5546,
// #5633), verifies architecture-review gates, and emits done-phase architecture
// drift advisories. No-op and fail-open paths return valid JSON `{}`.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import nodePath from 'node:path';
import process from 'node:process';

import { getActiveTicket } from '../lib/active-ticket.ts';
import { architectureDocumentNudgeForProject } from '../lib/architecture-document-nudge.ts';
import { architectureReviewReason } from '../lib/architecture-review-gate.ts';
import { evaluateDoneEvidence, evaluateSessionDoneEvidence } from '../lib/done-gate.ts';
import { updateTicketStatus } from '../lib/hierarchy.ts';
import {
  canonicalPathForGate,
  hasSafewordProjectMarker,
  resolveNamespaceRoot,
} from '../lib/namespace-root.ts';
import {
  laterOwedDoneGatesMessage,
  nextOwedDoneGate,
  readSessionActiveTicket,
  readSessionState,
  rememberTypecheckFailures,
  recordFailure,
  settleOwedDoneGate,
  updateSessionState,
} from '../lib/quality-state.ts';
import { changedFilesSinceHead, evaluateImplementStopTypecheck } from '../lib/typecheck-gate.ts';
import { resolveRunIdentity, type RunIdentity } from '../lib/run-identity.ts';
import { installCrashCapture } from '../lib/self-report.ts';

const crashCapture = installCrashCapture(
  'codex-stop',
  undefined,
  process.env.SAFEWORD_AGENT_RUNTIME === 'opencode' ? 'opencode' : 'codex',
);

declare const Bun: { stdin: { json(): Promise<CodexStopInput> } };

interface CodexStopInput {
  session_id?: string;
  turn_id?: string;
  scenario_request_presented?: boolean;
  cwd?: string;
  stop_hook_active?: boolean;
}

const SILENT = '{}';

function isDonePhaseWork(projectDirectory: string, input: CodexStopInput): boolean {
  const runIdentity = resolveRunIdentity(input, { runtime: 'codex' });
  const ticket = readSessionActiveTicket(projectDirectory, runIdentity);
  if (ticket) {
    return ticket.status === 'in_progress' && ticket.phase === 'done';
  }
  return getActiveTicket(projectDirectory).phase === 'done';
}

function architectureNudge(projectDirectory: string, input: CodexStopInput): string | null {
  if (!isDonePhaseWork(projectDirectory, input)) return null;
  return architectureDocumentNudgeForProject(projectDirectory);
}

function runOwedDoneGate(projectDirectory: string, runIdentity: RunIdentity): string | undefined {
  if (runIdentity.sessionKey === null) return undefined;
  const owed = readSessionState(projectDirectory, runIdentity)?.doneGateOwedTickets;
  const gate = nextOwedDoneGate(projectDirectory, runIdentity, owed);
  if (!gate) return undefined;
  if ('blockReason' in gate) {
    recordFailure(projectDirectory, runIdentity, 'done-gate-tests-failed');
    return gate.blockReason;
  }

  let verdict: ReturnType<typeof evaluateDoneEvidence>;
  try {
    verdict = evaluateDoneEvidence({
      projectDir: projectDirectory,
      ticketDir: nodePath.join(resolveNamespaceRoot(projectDirectory), 'tickets', gate.folder),
      ticketType: gate.type,
    });
  } catch (error) {
    recordFailure(projectDirectory, runIdentity, 'done-gate-tests-failed');
    return `Done gate for ${gate.ticketId}: its evidence could not be read (${error instanceof Error ? error.message : String(error)}). Fix the ticket folder, then stop again.`;
  }
  if (!verdict.ok) {
    recordFailure(projectDirectory, runIdentity, 'done-gate-tests-failed');
    return `Done gate for ${gate.ticketId}: ${verdict.reason ?? 'Done evidence could not be verified.'}`;
  }
  settleOwedDoneGate(projectDirectory, runIdentity, gate.ticketId);
  return gate.later.length > 0 ? laterOwedDoneGatesMessage(gate) : undefined;
}

function runLinkedWorktreeDoneGates(
  projectDirectory: string,
  identity: RunIdentity,
): string | undefined {
  const result = spawnSync('git', ['worktree', 'list', '--porcelain', '-z'], {
    cwd: projectDirectory,
    encoding: 'utf8',
    timeout: 5000,
  });
  if (result.status !== 0) return undefined;
  const current = canonicalPathForGate(projectDirectory);
  for (const record of result.stdout.split('\0\0')) {
    const [header, ...fields] = record.split('\0');
    if (!header?.startsWith('worktree ') || !fields.some(field => field.startsWith('HEAD ')))
      continue;
    const directory = header.slice('worktree '.length);
    if (canonicalPathForGate(directory) === current || !hasSafewordProjectMarker(directory))
      continue;
    const reason = runOwedDoneGate(directory, identity);
    if (reason) return `Verification in ${directory}: ${reason}`;
  }
  return undefined;
}

interface DoneTransitionResult {
  completed: boolean;
  blockReason?: string;
  architectureAdvisory: string | null;
}

function completeSessionDoneTicket(
  projectDirectory: string,
  input: CodexStopInput,
): DoneTransitionResult {
  const runIdentity = resolveRunIdentity(input, { runtime: 'codex' });
  const completion = evaluateSessionDoneEvidence(projectDirectory, runIdentity);
  if (!completion) {
    return { completed: false, architectureAdvisory: null };
  }

  const architectureAdvisory = architectureNudge(projectDirectory, input);
  const verdict = completion.verdict;
  if (!verdict.ok) {
    return {
      completed: false,
      blockReason: verdict.reason ?? 'Done evidence could not be verified.',
      architectureAdvisory: null,
    };
  }

  updateTicketStatus(completion.ticketDir, 'done', 'done');
  return { completed: true, architectureAdvisory };
}

async function main(): Promise<string> {
  let input: CodexStopInput;
  try {
    input = await Bun.stdin.json();
  } catch {
    return SILENT;
  }

  const continuation = input.stop_hook_active === true;
  const projectDirectory = input.cwd ?? process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
  if (!existsSync(`${projectDirectory}/.safeword`)) return SILENT;
  crashCapture.setProject(projectDirectory);

  const runIdentity = resolveRunIdentity(input, { runtime: 'codex' });
  const session =
    runIdentity.sessionKey === null ? null : readSessionState(projectDirectory, runIdentity);
  const hadTurnEdit = session?.editedSinceLastStop === true;
  if (hadTurnEdit) {
    updateSessionState(projectDirectory, runIdentity, state => {
      delete state.editedSinceLastStop;
    });
  }
  const localReason = runOwedDoneGate(projectDirectory, runIdentity);
  if (localReason) return JSON.stringify({ decision: 'block', reason: localReason });
  if (runIdentity.sessionKey !== null) {
    const reason = runLinkedWorktreeDoneGates(projectDirectory, runIdentity);
    if (reason) return JSON.stringify({ decision: 'block', reason });
  }

  if (continuation) return SILENT;

  const identity = resolveRunIdentity(input, { runtime: 'codex' });
  const ticket =
    identity.sessionKey === null ? null : readSessionActiveTicket(projectDirectory, identity);
  if (ticket) {
    const reason = architectureReviewReason(projectDirectory, ticket);
    if (reason) return JSON.stringify({ decision: 'block', reason });
  }

  const completion = completeSessionDoneTicket(projectDirectory, input);
  if (completion.blockReason) {
    recordFailure(projectDirectory, runIdentity, 'done-gate-tests-failed');
    return JSON.stringify({ decision: 'block', reason: completion.blockReason });
  }

  if (hadTurnEdit) {
    const typecheckAdvice = evaluateImplementStopTypecheck({
      projectDirectory,
      changedFiles: changedFilesSinceHead(projectDirectory),
      phase: ticket?.phase,
      previousFailures: session.lastTypecheckFailures,
    });
    rememberTypecheckFailures(
      projectDirectory,
      runIdentity,
      session.lastTypecheckFailures,
      typecheckAdvice.failureKeys,
    );
    if (typecheckAdvice.advice !== null) {
      return JSON.stringify({
        decision: 'block',
        reason: `TypeScript errors reported by the configs covering your changes — advisory, not a block (fix now, or stop and address later). Some may sit in files you did not touch. The done gate still requires a clean typecheck.\n\n${typecheckAdvice.advice}`,
      });
    }
  }

  // A successful completion uses the advisory captured before status changed;
  // unbound/noneligible sessions keep the adapter's existing advisory fallback.
  const reason = completion.completed
    ? completion.architectureAdvisory
    : architectureNudge(projectDirectory, input);
  if (reason) return JSON.stringify({ decision: 'block', reason });

  return SILENT;
}

let output: string;
try {
  output = await main();
} catch (error) {
  crashCapture.capture(error);
  output = SILENT;
}
process.stdout.write(`${output}\n`);
process.exit(0);
