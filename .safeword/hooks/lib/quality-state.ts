/**
 * Shared quality gate types and constants.
 * Used by both post-tool-quality.ts (observer) and pre-tool-quality.ts (enforcer).
 */

import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import nodePath from 'node:path';
import process from 'node:process';
import {
  DONE_GATED_TICKET_TYPES,
  getTicketInfo,
  readTicketInfo,
  type TicketDetails,
} from './active-ticket.js';
import {
  canonicalPathForGate,
  hasSafewordProjectMarker,
  resolveNamespaceRoot,
} from './namespace-root.js';
import { reviewGateAppliesToPhase } from './review-ledger.js';
import { getRunStorageKey, resolveRunIdentity, type RunIdentity } from './run-identity.js';
import { withExclusivePathLock } from './path-lock.js';
import { captureGateEscalation } from './self-report.js';

// The OpenCode profile maps this status to a bounded, actionable message.
export const FEATURE_EDIT_DENIED_EXIT_CODE = 4;

export function awaitsIntakeApproval(project: string, ticket: TicketDetails | null): boolean {
  if (
    ticket?.type !== 'feature' ||
    ticket.status !== 'in_progress' ||
    ticket.phase !== 'intake' ||
    !hasSafewordProjectMarker(project)
  )
    return false;
  const config = nodePath.join(project, '.safeword', 'config.json');
  return reviewGateAppliesToPhase(
    existsSync(config) ? readFileSync(config, 'utf8') : undefined,
    'intake',
  );
}

export function safeSessionOperand(value: unknown): value is string {
  return typeof value === 'string' && /^\w[\w.-]*$/u.test(value);
}

export function featureSwitchHint(ticket: string, session: string): string {
  if (![ticket, session].every(safeSessionOperand)) return '';
  return `If the user switches to unrelated work, run safeword ticket pause ${ticket} ${session} in this checkout. Before returning, run safeword ticket resume ${ticket} ${session}.`;
}

/** Uncommitted project LOC at which the agent is first reminded to commit. */
export const LOC_THRESHOLD = 400;
/** Further growth that earns another reminder. */
export const LOC_REMINDER_STEP = 200;
/**
 * Uncommitted project LOC at which edits are blocked. Kept well above the reminder:
 * a block that lands mid-change forces half-finished commits.
 */
export const LOC_LIMIT = 1200;
/** Counter threshold for CLAUDE.md escalation suggestions. */
export const ESCALATION_THRESHOLD = 3;

/**
 * Closing line appended to every hard-block gate message (phase / LOC / done
 * and the artifact prerequisite gates). Gate messages are the densest jargon
 * in the system; `/explain` (a manual-only action skill) translates a blocked
 * gate into plain English, so the pointer rides along with the block itself
 * (ticket ZCYD5P). Plain, no branding.
 */
export const EXPLAIN_HINT = 'Run `/explain` for a plain-English version of this block.';

/**
 * Tooling/meta paths that are not application code.
 * Used by pre-tool (skip blocking) and post-tool (skip LOC counting).
 *
 * Must stay the trailing-slash mirror of `SAFEWORD_IGNORE_DIRS` (src/owned-paths.ts) —
 * the same "safeword owns this directory, it is never the customer's work product"
 * set, enforced by a drift test. The hooks can't import from `src/`, so the list is
 * restated here rather than shared.
 *
 * `.agents/` and `.codex/` were missing until issue #1163: session-auto-upgrade
 * relocating skills out of `.agents/` counted ~3800 deletions of safeword's own
 * churn against the 400-line gate, hard-blocking the agent's next edit over work
 * neither it nor the user authored.
 *
 * Files safeword only MERGES INTO (package.json, eslint.config.mjs, …) are
 * deliberately absent: those are shared with the customer, and excluding them
 * would blind the gate to real work.
 */
export const META_PATHS = [
  '.safeword/',
  '.claude/',
  '.cursor/',
  '.codex/',
  '.agents/',
  '.project/',
  '.safeword-project/',
];

