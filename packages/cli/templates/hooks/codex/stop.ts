#!/usr/bin/env bun
// Safeword: Codex Stop adapter for turn-end work.
//
// Runs owed done gates across the active worktree and linked worktrees (#5546,
// #5633), verifies architecture-review gates, and emits done-phase architecture
// drift advisories. No-op and fail-open paths return valid JSON `{}`.

import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync } from 'node:fs';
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
  evidenceSnapshot,
  nextOwedDoneGate,
  readSessionActiveTicket,
  readSessionState,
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
  const gate = nextOwedDoneGate(projectDirectory, runIdentity);
  if (!gate) return undefined;
  if ('blockReason' in gate) {
    recordFailure(projectDirectory, runIdentity, 'done-gate-tests-failed');
    return gate.blockReason;
  }

  let verdict: ReturnType<typeof evaluateDoneEvidence>;
  try {
    if (gate.finish) {
      const reason = architectureReviewReason(projectDirectory, { ...gate, phase: 'done' });
      if (reason) return reason;
    }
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
  return settleOwedDoneGate(projectDirectory, runIdentity, gate);
}

function runLinkedWorktreeDoneGates(
  projectDirectory: string,
  identity: RunIdentity,
): string | undefined {
  const list = (...flags: string[]) =>
    spawnSync('git', ['worktree', 'list', '--porcelain', ...flags], {
      cwd: projectDirectory,
      encoding: 'utf8',
      timeout: 5000,
    });
  const preferred = list('-z');
  // Git versions without -z report a usage error. Keep timeouts and I/O errors visible.
  const legacy = preferred.status === 129;
  const result = legacy ? list() : preferred;
  if (result.status !== 0) {
    // Outside a repository there cannot be a sibling. Inside one, a timeout
    // or unsupported Git option tells us nothing about outstanding checks.
    let directory = nodePath.resolve(projectDirectory);
    for (;;) {
      const metadata = nodePath.join(directory, '.git');
      // A config-only directory is not a repository. Linked checkouts use a .git file.
      if (
        existsSync(nodePath.join(metadata, 'HEAD')) ||
        existsSync(nodePath.join(metadata, 'worktrees')) ||
        lstatSync(metadata, { throwIfNoEntry: false })?.isFile()
      )
        break;
      const parent = nodePath.dirname(directory);
      if (parent === directory) return undefined;
      directory = parent;
    }
    return `Cannot check linked worktrees in ${projectDirectory}. Fix Git so git worktree list --porcelain succeeds, then stop again.`;
  }
  const current = canonicalPathForGate(projectDirectory);
  const separator = legacy ? '\n' : '\0';
  for (const record of result.stdout.split(separator.repeat(2))) {
    const [header, ...fields] = record.split(separator);
    if (
      legacy &&
      header?.startsWith('worktree ') &&
      !fields[0]?.startsWith('HEAD ') &&
      fields[0] !== 'bare'
    ) {
      return 'Cannot read a worktree path with this Git version. Update Git and stop again.';
    }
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
  folder?: string,
): DoneTransitionResult {
  const runIdentity = resolveRunIdentity(input, { runtime: 'codex' });
  const before = folder ? evidenceSnapshot(projectDirectory, folder) : undefined;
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

  if (
    !folder ||
    nodePath.basename(completion.ticketDir) !== folder ||
    before !== evidenceSnapshot(projectDirectory, folder)
  ) {
    return {
      completed: false,
      architectureAdvisory: null,
      blockReason:
        'The ticket or its evidence changed during verification. Check the current files and stop again.',
    };
  }
  updateTicketStatus(completion.ticketDir, 'done', 'done');
  return { completed: true, architectureAdvisory };
}

async function main(): Promise<string> {
  let input: CodexStopInput;
  try {
    input = (await Bun.stdin.json()) as CodexStopInput;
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
  // Settlement changes the status before the advisory is eligible to run.
  const finishing =
    !continuation &&
    Array.isArray(session?.doneGateOwedTickets) &&
    session.activeTicket &&
    session.doneGateOwedTickets.includes(session.activeTicket) &&
    isDonePhaseWork(projectDirectory, input);
  const localReason = runOwedDoneGate(projectDirectory, runIdentity);
  if (localReason) return JSON.stringify({ decision: 'block', reason: localReason });
  if (runIdentity.sessionKey !== null) {
    const reason = runLinkedWorktreeDoneGates(projectDirectory, runIdentity);
    if (reason) return JSON.stringify({ decision: 'block', reason });
  }

  if (continuation) return SILENT;

  const ticket =
    runIdentity.sessionKey === null ? null : readSessionActiveTicket(projectDirectory, runIdentity);
  let completion: DoneTransitionResult;
  try {
    if (ticket) {
      const reason = architectureReviewReason(projectDirectory, ticket);
      if (reason) return JSON.stringify({ decision: 'block', reason });
    }
    completion = completeSessionDoneTicket(
      projectDirectory,
      input,
      ticket?.phase === 'done' && ticket.status === 'in_progress' ? ticket.folder : undefined,
    );
  } catch (error) {
    return JSON.stringify({
      decision: 'block',
      reason: `Cannot verify ${ticket?.folder ?? 'the session ticket'} (${String(error)}). Restore its evidence and stop again.`,
    });
  }
  if (completion.blockReason) {
    recordFailure(projectDirectory, runIdentity, 'done-gate-tests-failed');
    return JSON.stringify({ decision: 'block', reason: completion.blockReason });
  }

  if (hadTurnEdit) {
    updateSessionState(projectDirectory, runIdentity, state => {
      delete state.editedSinceLastStop;
    });
    const typecheckAdvice = evaluateImplementStopTypecheck({
      projectDirectory,
      changedFiles: changedFilesSinceHead(projectDirectory),
      phase: ticket?.phase,
    });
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
    : finishing
      ? architectureDocumentNudgeForProject(projectDirectory)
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
