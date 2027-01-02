/**
 * Shared quality gate types and constants.
 * Used by both post-tool-quality.ts (observer) and pre-tool-quality.ts (enforcer).
 */

import {
  accessSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import nodePath from 'node:path';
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
   * Tickets this session closed or moved to the done phase whose checks
   * have not yet passed. Paused finishes wait here until resume. Stop removes an entry
   * once every done-gate check passes, or once the ticket is no longer a closed
   * task, feature, or epic (reopened, deleted) (#5546).
   */
  doneGateOwedTickets?: string[];
  gate: string | null;
  /** locSinceCommit at the last commit reminder; absent until one is due again. */
  locAtLastReminder?: number;
  recentFailures: FailureEntry[];
  incrementedPatterns: string[];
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

/** Remove a feature from the pause notes that name it, returning the notes that changed. */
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
  const primary = getStateFilePath(projectDirectory, sessionId);
  if (isRunIdentity(sessionId)) {
    if (sessionId.runtime === 'claude' && sessionId.sessionKey) {
      return [primary, legacyStateFilePath(projectDirectory, sessionId.sessionKey)];
    }
    if (sessionId.runtime === 'grok' && sessionId.sessionKey) {
      return [primary, formerCursorStateFilePath(projectDirectory, sessionId.sessionKey)];
    }
    return [primary];
  }
  if (process.env.SAFEWORD_AGENT_RUNTIME === 'grok' && sessionId.trim().length > 0) {
    return [primary, formerCursorStateFilePath(projectDirectory, sessionId)];
  }
  return [primary];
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
    try {
      return JSON.parse(readFileSync(filePath, 'utf8')) as QualityState;
    } catch {
      // Try the next compatible path.
    }
  }
  return null;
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

type Session = string | RunIdentity;
type State = Partial<QualityState>;

function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT';
}

function checkedState(files: readonly string[]): State {
  for (const file of files) {
    let state: State;
    try {
      state = JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      if (missing(error)) continue;
      throw error;
    }
    if (!state || typeof state !== 'object' || Array.isArray(state))
      throw new Error('Expected a session object');
    const owed = state.doneGateOwedTickets;
    if (owed !== undefined && (!Array.isArray(owed) || !owed.every(safeSessionOperand))) {
      throw new Error('Invalid doneGateOwedTickets');
    }
    return state;
  }
  return {};
}