/**
 * Is `filePath` a safeword-owned meta path *within this project*?
 *
 * Match the path RELATIVE to the project root, never a substring of the absolute
 * path. A bare `absolutePath.includes('.claude/')` also matches every file in a
 * checkout that merely LIVES under a directory of that name — safeword's own
 * worktrees sit in `<repo>/.claude/worktrees/<name>/`, which silently disabled
 * EVERY pre-tool gate (phase freeze, test-definitions, LOC) for every file in
 * them. Found reviewing #1163, which widened the blast radius by adding
 * `.codex/` and `.agents/` to the list.
 *
 * A path outside the project resolves to a `..` escape and stays exempt — the
 * gates below reason about project code, and an out-of-tree edit was never
 * theirs to block.
 */
export function isMetaPath(filePath: string, projectDirectory: string): boolean {
  if (filePath.length === 0) return false;
  const relative = nodePath.isAbsolute(filePath)
    ? nodePath.relative(projectDirectory, filePath)
    : filePath;
  if (relative === '..' || relative.startsWith(`..${nodePath.sep}`)) return true;
  const normalized = relative.split(nodePath.sep).join('/');
  return projectMetaPaths(projectDirectory).some(
    meta => normalized.startsWith(meta) || normalized === meta.slice(0, -1),
  );
}

/**
 * META_PATHS plus a configured `paths.projectRoot` (e.g. `knowledge/`) inside
 * the project, in both its configured and its real (symlink-resolved)
 * spelling. A root that is the project itself (`.`) or lies outside it adds
 * nothing — `.` would exempt every file. Shared by the pre-tool exemption and
 * the post-tool LOC count so the two never disagree.
 */
export function projectMetaPaths(projectDirectory: string): readonly string[] {
  const root = resolveNamespaceRoot(projectDirectory);
  const spellings = [
    nodePath.relative(projectDirectory, root),
    nodePath.relative(canonicalPathForGate(projectDirectory), canonicalPathForGate(root)),
  ]
    .filter(
      relative => relative !== '' && !relative.startsWith('..') && !nodePath.isAbsolute(relative),
    )
    .map(relative => `${relative.split(nodePath.sep).join('/')}/`)
    .filter(prefix => !META_PATHS.includes(prefix));
  return [...new Set([...META_PATHS, ...spellings])];
}

export interface FailureEntry {
  pattern: string;
  timestamp: string;
}

export interface QualityState {
  locSinceCommit: number;
  lastCommitHash: string;
  activeTicket: string | null;
  /** Most recently completed ticket, retained after activeTicket auto-clears. */
  recentCompletedTicket?: string;
  /** Source observed at verification, or at closure if this session first sees the close. */
  readinessSource?: { ticketId: string; tree?: string };
  /** Only the next observed commit can complete a pending close. */
  readinessReceiptPending?: boolean;
  /**
   * Tickets this session closed (status edited from not-done to done) whose
   * Stop done gate has not yet passed. PostToolUse clears
   * activeTicket on close, so Stop reads this instead. Stop removes an entry
   * once every done-gate check passes, or once the ticket is no longer a closed
   * task, feature, or epic (reopened, deleted) (#5546).
   */
  doneGateOwedTickets?: string[];
  gate: string | null;
  /** locSinceCommit at the last commit reminder; absent until one is due again. */
  locAtLastReminder?: number;
  recentFailures: FailureEntry[];
  incrementedPatterns: string[];
  /** Patterns that already bounced 2x+ in this session and recorded a local retro rough-edge. */
  escalatedPatterns?: string[];
  /**
   * The BDD phase last surfaced for review. Dedups the per-phase review across
   * the PostToolUse trigger (autonomous-safe) and the Stop backstop, so each
   * phase boundary is reviewed once (ticket SXSCJQ).
   */
  lastReviewedPhase?: string;
  /**
   * Set by PostToolUse on file edits and cleared by Stop after turn-end
   * checks run, so non-edit follow-up turns skip turn-end typecheck advice
   * without scanning large JSONL transcripts.
   */
  editedSinceLastStop?: boolean;
  /** Last Stop's failing projects, for advice only. Never evidence of a passing check. */
  lastTypecheckFailures?: string[];
  /**
   * Fingerprint of the steady-state prompt reminder last emitted for this session.
   * Suppresses repeating unchanged prompt guidance every turn while phase, TDD
   * step, readiness, and failure context stay identical; cleared on compaction.
   */
  lastPromptReminderKey?: string;
}

/**
 * The identity a hook keys this run's quality state by. Codex's adapter marks
 * its child processes with the runtime, so resolve the durable Codex run
 * identity there — session_id, else CODEX_THREAD_ID when Desktop omits it — and
 * PostToolUse and Stop address one state file (#5633). Other adapters keep
 * their raw session_id. `undefined` means the run has no identity at all.
 */
