/**
 * Shared quality gate types and constants.
 * Used by both post-tool-quality.ts (observer) and pre-tool-quality.ts (enforcer).
 */

import { randomUUID } from 'node:crypto';
import {
  accessSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  rmdirSync,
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
import { updateTicketStatus } from './hierarchy.js';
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
  /** True until the verified close commit receives an exact-HEAD receipt. */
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

function writeJsonAtomically(filePath: string, value: unknown, mode = 0o600): void {
  const directory = nodePath.dirname(filePath);
  mkdirSync(directory, { recursive: true });
  const temporaryPath = nodePath.join(
    directory,
    `.${nodePath.basename(filePath)}.tmp-${String(process.pid)}-${randomUUID()}`,
  );
  try {
    writeFileSync(temporaryPath, JSON.stringify(value, null, 2), { mode, flag: 'wx' });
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
    // Readers check both pause paths even without a state file. Keeping the old
    // state too would restore a just-verified ticket on the next read.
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

type Session = string | RunIdentity;
type State = Partial<QualityState>;

function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT';
}

export class SessionReadError extends Error {}

export function checkedState(files: readonly string[]): State {
  for (const file of files) {
    let state: State;
    try {
      state = JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      if (missing(error)) continue;
      throw new SessionReadError(`Cannot read ${file}`, { cause: error });
    }
    if (!state || typeof state !== 'object' || Array.isArray(state))
      throw new SessionReadError(`Expected a session object in ${file}`);
    const owed = state.doneGateOwedTickets;
    if (owed !== undefined && (!Array.isArray(owed) || !owed.every(safeSessionOperand))) {
      throw new SessionReadError(`Invalid doneGateOwedTickets in ${file}`);
    }
    return state;
  }
  return {};
}

// Claude may keep both a raw and a scoped file. Consolidating the newer file must
// not discard an outstanding check that only the other writer recorded.
function sessionSnapshot(
  { candidates, defaultTarget, writeTarget }: SessionStateTargets,
  mode: 'required' | 'advisory' = 'required',
) {
  const source = candidates.find(file => existsSync(file)) ?? defaultTarget;
  const state = checkedState([source]);
  let consolidate = !writeTarget;
  if (consolidate) {
    for (const file of candidates) {
      if (file === source) continue;
      try {
        for (const id of checkedState([file]).doneGateOwedTickets ?? []) appendClose(state, id);
      } catch (error) {
        if (mode === 'required') throw error;
        // Counters can still use the good file. Leave its sibling intact for Stop to report.
        consolidate = false;
      }
    }
  }
  return { state, target: writeTarget ?? source, consolidate };
}

/** Keep one lock for all writers. Only advisory callers may ignore a failed save. */
export function saveLockedSessionState<T>(
  project: string,
  session: Session | undefined,
  mutate: (state: State) => T,
  mode: 'required' | 'advisory' = 'required',
): T {
  const lock = resolveSessionStateTargets(project, session).defaultTarget;
  return withSessionStateLock(lock, () => {
    const targets = resolveSessionStateTargets(project, session);
    const { state, target, consolidate } = sessionSnapshot(targets, mode);
    // A rename alone would silently replace a read-only file.
    const current = lstatSync(target, { throwIfNoEntry: false });
    if (current) {
      if (!current.isFile()) throw new Error(`Expected a regular file at ${target}`);
      accessSync(target, constants.W_OK);
    }
    const result = mutate(state);
    writeJsonAtomically(target, state, current ? current.mode & 0o777 : 0o600);
    if (consolidate) consolidateClaudeSessionSiblings(targets.candidates, target);
    return result;
  });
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

/** Advisory updates must not overwrite damaged closure records. */
export function updateSessionState(
  projectDirectory: string,
  sessionId: Session | undefined,
  mutate: (state: State) => void,
): boolean {
  if (!sessionId || (typeof sessionId === 'string' && !sessionId.trim())) return false;
  try {
    saveLockedSessionState(projectDirectory, sessionId, mutate, 'advisory');
    return true;
  } catch {
    // Stop checks the state independently and reports any damage.
    return false;
  }
}

export function appendClose(state: State, id: string): void {
  if (!safeSessionOperand(id)) throw new Error('Invalid ticket ID');
  const owed = (state.doneGateOwedTickets ??= []);
  if (!owed.includes(id)) owed.push(id);
}

// An empty directory records one unsaved ID atomically, even when the JSON is damaged.
// Stop removes it only after a successful merge. Empty directories never enter Git.
export function retainClose(file: string, id: string): string {
  if (!safeSessionOperand(id))
    return 'Correct the ticket ID, then reopen the ticket and repeat the closing edit.';
  try {
    mkdirSync(nodePath.join(file + '.pending', id), { recursive: true, mode: 0o700 });
    return `Saved a recovery marker for ${id}. Repair the session file and stop again.`;
  } catch {
    return `Could not retain ${id}. Repair write access, then reopen the ticket and repeat the closing edit.`;
  }
}

function pendingTickets(project: string, session: Session): string[] {
  const targets = resolveSessionStateTargets(project, session);
  const directory = targets.defaultTarget + '.pending';
  let ids: string[];
  try {
    ids = readdirSync(directory);
  } catch (error) {
    if (!missing(error)) throw error;
    ids = [];
  }
  if (!ids.length) {
    const readPending = () =>
      sessionSnapshot(resolveSessionStateTargets(project, session)).state.doneGateOwedTickets ?? [];
    // A writer can replace one Claude file and remove the other between reads.
    // A single atomic file needs no lock, and an absent session needs no writes.
    if (
      !targets.writeTarget &&
      targets.candidates.length > 1 &&
      targets.candidates.every(file => existsSync(file))
    )
      return withSessionStateLock(targets.defaultTarget, readPending);
    return readPending();
  }
  if (!ids.every(safeSessionOperand)) throw new Error(`Invalid recovery entry in ${directory}`);
  const pending = saveLockedSessionState(project, session, state => {
    for (const id of ids) appendClose(state, id);
    return state.doneGateOwedTickets ?? [];
  });
  for (const id of ids) rmdirSync(nodePath.join(directory, id));
  return pending;
}

/** A done gate this run owes for a ticket it closed by edit. */
export interface OwedDoneGate {
  ticketId: string;
  finish: boolean;
  type: string;
  folder: string;
  evidence: string;
}

export function evidenceSnapshot(project: string, folder: string): string {
  const directory = nodePath.join(resolveNamespaceRoot(project), 'tickets', folder);
  return JSON.stringify(
    ['ticket.md', 'verify.md', 'test-definitions.md'].map(name => {
      try {
        return readFileSync(nodePath.join(directory, name), 'utf8');
      } catch (error) {
        if (name !== 'ticket.md' && missing(error)) return null;
        throw new Error(`${name} could not be read: ${String(error)}`, { cause: error });
      }
    }),
  );
}

class EvidenceChanged extends Error {}
function stateProblem(project: string, session: Session, error: unknown): string {
  if (error instanceof EvidenceChanged)
    return `${error.message}. Check the current evidence and stop again.`;
  if (error instanceof SessionReadError)
    return `Pending verification blocked. ${error.message}. Restore the session file or repair its permissions, then stop again.`;
  return `Cannot read or save pending verification in ${resolveSessionStateTargets(project, session).defaultTarget} (${String(error)}). Restore the session file or repair its permissions, then stop again.`;
}

function awaitingCompletion(ticket: TicketDetails): boolean {
  return ticket.status === 'in_progress' && ticket.phase === 'done';
}

export function nextOwedDoneGate(
  project: string,
  session: Session,
): OwedDoneGate | { blockReason: string } | undefined {
  try {
    const paused = pausedFeatures(readableStateFilePaths(project, session));
    for (const ticketId of pendingTickets(project, session)) {
      try {
        const ticket = readTicketInfo(project, ticketId);
        const { status, type, folder } = ticket;
        const finish = awaitingCompletion(ticket);
        if (finish && paused.includes(ticketId)) continue;
        if ((status === 'done' || finish) && type && DONE_GATED_TICKET_TYPES.has(type) && folder) {
          return { ticketId, type, folder, finish, evidence: evidenceSnapshot(project, folder) };
        }
      } catch (error) {
        return {
          blockReason: `Done gate for ${ticketId}: cannot read ticket details or evidence (${String(error)}). Restore the ticket, then stop again.`,
        };
      }
      // A reopened, deleted or exempt ticket must not shadow the real binding.
      saveLockedSessionState(project, session, state => {
        const current = readTicketInfo(project, ticketId);
        if (
          (current.status === 'done' || awaitingCompletion(current)) &&
          current.type &&
          DONE_GATED_TICKET_TYPES.has(current.type)
        )
          throw new EvidenceChanged(`${ticketId} changed during verification`);
        state.doneGateOwedTickets = state.doneGateOwedTickets?.filter(id => id !== ticketId);
      });
    }
  } catch (error) {
    return { blockReason: stateProblem(project, session, error) };
  }
  return undefined;
}

/** Recheck the evidence and take the continuation from the same update that removes the ID. */
export function settleOwedDoneGate(
  project: string,
  session: Session | undefined,
  gate: OwedDoneGate,
): string | undefined {
  if (!session) return 'Missing session. Restore the session and stop again.';
  const { ticketId, type, folder, evidence } = gate;
  try {
    return saveLockedSessionState(project, session, state => {
      const ticket = readTicketInfo(project, ticketId);
      const paused = pausedFeatures(readableStateFilePaths(project, session));
      if (
        (gate.finish && paused.includes(ticketId)) ||
        ticket.type !== type ||
        (gate.finish ? !awaitingCompletion(ticket) : ticket.status !== 'done') ||
        ticket.folder !== folder ||
        evidenceSnapshot(project, folder) !== evidence
      ) {
        throw new EvidenceChanged('Ticket or evidence changed during verification');
      }
      // A phase-only edit leaves the status transition to Stop after the evidence passes.
      if (gate.finish)
        updateTicketStatus(
          nodePath.join(resolveNamespaceRoot(project), 'tickets', folder),
          'done',
          'done',
        );
      state.doneGateOwedTickets = (state.doneGateOwedTickets ?? []).filter(id => id !== ticketId);
      // This list only chooses the next reminder. Keep an unreadable ticket queued
      // for strict verification on the next Stop without undoing the current pass.
      const later = state.doneGateOwedTickets.filter(
        id => !paused.includes(id) || !awaitingCompletion(getTicketInfo(project, id)),
      );
      return later.length
        ? `Done gate passed for ${ticketId}. Ticket(s) ${later.join(', ')} were also closed this session and still need their done gate — stop again to run it.`
        : undefined;
    });
  } catch (error) {
    return `Done gate for ${ticketId} is still pending. ${stateProblem(project, session, error)}`;
  }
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

  const committed = updateSessionState(projectDirectory, sessionId, state => {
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
