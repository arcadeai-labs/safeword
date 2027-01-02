#!/usr/bin/env bun
// Safeword: Codex Stop adapter for turn-end work.
//
// Stop also runs the done gate a ticket owes after this run closed it by edit
// (#5633), before the behaviors below and even on a continuation Stop.
//
// Three behaviors share one Stop hook:
//   1. Architecture-drift advisory: may emit a Codex continuation
//      (`decision:"block"`) during done-phase work.
//   2. Retro extraction: runs synchronously and invisibly for substantial Codex
//      sessions; any unfiled drafts surface later through UserPromptSubmit.
//   3. Retro FILING gate (#628/GH628F): when extraction (this stop or an earlier
//      one) left unfiled drafts spooled, emit the sanctioned continuation that
//      invokes the packaged safeword:retro-filer skill — extraction itself stays
//      invisible (CDX602); only the rare, attempt-capped filing dispatch may
//      block a stop. The architecture advisory keeps precedence; filing retries
//      at the next stop.
//
// No-op and fail-open paths return valid JSON `{}` so Codex sees no continuation.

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
  settleOwedDoneGate,
  updateSessionState,
} from '../lib/quality-state.ts';
import { changedFilesSinceHead, evaluateImplementStopTypecheck } from '../lib/typecheck-gate.ts';
import { recordRetroDebugEvent } from '../lib/retro-debug.ts';
import { decideRetroFilingGate, formatCodexFilingDispatch } from '../lib/retro-filing-gate.ts';
import { RETRO_CHILD_ENV, retroChildArgs } from '../lib/retro-extract.ts';
import { resolveRunIdentity, type RunIdentity } from '../lib/run-identity.ts';
import { safewordCli } from '../lib/safeword-cli.ts';
import { installCrashCapture, readSelfReportConfig } from '../lib/self-report.ts';
import {
  countCompletedToolUsesCodex,
  countToolUsesCodex,
  decideRetroRun,
  type OffsetState,
  resolveCodexSessionId,
  type RetroTriggerInput,
  writeOffsetState,
} from '../lib/retro-trigger.ts';

installCrashCapture('codex-stop', undefined, 'codex');

interface CodexStopInput extends RetroTriggerInput {
  scenario_request_presented?: boolean;
  cwd?: string;
  stop_hook_active?: boolean;
}

// Codex Stop requires valid JSON output; `{}` is the valid "no continuation" response.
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

/**
 * Run the done gate a ticket owes after this run closed it by an edit — the
 * contract stop-quality.ts honors (#5546). The entry settles only once every
 * check passes, so a failed gate reruns on the next Stop. Returns the block
 * reason, if any.
 */
function runOwedDoneGate(projectDirectory: string, runIdentity: RunIdentity): string | undefined {
  if (runIdentity.sessionKey === null) return undefined;
  const gate = nextOwedDoneGate(projectDirectory, runIdentity);
  if (!gate) return undefined;
  if ('blockReason' in gate) return gate.blockReason;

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
    // Unreadable evidence must keep the gate owed, never fall through to the
    // adapter's fail-open catch.
    return `Done gate for ${gate.ticketId}: its evidence could not be read (${error instanceof Error ? error.message : String(error)}). Fix the ticket folder, then stop again.`;
  }
  if (!verdict.ok) {
    return `Done gate for ${gate.ticketId}: ${verdict.reason ?? 'Done evidence could not be verified.'}`;
  }
  return settleOwedDoneGate(projectDirectory, runIdentity, gate);
}

// A session may return to the primary checkout after closing a linked ticket.
// Git supplies the sibling roots even if a later edit changed the session pointer.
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
  /** A failed shared evidence verdict that must take response precedence. */
  blockReason?: string;
  /** Captured before the ticket moves out of the advisory's done-phase predicate. */
  architectureAdvisory: string | null;
}

/**
 * Complete only the ticket explicitly bound to this Codex session. The
 * architecture advisory keeps its separate global fallback below; using it here
 * would let an unbound session close another builder's most-recent ticket.
 */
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

  // The advisory is eligible only while the ticket is still in_progress/done.
  // Cache it now, then discard it if evidence fails rather than letting an
  // advisory obscure the remediation the builder must act on.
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

/**
 * The command that runs the extraction CLI, from the shared Safeword CLI lookup;
 * the spawned CLI then launches `codex exec` through the shared auto-extract
 * boundary. Undefined when the project has no CLI to run.
 */
function resolveExtractCommand(
  projectDirectory: string,
  decision: { transcriptPath: string; windowStart: number; sessionId: string },
): [string, string[]] | undefined {
  const cli = safewordCli(projectDirectory);
  return cli === undefined ? undefined : [cli.command, [...cli.args, ...retroChildArgs(decision)]];
}