export function resolveQualityStateIdentity(
  input: { session_id?: string },
  env: Record<string, string | undefined> = process.env,
): string | RunIdentity | undefined {
  if (env.SAFEWORD_AGENT_RUNTIME !== 'codex') return input.session_id;
  const identity = resolveRunIdentity(input, { runtime: 'codex', env });
  return identity.sessionKey === null ? undefined : identity;
}

/**
 * Get the per-session state file path.
 */
export function getStateFilePath(
  projectDirectory: string,
  sessionId: string | RunIdentity | undefined,
): string {
  return sessionStatePathForKey(projectDirectory, stateStorageKey(sessionId));
}

export function sessionStatePathForKey(projectDirectory: string, key: string): string {
  return nodePath.join(resolveNamespaceRoot(projectDirectory), `quality-state-${key}.json`);
}

/**
 * The pause note: the only record of which features a conversation paused. It is
 * separate from the state file, so other tickets can take over `activeTicket`.
 */
export function featurePausePath(stateFile: string): string {
  return nodePath.join(
    nodePath.dirname(stateFile),
    nodePath.basename(stateFile).replace(/^quality-state-/u, 'quality-state.pause-'),
  );
}

/** Features paused in this conversation. Earlier releases stored a single ticket ID. */
export function pausedFeatures(stateFiles: readonly string[]): string[] {
  const paused = stateFiles.flatMap(stateFile => {
    try {
      return [JSON.parse(readFileSync(featurePausePath(stateFile), 'utf8'))].flat() as unknown[];
    } catch {
      return [];
    }
  });
  return [...new Set(paused.filter(ticket => typeof ticket === 'string'))];
}

/**
 * Remove a feature from the pause notes that name it, returning the notes that changed.
 * Call it under the session state lock: it rewrites notes another command may be editing.
 */
export function forgetPausedFeature(stateFiles: readonly string[], ticket: string): string[] {
  const notes: string[] = [];
  for (const stateFile of stateFiles) {
    const paused = pausedFeatures([stateFile]);
    if (!paused.includes(ticket)) continue;
    const note = featurePausePath(stateFile);
    const remaining = paused.filter(other => other !== ticket);
    if (remaining.length === 0) rmSync(note, { force: true });
    else writeFileSync(note, JSON.stringify(remaining));
    notes.push(note);
  }
  return notes;
}

function isRunIdentity(value: string | RunIdentity | undefined): value is RunIdentity {
  return typeof value === 'object' && value !== null && 'runtime' in value && 'sessionKey' in value;
}

export function stateStorageKey(sessionId: string | RunIdentity | undefined): string {
  if (isRunIdentity(sessionId)) {
    return getRunStorageKey(sessionId) ?? 'undefined';
  }

  if (sessionId === undefined || sessionId.trim().length === 0) return 'undefined';

  const runtime = process.env.SAFEWORD_AGENT_RUNTIME;
  if (
    runtime === 'codex' ||
    runtime === 'cursor' ||
    runtime === 'grok' ||
    runtime === 'opencode' ||
    runtime === 'antigravity'
  ) {
    const identityInput =
      runtime === 'cursor' || runtime === 'grok'
        ? { conversation_id: sessionId }
        : { session_id: sessionId };
    const identity = resolveRunIdentity(identityInput, { runtime });
    const scopedKey = getRunStorageKey(identity);
    if (scopedKey !== null) return scopedKey;
  }

  // Raw string callers are legacy Claude-shaped hooks. Preserve their write
  // path unless an adapter explicitly set SAFEWORD_AGENT_RUNTIME.
  return sessionId;
}

function legacyStateFilePath(projectDirectory: string, sessionId: string): string {
  return nodePath.join(resolveNamespaceRoot(projectDirectory), `quality-state-${sessionId}.json`);
}

interface SessionStateTargets {
  readonly candidates: readonly string[];
  readonly defaultTarget: string;
  /** Set when every write must land here, whichever candidate was read. */
  readonly writeTarget?: string;
}