// Only serialize the short read/modify/replace. A test command can itself close a ticket.
export function withLockedQualityState<T>(
  files: readonly string[],
  write: (state: State, file: string, temporary: string, mode: number) => T,
): T {
  const file = files[0];
  if (!file) throw new Error('Missing session state path');
  const lock = file + '.lock';
  const temporary = nodePath.join(lock, 'state');
  mkdirSync(nodePath.dirname(file), { recursive: true });
  const deadline = Date.now() + 500;
  for (;;) {
    try {
      mkdirSync(lock, { mode: 0o700 });
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      if (Date.now() >= deadline)
        throw new Error(
          `Busy: ${lock}. Retry after the writer finishes. Remove a stale lock only after confirming no writer is running.`,
        );
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
  try {
    const state = checkedState(files);
    // Rename alone would silently replace a read-only file.
    const current = lstatSync(file, { throwIfNoEntry: false });
    if (current) {
      if (!current.isFile()) throw new Error('Expected a regular state file');
      accessSync(file, constants.W_OK);
    }
    return write(state, file, temporary, current ? current.mode & 0o777 : 0o600);
  } finally {
    rmSync(temporary, { force: true });
    rmdirSync(lock);
  }
}

function changeState<T>(project: string, session: Session, mutate: (state: State) => T): T {
  return withLockedQualityState(
    readableStateFilePaths(project, session),
    (state, file, temporary, mode) => {
      const result = mutate(state);
      writeFileSync(temporary, JSON.stringify(state, null, 2), { flag: 'wx', mode });
      renameSync(temporary, file);
      return result;
    },
  );
}

/** Advisory updates may be skipped, but must never replace unreadable closure records. */
export function updateSessionState(
  project: string,
  session: Session | undefined,
  mutate: (state: State) => void,
): void {
  if (!session) return;
  try {
    changeState(project, session, mutate);
  } catch {
    // Best effort. Stop reports damaged state independently.
  }
}

function appendClose(state: State, id: string): void {
  if (!safeSessionOperand(id)) throw new Error('Invalid ticket ID');
  const owed = (state.doneGateOwedTickets ??= []);
  if (!owed.includes(id)) owed.push(id);
}

/** Merge an observer's changes into the latest state, never its old pending list. */
export function writeQualityState(
  project: string,
  session: Session | undefined,
  state: State,
  before: State,
  closed?: string,
): void {
  if (!session) return;
  changeState(project, session, latest => {
    const fresh = Object.keys(latest).length === 0;
    const keys = new Set([...Object.keys(before), ...Object.keys(state)] as (keyof QualityState)[]);
    for (const key of keys) {
      if (key === 'doneGateOwedTickets' || (!fresh && state[key] === before[key])) continue;
      if (key in state) Object.assign(latest, { [key]: state[key] });
      else delete latest[key];
    }
    if (closed) appendClose(latest, closed);
  });
}

// An empty directory records one unsaved ID atomically, even when the JSON is damaged.
// Stop removes it only after a successful merge. Empty directories never enter Git.
export function retainClose(file: string, id: string): string {
  if (!safeSessionOperand(id))
    return 'Correct the ticket ID, then reopen the ticket and repeat the closing edit.';
  try {
    mkdirSync(nodePath.join(file + '.pending', id), { recursive: true, mode: 0o700 });
    return `Saved a recovery marker for ${id}. Repair ${file} and stop again.`;
  } catch {
    return `Could not retain ${id}. Repair write access to ${file}, then reopen the ticket and repeat the closing edit.`;
  }
}

function pendingTickets(project: string, session: Session): string[] {
  const directory = getStateFilePath(project, session) + '.pending';
  let ids: string[];
  try {
    ids = readdirSync(directory);
  } catch (error) {
    if (!missing(error)) throw error;
    ids = [];
  }
  if (!ids.length)
    return checkedState(readableStateFilePaths(project, session)).doneGateOwedTickets ?? [];
  if (!ids.every(safeSessionOperand)) throw new Error(`Invalid recovery entry in ${directory}`);
  const pending = changeState(project, session, state => {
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
  return `Cannot read or save pending verification in ${getStateFilePath(project, session)} (${String(error)}). Restore the session file or repair its permissions, then stop again.`;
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
      changeState(project, session, state => {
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
    return changeState(project, session, state => {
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
      const later = state.doneGateOwedTickets.filter(
        id => !paused.includes(id) || !awaitingCompletion(readTicketInfo(project, id)),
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
  writeFileSync(getCounterFilePath(projectDirectory), JSON.stringify(counters, null, 2));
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
  // Write to session state (recentFailures)
  if (sessionId && (typeof sessionId !== 'string' || sessionId.trim().length > 0)) {
    if (!readableStateFilePaths(projectDirectory, sessionId).some(file => existsSync(file))) return;
    updateSessionState(projectDirectory, sessionId, state => {
      const failures: FailureEntry[] = state.recentFailures ?? [];
      // Per-pattern dedup: keep entries for other patterns, then append this
      // one with a fresh timestamp. Bounds the array by distinct pattern
      // count instead of letting it grow with repeats, and keeps the array
      // ordered by last-occurrence so `failures[last]` is the most-recent
      // pattern (prompt-questions relies on this). Ticket 8CMXNG.
      const updated = failures.filter(f => f.pattern !== pattern);
      updated.push({ pattern, timestamp: new Date().toISOString() });
      state.recentFailures = updated;

      // Per-session dedup for counter increment
      const incremented: string[] = state.incrementedPatterns ?? [];
      if (!incremented.includes(pattern)) {
        incremented.push(pattern);

        // Increment persistent counter
        const counters = readCounters(projectDirectory);
        const entry = counters[pattern] ?? { count: 0, lastSeen: '' };
        entry.count += 1;
        entry.lastSeen = new Date().toISOString().slice(0, 10);
        counters[pattern] = entry;
        writeCounters(projectDirectory, counters);

        // Self-observation (#344): a gate that escalates is worth a maintainer's
        // look — it may be a too-aggressive gate OR a correct gate firing on a
        // recurring problem (e.g. tests-failed). The record is a candidate for
        // review, not an asserted false-positive. Emit once at the crossing; the
        // bound is one signal per counter-file lifetime (a counter reset re-arms
        // it). Best-effort — never affects this function's callers.
        if (entry.count === ESCALATION_THRESHOLD) {
          const escalationKey = isRunIdentity(sessionId)
            ? (getRunStorageKey(sessionId) ?? undefined)
            : sessionId;
          captureGateEscalation(projectDirectory, escalationKey, pattern);
        }
      }
      state.incrementedPatterns = incremented;
    });
  }
}