function argvShape(args: readonly string[]): string[] {
  return args.map(arg => (arg === 'retro' || arg.startsWith('--') ? arg : '<value>'));
}

function runRetroExtraction(projectDirectory: string, input: CodexStopInput): void {
  if (!readSelfReportConfig(projectDirectory).surface) {
    recordRetroDebugEvent({
      event: 'codex_stop_retro_decision',
      outcome: 'skip',
      reason: 'surface_disabled',
    });
    return;
  }

  let pendingOffsetState:
    { sessionId: string; state: OffsetState; baseDirectory: string | undefined } | undefined;
  const decision = decideRetroRun(input, {
    env: process.env,
    countCompletedToolUses: countCompletedToolUsesCodex,
    countToolUses: countToolUsesCodex,
    resolveSessionId: resolveCodexSessionId,
    onDecision: trace => {
      recordRetroDebugEvent({ event: 'codex_stop_retro_decision', ...trace });
    },
    writeOffsetState: (sessionId, state, baseDirectory) => {
      pendingOffsetState = { sessionId, state, baseDirectory };
    },
  });
  if (!decision) return;

  const extract = resolveExtractCommand(projectDirectory, decision);
  if (extract === undefined) return;
  const [command, args] = extract;
  const startedAt = Date.now();
  const result = spawnSync(command, args, {
    cwd: projectDirectory,
    env: {
      ...process.env,
      SAFEWORD_RETRO_AGENT: 'codex',
      [RETRO_CHILD_ENV]: '1',
    },
    stdio: 'ignore',
    timeout: 600_000,
  });
  const error = result.error as (Error & { code?: string }) | undefined;
  const offsetState = pendingOffsetState;
  const ok = result.status === 0 && !result.error && offsetState !== undefined;
  recordRetroDebugEvent({
    event: 'codex_stop_child_exit',
    command: nodePath.basename(command),
    argvShape: argvShape(args),
    status: result.status,
    signal: result.signal,
    errorName: error?.name,
    errorCode: error?.code,
    elapsedMs: Date.now() - startedAt,
    timedOut: error?.code === 'ETIMEDOUT',
    pendingOffsetState: pendingOffsetState !== undefined,
    ok,
  });
  if (!ok || !offsetState) return;

  try {
    writeOffsetState(offsetState.sessionId, offsetState.state, offsetState.baseDirectory);
    recordRetroDebugEvent({
      event: 'codex_stop_offset_write',
      sessionId: offsetState.sessionId,
      ok: true,
    });
  } catch {
    recordRetroDebugEvent({
      event: 'codex_stop_offset_write',
      sessionId: offsetState.sessionId,
      ok: false,
    });
    // A state-write failure must not make Stop visible or blocking.
  }
}

async function main(): Promise<string> {
  let input: CodexStopInput;
  try {
    input = (await Bun.stdin.json()) as CodexStopInput;
  } catch {
    return SILENT; // malformed stdin / no stdin -> fail open with valid JSON
  }

  const continuation = input.stop_hook_active === true;
  const projectDirectory = input.cwd ?? process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
  if (!existsSync(`${projectDirectory}/.safeword`)) return SILENT;

  // An owed done gate is a hard gate, like stop-quality.ts's: the continuation
  // loop guard must not let a failed gate, or a later owed one, slip through.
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

  // Everything below is advisory; a continuation Stop stays silent.
  if (continuation) return SILENT;
  runRetroExtraction(projectDirectory, input);

  // The guard uses only this session's ticket, never the advisory's global
  // fallback. Verify is independent of done evidence; neither may mutate first.
  const identity = resolveRunIdentity(input, { runtime: 'codex' });
  const ticket =
    identity.sessionKey === null ? null : readSessionActiveTicket(projectDirectory, identity);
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

  // Filing gate (#628): extraction above is synchronous, so drafts it spooled are
  // already on disk — the same stop can dispatch the filer. Yields to the
  // architecture advisory (one continuation per stop); the gate's attempt budget
  // lets it retry at the next stop.
  // The gate reads selfReport config itself (GH644A): capture gates the
  // tripwire, file gates the dispatch — evaluate unconditionally.
  if (input.scenario_request_presented) return SILENT;
  const sessionId = resolveCodexSessionId(input, process.env);
  const dispatch = sessionId
    ? decideRetroFilingGate(projectDirectory, sessionId, {
        formatDispatch: formatCodexFilingDispatch,
      })
    : undefined;
  recordRetroDebugEvent({
    event: 'codex_stop_filing_gate',
    sessionId,
    dispatch: dispatch !== undefined,
  });
  if (dispatch) return JSON.stringify({ decision: 'block', reason: dispatch });

  return SILENT;
}

let output: string;
try {
  output = await main();
} catch {
  output = SILENT; // self-observation must never break the Codex turn
}
process.stdout.write(`${output}\n`);
process.exit(0);