function claudeCompatibleSessionKey(
  sessionId: string | RunIdentity | undefined,
): string | undefined {
  if (isRunIdentity(sessionId)) {
    return sessionId.runtime === 'claude' && sessionId.sessionKey
      ? sessionId.sessionKey
      : undefined;
  }
  if (sessionId === undefined || sessionId.trim().length === 0) return undefined;
  const runtime = process.env.SAFEWORD_AGENT_RUNTIME;
  if (runtime === undefined || runtime === '' || runtime === 'claude') {
    return sessionId;
  }
  return undefined;
}

function grokConversationKey(sessionId: string | RunIdentity | undefined): string | undefined {
  if (isRunIdentity(sessionId)) {
    return sessionId.runtime === 'grok' && sessionId.sessionKey ? sessionId.sessionKey : undefined;
  }
  return process.env.SAFEWORD_AGENT_RUNTIME === 'grok' && sessionId?.trim() ? sessionId : undefined;
}

interface StateCandidateSnapshot {
  readonly filePath: string;
  readonly index: number;
  readonly exists: boolean;
  readonly valid: boolean;
  readonly mtimeNs: bigint;
  readonly ctimeNs: bigint;
}

function readParsedPlainState(filePath: string): Partial<QualityState> | undefined {
  if (!existsSync(filePath)) return undefined;
  try {
    const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'));
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Partial<QualityState>)
      : undefined;
  } catch {
    return undefined;
  }
}

function snapshotStateCandidate(filePath: string, index: number): StateCandidateSnapshot {
  try {
    const stats = statSync(filePath, { bigint: true });
    return {
      filePath,
      index,
      exists: true,
      valid: readParsedPlainState(filePath) !== undefined,
      mtimeNs: stats.mtimeNs,
      ctimeNs: stats.ctimeNs,
    };
  } catch {
    return {
      filePath,
      index,
      exists: false,
      valid: false,
      mtimeNs: 0n,
      ctimeNs: 0n,
    };
  }
}

function orderStateCandidates(candidates: readonly string[]): string[] {
  if (candidates.length <= 1) return [...candidates];
  const decorated = candidates.map((filePath, index) => snapshotStateCandidate(filePath, index));
  decorated.sort((left, right) => {
    if (left.valid !== right.valid) return left.valid ? -1 : 1;
    if (left.exists !== right.exists) return left.exists ? -1 : 1;
    if (left.exists && right.exists) {
      if (left.mtimeNs !== right.mtimeNs) return right.mtimeNs > left.mtimeNs ? 1 : -1;
      if (left.ctimeNs !== right.ctimeNs) return right.ctimeNs > left.ctimeNs ? 1 : -1;
    }
    return left.index - right.index;
  });
  return decorated.map(entry => entry.filePath);
}

function resolveSessionStateTargets(
  projectDirectory: string,
  sessionId: string | RunIdentity | undefined,
): SessionStateTargets {
  const claudeKey = claudeCompatibleSessionKey(sessionId);
  if (claudeKey !== undefined) {
    const legacy = legacyStateFilePath(projectDirectory, claudeKey);
    const scoped = sessionStatePathForKey(projectDirectory, `claude-${claudeKey}`);
    const naturalOrder = isRunIdentity(sessionId) ? [scoped, legacy] : [legacy, scoped];
    return {
      candidates: scoped === legacy ? [legacy] : orderStateCandidates(naturalOrder),
      defaultTarget: legacy,
    };
  }
  const primary = getStateFilePath(projectDirectory, sessionId);
  const grokKey = grokConversationKey(sessionId);
  if (grokKey !== undefined) {
    return {
      candidates: [primary, formerCursorStateFilePath(projectDirectory, grokKey)],
      defaultTarget: primary,
      writeTarget: primary,
    };
  }
  return {
    candidates: [primary],
    defaultTarget: primary,
  };
}

/** Where releases before the Grok rename kept this conversation's state. */
function formerCursorStateFilePath(projectDirectory: string, conversationId: string): string {
  return getStateFilePath(
    projectDirectory,
    resolveRunIdentity({ conversation_id: conversationId }, { runtime: 'cursor' }),
  );
}

export function readableStateFilePaths(
  projectDirectory: string,
  sessionId: string | RunIdentity,
): string[] {
  return [...resolveSessionStateTargets(projectDirectory, sessionId).candidates];
}

export function resolveActiveStateFilePath(
  projectDirectory: string,
  sessionId: string | RunIdentity | undefined,
): string {
  const { candidates, defaultTarget } = resolveSessionStateTargets(projectDirectory, sessionId);
  return candidates.find(candidate => existsSync(candidate)) ?? defaultTarget;
}

/**
 * The stored per-session state, including a paused feature binding, or `null` when
 * it is absent or unreadable/unparseable. Gates and reminders use `readSessionState`.
 */
export function readStoredSessionState(
  projectDirectory: string,
  sessionId: string | RunIdentity | undefined,
): QualityState | null {
  if (!sessionId || (typeof sessionId === 'string' && sessionId.trim().length === 0)) return null;
  for (const filePath of readableStateFilePaths(projectDirectory, sessionId)) {
    const state = readParsedPlainState(filePath);
    if (state) return state as QualityState;
  }
  return null;
}

function lockableCanonicalTarget(filePath: string): string {
  const directory = nodePath.dirname(filePath);
  mkdirSync(directory, { recursive: true });
  try {
    return nodePath.join(realpathSync(directory), nodePath.basename(filePath));
  } catch {
    return filePath;
  }
}

function writeJsonAtomically(filePath: string, value: unknown): void {
  const directory = nodePath.dirname(filePath);
  mkdirSync(directory, { recursive: true });
  const temporaryPath = nodePath.join(
    directory,
    `.${nodePath.basename(filePath)}.tmp-${String(process.pid)}-${randomUUID()}`,
  );
  try {
    writeFileSync(temporaryPath, JSON.stringify(value, null, 2));
    renameSync(temporaryPath, filePath);
  } finally {
    try {
      unlinkSync(temporaryPath);
    } catch {
      // Temporary file was already renamed into place or never created.
    }
  }
}

/** Combine pause notes before a duplicate state file goes, so no paused feature is lost. */
function mergePauseNotes(candidates: readonly string[], activeTarget: string): void {
  const duplicates = candidates
    .filter(candidate => candidate !== activeTarget)
    .map(candidate => featurePausePath(candidate))
    .filter(note => existsSync(note));
  if (duplicates.length === 0) return;
  const paused = pausedFeatures([activeTarget, ...candidates]);
  if (paused.length > 0) writeJsonAtomically(featurePausePath(activeTarget), paused);
  for (const note of duplicates) rmSync(note, { force: true });
}

function consolidateClaudeSessionSiblings(
  candidates: readonly string[],
  activeTarget: string,
): void {
  try {
    mergePauseNotes(candidates, activeTarget);
  } catch {
    // Keep the duplicates: readers still check every candidate's pause note.
    return;
  }
  for (const candidate of candidates) {
    if (candidate !== activeTarget) rmSync(candidate, { force: true });
  }
}

/**
 * Run `action` under the lock every writer of this state file takes. Throws when the lock
 * stays busy, so an explicit command never reports a switch that did not happen.
 */
export function withSessionStateLock<T>(stateFile: string, action: () => T): T {
  const outcome = withExclusivePathLock(lockableCanonicalTarget(stateFile), true, () => ({
    value: action(),
  }));
  if (!outcome) throw new Error(`Session state is busy: ${stateFile}. Run the command again.`);
  return outcome.value;
}

function commitSessionState(
  projectDirectory: string,
  sessionId: string | RunIdentity | undefined,
  mutate: (state: Partial<QualityState>) => void,
  allowUndefinedSession = false,
): boolean {
  const hasSession = Boolean(
    sessionId && !(typeof sessionId === 'string' && sessionId.trim().length === 0),
  );
  if (!hasSession && !allowUndefinedSession) {
    return false;
  }
  try {
    const initialTargets: SessionStateTargets = hasSession
      ? resolveSessionStateTargets(projectDirectory, sessionId)
      : {
          candidates: [getStateFilePath(projectDirectory, undefined)],
          defaultTarget: getStateFilePath(projectDirectory, undefined),
        };
    const lockTarget = lockableCanonicalTarget(initialTargets.defaultTarget);
    return (
      withExclusivePathLock(lockTarget, true, () => {
        const { candidates, defaultTarget, writeTarget } = hasSession
          ? resolveSessionStateTargets(projectDirectory, sessionId)
          : initialTargets;
        const source =
          candidates.find(candidate => readParsedPlainState(candidate) !== undefined) ??
          candidates.find(candidate => existsSync(candidate)) ??
          defaultTarget;
        const activeTarget = writeTarget ?? source;
        const state = readParsedPlainState(source) ?? {};
        mutate(state);
        writeJsonAtomically(activeTarget, state);
        // A former Cursor-keyed file stays readable; only Claude duplicates merge.
        if (writeTarget === undefined) {
          consolidateClaudeSessionSiblings(candidates, activeTarget);
        }
        return true;
      }) === true
    );
  } catch {
    return false;
  }
}

export function saveLockedSessionState(
  projectDirectory: string,
  sessionId: string | RunIdentity | undefined,
  mutate: (state: Partial<QualityState>) => void,
): boolean {
  return commitSessionState(projectDirectory, sessionId, mutate, true);
}

/**
 * Read the per-session quality state with a paused feature hidden, or `null` when it
 * is absent or unreadable/unparseable. Centralizes the read+parse+tolerate-failure
 * idiom the quality hooks share; read-modify-write callers still own their write.
 */
export function readSessionState(
  projectDirectory: string,
  sessionId: string | RunIdentity | undefined,
): QualityState | null {
  const state = readStoredSessionState(projectDirectory, sessionId);
  if (!sessionId || !state?.activeTicket) return state;
  const paused = pausedFeatures(readableStateFilePaths(projectDirectory, sessionId));
  return paused.includes(state.activeTicket) ? { ...state, activeTicket: null } : state;
}

/**
 * Read-modify-write this run's state file, best effort. The state is Partial:
 * the file may be absent (fresh session) or predate a field, and a torn or
 * user-edited file recovers to an empty root rather than crashing the hook.
 */
export function updateSessionState(
  projectDirectory: string,
  sessionId: string | RunIdentity | undefined,
  mutate: (state: Partial<QualityState>) => void,
): void {
  commitSessionState(projectDirectory, sessionId, mutate);
}

/** A done gate this run owes for a ticket it closed by an edit (#5546). */
export interface OwedDoneGate {
  ticketId: string;
  type: string;
  folder: string;
  /** Other closes still owed after this one; each gets its own Stop. */
  later: string[];
}

/**
 * The first owed done gate that still describes a closed build ticket or epic.
 * PostToolUse cleared the run's activeTicket on close, so Stop finds the ticket
 * here. Entries that no longer qualify (reopened, deleted, a patch) are settled
 * so they cannot shadow the run's real binding. Shared by stop-quality.ts and
 * the Codex Stop adapter so both honor one contract.
 */
export function nextOwedDoneGate(
  projectDirectory: string,
  sessionId: string | RunIdentity | undefined,
  owedTickets: string[] | undefined,
): OwedDoneGate | { blockReason: string } | undefined {
  const owed = owedTickets ?? [];
  for (const [index, ticketId] of owed.entries()) {
    let ticket: TicketDetails;
    try {
      ticket = readTicketInfo(projectDirectory, ticketId);
    } catch (error) {
      return {
        blockReason: `Done gate for ${ticketId}: cannot read ticket details (${error instanceof Error ? error.message : String(error)}). Restore the ticket, then stop again.`,
      };
    }
    const { status, type, folder } = ticket;
    if (status === 'done' && type && DONE_GATED_TICKET_TYPES.has(type) && folder) {
      return { ticketId, type, folder, later: owed.slice(index + 1) };
    }
    settleOwedDoneGate(projectDirectory, sessionId, ticketId);
  }
  return undefined;
}

export function rememberTypecheckFailures(
  projectDirectory: string,
  identity: RunIdentity,
  previous: string[] | undefined,
  failures: string[],
): void {
  if (identity.sessionKey === null || (!failures.length && !previous)) return;
  updateSessionState(projectDirectory, identity, state => {
    if (failures.length) state.lastTypecheckFailures = failures;
    else delete state.lastTypecheckFailures;
  });
}

/** Settle an owed done gate: it passed every check, or no longer applies. */
export function settleOwedDoneGate(
  projectDirectory: string,
  sessionId: string | RunIdentity | undefined,
  ticketId: string,
): void {
  updateSessionState(projectDirectory, sessionId, state => {
    state.doneGateOwedTickets = state.doneGateOwedTickets?.filter(id => id !== ticketId);
  });
}

/** Continuation after one owed gate passes while others closed this run remain. */
export function laterOwedDoneGatesMessage(gate: OwedDoneGate): string {
  return `Done gate passed for ${gate.ticketId}. Ticket(s) ${gate.later.join(', ')} were also closed this session and still need their done gate — stop again to run it.`;
}

export function readSessionActiveTicket(
  projectDirectory: string,
  sessionId: string | RunIdentity | undefined,
): TicketDetails | null {
  const state = readSessionState(projectDirectory, sessionId);
  const activeTicket = state?.activeTicket;
  return activeTicket ? getTicketInfo(projectDirectory, activeTicket) : null;
}

/** Counter file for cross-session failure pattern tracking. */
export function getCounterFilePath(projectDirectory: string): string {
  return nodePath.join(resolveNamespaceRoot(projectDirectory), 'failure-counts.json');
}

export interface CounterEntry {
  count: number;
  lastSeen: string;
}

/** Read the counter file. Returns empty object if missing or corrupted. */
export function readCounters(projectDirectory: string): Record<string, CounterEntry> {
  const filePath = getCounterFilePath(projectDirectory);
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return {};
  }
}

/** Write the counter file. */
export function writeCounters(
  projectDirectory: string,
  counters: Record<string, CounterEntry>,
): void {
  const counterTarget = lockableCanonicalTarget(getCounterFilePath(projectDirectory));
  withExclusivePathLock(counterTarget, true, () => {
    writeJsonAtomically(counterTarget, counters);
  });
}

function incrementPersistentCounter(projectDirectory: string, pattern: string): void {
  try {
    const counterTarget = lockableCanonicalTarget(getCounterFilePath(projectDirectory));
    withExclusivePathLock(counterTarget, true, () => {
      const counters = readCounters(projectDirectory);
      const existing = counters[pattern];
      const count =
        typeof existing?.count === 'number' && Number.isFinite(existing.count) ? existing.count : 0;
      counters[pattern] = {
        count: count + 1,
        lastSeen: new Date().toISOString().slice(0, 10),
      };
      writeJsonAtomically(counterTarget, counters);
    });
  } catch {
    // Best effort — counter persistence must not crash hooks.
  }
}

/**
 * Record a structural failure: append to session state + increment counter.
 * Per-session dedup: each pattern increments the counter at most once per session.
 */
export function recordFailure(
  projectDirectory: string,
  sessionId: string | RunIdentity | undefined,
  pattern: string,
): void {
  let shouldIncrementCounter = false;
  let shouldCaptureEscalation = false;

  const committed = commitSessionState(projectDirectory, sessionId, state => {
    const failures = Array.isArray(state.recentFailures) ? state.recentFailures : [];
    // Per-pattern dedup: keep entries for other patterns, then append this
    // one with a fresh timestamp. Bounds the array by distinct pattern
    // count instead of letting it grow with repeats, and keeps the array
    // ordered by last-occurrence so `failures[last]` is the most-recent
    // pattern (prompt-questions relies on this). Ticket 8CMXNG.
    const updated = failures.filter(f => f?.pattern !== pattern);
    updated.push({ pattern, timestamp: new Date().toISOString() });
    state.recentFailures = updated;

    // Per-session dedup for persistent cross-session counter (prompt-questions CLAUDE.md hint).
    // Local retro rough-edge capture fires on 2x+ bounces within the same session (once per
    // session/pattern episode) so single blocks across separate sessions are never misreported
    // as a repeated in-session bounce.
    const incremented = Array.isArray(state.incrementedPatterns)
      ? [...state.incrementedPatterns]
      : [];
    if (!incremented.includes(pattern)) {
      incremented.push(pattern);
      shouldIncrementCounter = true;
    } else {
      const escalated = Array.isArray(state.escalatedPatterns) ? [...state.escalatedPatterns] : [];
      if (!escalated.includes(pattern)) {
        escalated.push(pattern);
        state.escalatedPatterns = escalated;
        shouldCaptureEscalation = true;
      }
    }
    state.incrementedPatterns = incremented;
  });

  if (!committed) return;
  if (shouldIncrementCounter) {
    incrementPersistentCounter(projectDirectory, pattern);
  }
  if (shouldCaptureEscalation) {
    const escalationKey = isRunIdentity(sessionId)
      ? (getRunStorageKey(sessionId) ?? undefined)
      : sessionId;
    captureGateEscalation(projectDirectory, escalationKey, pattern);
  }
}
