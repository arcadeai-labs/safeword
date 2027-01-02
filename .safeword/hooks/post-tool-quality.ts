#!/usr/bin/env bun
// Safeword: Quality Gates - PostToolUse observer
// Counts LOC via git diff --stat HEAD, detects phase changes, and updates
// per-session quality state. Fires on Edit|Write|MultiEdit|NotebookEdit|Bash

import { execFileSync, execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { isGitOperationInProgress } from './lib/git-operation.ts';
import { ensureTransientStateIgnore } from './lib/project-state.ts';
import { verificationTree } from './lib/test-runner.ts';
import { finalizeReadinessReceipt } from './lib/pr-readiness-guard.ts';
import { getQualityMessage } from './lib/quality.ts';
import {
  awaitsIntakeApproval,
  featureSwitchHint,
  forgetPausedFeature,
  stateStorageKey,
  LOC_LIMIT,
  LOC_REMINDER_STEP,
  LOC_THRESHOLD,
  projectMetaPaths,
  type QualityState,
  readableStateFilePaths,
  readStoredSessionState,
  resolveActiveStateFilePath,
  resolveQualityStateIdentity,
  saveLockedSessionState,
} from './lib/quality-state.ts';
import { getTicketInfo } from './lib/active-ticket.ts';
import { shouldReviewPhase } from './lib/review-trigger.ts';
import { isTicketCloseEdit } from './lib/ticket-close.ts';
import {
  hasSafewordProjectMarker,
  isNamespacePath,
  NAMESPACE_ROOT_DEFAULT,
  NAMESPACE_ROOT_LEGACY,
  canonicalPathForGate,
  configuredNamespaceRelativePath,
  resolveNamespaceRoot,
} from './lib/namespace-root.ts';
import {
  canonicalEditTarget,
  checkoutEnvironment,
  isEditTool,
  recordSessionProject,
  resolveLaunchDirectory,
  resolveToolProjectDirectory,
} from './lib/project-directory.ts';
import {
  buildRetroFrictionNudge,
  captureSkipOverride,
  installCrashCapture,
} from './lib/self-report.ts';
import { appendWorkLogEntry, detectPhaseTransition } from './lib/work-log-stamp.ts';

const crashCapture = installCrashCapture('post-tool-quality');

declare const Bun: {
  stdin: { json(): Promise<HookInput> };
};

interface HookInput {
  session_id?: string;
  cwd?: string;
  tool_name?: string;
  tool_input?: {
    command?: string;
    file_path?: string;
    notebook_path?: string;
    old_string?: string;
    new_string?: string;
    content?: string;
    edits?: Array<{ old_string?: string; new_string?: string }>;
  };
  tool_response?: unknown;
  tool_output?: unknown;
}

const launchProjectDirectory = resolveLaunchDirectory();

// Read hook input from stdin
let input: HookInput;
try {
  input = await Bun.stdin.json();
} catch {
  process.exit(0);
}

const editedFile = input.tool_input?.file_path ?? input.tool_input?.notebook_path ?? '';
// Real path of the edit target, as pre-tool-quality gates it: an alias (e.g. a
// symlink into a worktree's ticket folder) is owned and recognized by where it
// lands. Learnings tracking keeps the host spelling, which Stop matches against
// git status paths.
const canonicalEditedFile = canonicalEditTarget(launchProjectDirectory, editedFile, input.cwd);
// Same resolution as pre-tool-quality: state and the readiness receipt land in
// the enrolled worktree the session is working in, which is where the
// PR-readiness gate reads them (not the launch checkout).
const projectDirectory = resolveToolProjectDirectory(launchProjectDirectory, {
  tool: input.tool_name ?? '',
  editedFile,
  cwd: input.cwd,
});

// Phase work-log stamp (ticket E32M4P / #772): append a real-clock work-log
// entry whenever an edit payload changes `phase:` in a tickets-namespace
// ticket.md. Accepts all edit tools (including Cursor's `Write`-mapped edit
// payloads carrying `edits` or `old_string`/`new_string`); full-file `Write`
// payloads (`content` only) have no prior text and return undefined from
// `detectPhaseTransition`. Runs before the project-marker and git-HEAD guards
// so zero-commit and bare-.safeword test/bootstrap trees still receive stamps.
const toolName = input.tool_name ?? '';
if (
  isEditTool(toolName) &&
  existsSync(nodePath.join(projectDirectory, '.safeword')) &&
  nodePath.basename(canonicalEditedFile) === 'ticket.md' &&
  isNamespacePath(canonicalEditedFile, 'tickets/', projectDirectory)
) {
  crashCapture.setProject(projectDirectory);
  const transition = detectPhaseTransition(input.tool_input);
  if (transition !== undefined && existsSync(canonicalEditedFile)) {
    const entry = `- ${new Date().toISOString()} Phase: ${transition.from} → ${transition.to}`;
    writeFileSync(
      canonicalEditedFile,
      appendWorkLogEntry(readFileSync(canonicalEditedFile, 'utf8'), entry),
    );
  }
}

// Profile plugins may run in any repository. Project state is only meaningful
// after explicit Safeword enrollment; observing a tool must never enroll one.
if (!hasSafewordProjectMarker(projectDirectory)) {
  process.exit(0);
}
crashCapture.setProject(projectDirectory);

// Stop and other session-level hooks have no edited file and a cwd that follows
// `cd`; they find this session's state through the tree its last edit landed in.
if (isEditTool(input.tool_name ?? '') && editedFile !== '') {
  recordSessionProject(input.session_id, projectDirectory);
}

// Stop resolves the same identity, so both hooks address one binding even when
// Codex Desktop omits session_id (#5633).
const stateIdentity = resolveQualityStateIdentity(input);

// Load or create state
function loadState(): QualityState {
  const existing = readStoredSessionState(projectDirectory, stateIdentity);
  if (existing) return existing;
  return {
    locSinceCommit: 0,
    lastCommitHash: '',
    activeTicket: null,
    gate: null,
    recentFailures: [],
    incrementedPatterns: [],
  };
}

function assignOptionalStateField<K extends keyof QualityState>(
  target: Partial<QualityState>,
  source: QualityState,
  key: K,
): void {
  if (source[key] === undefined) {
    delete target[key];
  } else {
    target[key] = source[key];
  }
}

interface StateMutationFlags {
  didMarkEdited: boolean;
  locReminderCleared: boolean;
  locReminderAdvancedTo?: number;
  activeTicketMutated: boolean;
  receiptStateMutated: boolean;
  reviewedPhaseThisRun?: string;
  newlyOwedDoneGateTickets: readonly string[];
  /** Only in-progress work can be paused, so a ticket that leaves that status loses its pause. */
  ticketToUnpause?: string;
}

function applyPostToolMutations(
  current: Partial<QualityState>,
  state: QualityState,
  mutations: StateMutationFlags,
): void {
  current.locSinceCommit = state.locSinceCommit;
  current.lastCommitHash = state.lastCommitHash;
  current.gate = state.gate;
  current.recentFailures ??= [];
  current.incrementedPatterns ??= [];
  if (mutations.locReminderCleared) {
    delete current.locAtLastReminder;
  } else if (mutations.locReminderAdvancedTo !== undefined) {
    current.locAtLastReminder = Math.max(
      current.locAtLastReminder ?? 0,
      mutations.locReminderAdvancedTo,
    );
  }
  if (mutations.activeTicketMutated) {
    current.activeTicket = state.activeTicket;
  } else if (current.activeTicket === undefined) {
    current.activeTicket = null;
  }
  if (mutations.receiptStateMutated) {
    assignOptionalStateField(current, state, 'recentCompletedTicket');
    assignOptionalStateField(current, state, 'readinessReceiptPending');
    assignOptionalStateField(current, state, 'readinessSource');
  }
  if (mutations.newlyOwedDoneGateTickets.length > 0) {
    const existing = current.doneGateOwedTickets ?? [];
    current.doneGateOwedTickets = [
      ...existing,
      ...mutations.newlyOwedDoneGateTickets.filter(id => !existing.includes(id)),
    ];
  }
  if (mutations.reviewedPhaseThisRun !== undefined) {
    current.lastReviewedPhase = mutations.reviewedPhaseThisRun;
  }
  if (mutations.didMarkEdited) {
    current.editedSinceLastStop = true;
  }
}

function saveState(state: QualityState, mutations: StateMutationFlags): void {
  const target = resolveActiveStateFilePath(projectDirectory, stateIdentity);
  if (!existsSync(target)) {
    ensureTransientStateIgnore(
      projectDirectory,
      nodePath.basename(target),
      '/quality-state-*.json',
    );
  }
  saveLockedSessionState(projectDirectory, stateIdentity, current => {
    applyPostToolMutations(current, state, mutations);
    if (stateIdentity && mutations.ticketToUnpause) {
      forgetPausedFeature(
        readableStateFilePaths(projectDirectory, stateIdentity),
        mutations.ticketToUnpause,
      );
    }
  });
}

function getHeadHash(): string {
  try {
    return execSync('git rev-parse --short HEAD', {
      cwd: projectDirectory,
      env: checkoutEnvironment(),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim();
  } catch {
    return '';
  }
}

function countLoc(): number {
  try {
    // execFileSync (no shell): pathspecs are args, so no shell-quoting needed
    // (`:!path`, not the shell-escaped `':!path'`).
    const excludes = projectMetaPaths(projectDirectory).map(p => `:!${p}`);
    const diffStat = execFileSync('git', ['diff', '--stat', 'HEAD', '--', '.', ...excludes], {
      cwd: projectDirectory,
      env: checkoutEnvironment(),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const insMatch = diffStat.match(/(\d+) insertions?\(\+\)/);
    const delMatch = diffStat.match(/(\d+) deletions?\(-\)/);
    return parseInt(insMatch?.[1] ?? '0') + parseInt(delMatch?.[1] ?? '0');
  } catch {
    return 0;
  }
}

// --- Main ---

const state = loadState();
const mutations: StateMutationFlags = {
  didMarkEdited: false,
  locReminderCleared: false,
  activeTicketMutated: false,
  receiptStateMutated: false,
  newlyOwedDoneGateTickets: [],
};
const newlyOwedDoneGateTickets: string[] = [];
if (isEditTool(input.tool_name ?? '') && editedFile !== '') {
  state.editedSinceLastStop = true;
  mutations.didMarkEdited = true;
}
const previousTicket = state.activeTicket;
const currentHead = getHeadHash();

// If no commits yet, skip enforcement
if (!currentHead) {
  process.exit(0);
}

// Check if commit happened (gate clears)
const headChanged = state.lastCommitHash !== currentHead;
if (headChanged) {
  state.locSinceCommit = 0;
  state.lastCommitHash = currentHead;
  state.gate = null;
  delete state.locAtLastReminder;
  mutations.locReminderCleared = true;
  if (state.readinessReceiptPending) {
    const source = state.readinessSource;
    if (source?.tree && source.ticketId === state.recentCompletedTicket) {
      finalizeReadinessReceipt(projectDirectory, source.ticketId, source.tree);
    }
    state.readinessReceiptPending = false;
    delete state.readinessSource;
    mutations.receiptStateMutated = true;
  }
}

// Count LOC
state.locSinceCommit = countLoc();

// LOC gate (blast radius control): reminders from LOC_THRESHOLD, and pre-tool
// blocks edits at LOC_LIMIT. Stands down while a git merge/rebase/cherry-pick/
// revert is in progress: those incoming lines are not agent edits and must not
// block conflict resolution (ticket MT27QG).
if (state.gate === 'loc' && state.locSinceCommit < LOC_THRESHOLD) {
  state.gate = null;
  delete state.locAtLastReminder;
  mutations.locReminderCleared = true;
}
let commitReminder: string | null = null;
if (state.locSinceCommit >= LOC_THRESHOLD && !isGitOperationInProgress(projectDirectory)) {
  state.gate = 'loc';
  const nextReminderAt =
    state.locAtLastReminder === undefined
      ? LOC_THRESHOLD
      : state.locAtLastReminder + LOC_REMINDER_STEP;
  if (state.locSinceCommit >= nextReminderAt) {
    commitReminder = `${state.locSinceCommit} lines of project code are uncommitted (guideline: ${LOC_THRESHOLD}; edits are blocked at ${LOC_LIMIT}). The next point where the change works is a good time to commit.`;
    state.locAtLastReminder = state.locSinceCommit;
    mutations.locReminderCleared = false;
    mutations.locReminderAdvancedTo = state.locSinceCommit;
  }
}

// Quality review surfaced as additionalContext when a phase boundary is crossed.
// Implement-step TDD reviews still happen as internal self-checks, but quiet
// implement mode keeps ordinary RED/GREEN/REFACTOR progress out of chat.
let reviewMessage: string | null = null;

// `<namespace root>/tickets/<folder>/…` → absolute path of that folder's
// ticket.md. The regex covers the default and legacy roots; a configured
// `paths.projectRoot` falls through to configuredRootTicketFile. A file not
// nested inside a ticket folder (e.g. `tickets/foo.md`) yields undefined, and
// `tickets/completed/<f>/…` resolves to the absent `tickets/completed/ticket.md`.
const escapedNamespaceRoots = [NAMESPACE_ROOT_DEFAULT, NAMESPACE_ROOT_LEGACY]
  .map(root => root.replaceAll('.', String.raw`\.`))
  .join('|');
const TICKET_FOLDER_PATTERN = new RegExp(`(?:^|/)(?:${escapedNamespaceRoots})/tickets/[^/]+/`);

function boundTicketFileForArtifact(filePath: string): string | undefined {
  const match = TICKET_FOLDER_PATTERN.exec(filePath);
  if (!match) return configuredRootTicketFile(filePath);
  const ticketFile = `${filePath.slice(0, match.index + match[0].length)}ticket.md`;
  return ticketFile.startsWith('/') ? ticketFile : nodePath.join(projectDirectory, ticketFile);
}

// Same mapping for a configured `paths.projectRoot`: the regex above only
// knows the default and legacy roots.
function configuredRootTicketFile(filePath: string): string | undefined {
  const relative = configuredNamespaceRelativePath(filePath, projectDirectory);
  const folder = /^tickets\/[^/]+\//.exec(relative ?? '')?.[0];
  if (folder === undefined) return undefined;
  return nodePath.join(resolveNamespaceRoot(projectDirectory), folder, 'ticket.md');
}

// One `field: value` line from ticket.md frontmatter (same shape getTicketInfo
// parses in lib/active-ticket.ts).
function frontmatterField(content: string, field: string): string | undefined {
  return content.match(new RegExp(`^${field}:\\s*(\\S+)`, 'm'))?.[1];
}

function ticketStatusAtHead(ticketFile: string): string | undefined {
  // Both sides canonical: ticketFile comes from the canonical edit path, and
  // macOS aliases `/var` to `/private/var`.
  const relativePath = nodePath.relative(
    canonicalPathForGate(projectDirectory),
    canonicalPathForGate(ticketFile),
  );
  if (relativePath === '..' || relativePath.startsWith(`..${nodePath.sep}`)) return undefined;
  try {
    const content = execFileSync(
      'git',
      ['show', `HEAD:${relativePath.split(nodePath.sep).join('/')}`],
      {
        cwd: projectDirectory,
        env: checkoutEnvironment(),
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    );
    return frontmatterField(content, 'status');
  } catch {
    return undefined;
  }
}

function completedTicketIdForVerifyArtifact(filePath: string): string | undefined {
  if (
    !isNamespacePath(filePath, 'tickets/', projectDirectory) ||
    nodePath.basename(filePath) !== 'verify.md'
  ) {
    return undefined;
  }
  const ticketFile = boundTicketFileForArtifact(filePath);
  if (ticketFile === undefined || !existsSync(ticketFile)) return undefined;
  const content = readFileSync(ticketFile, 'utf8');
  return frontmatterField(content, 'status') === 'done'
    ? frontmatterField(content, 'id')
    : undefined;
}

// Active ticket binding (phase/TDD step no longer cached — derived at read time)
// Exact-basename match (#673): a suffix check would let decoys like
// `sub-ticket.md` shadow the folder's canonical ticket.md and bind to a
// stray/absent id instead of falling through to the artifact branch.
if (
  isNamespacePath(canonicalEditedFile, 'tickets/', projectDirectory) &&
  nodePath.basename(canonicalEditedFile) === 'ticket.md'
) {
  const fullPath = canonicalEditedFile.startsWith('/')
    ? canonicalEditedFile
    : nodePath.join(projectDirectory, canonicalEditedFile);
  if (existsSync(fullPath)) {
    const content = readFileSync(fullPath, 'utf8');

    // Track active ticket
    const ticketId = frontmatterField(content, 'id');
    const wasActiveTicket = ticketId !== undefined && state.activeTicket === ticketId;
    if (ticketId !== undefined) {
      state.activeTicket = ticketId;
      mutations.activeTicketMutated = true;
    }

    // Auto-clear binding when ticket reaches done or backlog
    const ticketStatus = frontmatterField(content, 'status');
    if (ticketStatus !== undefined && ticketStatus !== 'in_progress') {
      mutations.ticketToUnpause = ticketId;
    }
    if (
      ticketStatus !== undefined &&
      ticketStatus !== 'done' &&
      ticketId !== undefined &&
      state.recentCompletedTicket === ticketId
    ) {
      delete state.recentCompletedTicket;
      delete state.readinessSource;
      state.readinessReceiptPending = false;
      mutations.receiptStateMutated = true;
    }
    if (ticketStatus === 'done' || ticketStatus === 'backlog') {
      if (ticketStatus === 'done' && ticketId !== undefined) {
        const previousStatus = ticketStatusAtHead(fullPath);
        const completedSinceHead = previousStatus !== undefined && previousStatus !== 'done';
        state.recentCompletedTicket = ticketId;
        mutations.receiptStateMutated = true;
        // A closing edit may be the first ticket event observed in a resumed
        // session. Arm the receipt from the durable done state itself rather
        // than requiring a prior in-memory binding. The committed ticket must
        // actually be unfinished so merely observing an old done ticket cannot
        // bless an unrelated HEAD.
        if (completedSinceHead || (wasActiveTicket && previousStatus === undefined)) {
          if (state.readinessSource?.ticketId !== ticketId) {
            state.readinessSource = { ticketId, tree: verificationTree(projectDirectory) };
          }
          state.readinessReceiptPending = true;
        }
        // A real close owes Stop's done gate, which can no longer find the
        // ticket through activeTicket (#5546). It fails closed: only positive
        // evidence that the ticket was already done rules a close out.
        const realClose = isTicketCloseEdit(content, input.tool_input);
        const owed = state.doneGateOwedTickets ?? [];
        if (realClose) {
          newlyOwedDoneGateTickets.push(ticketId);
          if (!owed.includes(ticketId)) {
            state.doneGateOwedTickets = [...owed, ticketId];
          }
        }
      }
      state.activeTicket = null;
      mutations.activeTicketMutated = true;
    }

    // Per-phase review (enter-semantics, deduped). Fires on the first edit that
    // brings the ticket into an un-reviewed phase — autonomous-safe, since it
    // does not wait for a Stop. The Stop backstop covers non-edit phase bumps.
    const phase = frontmatterField(content, 'phase');
    if (shouldReviewPhase(phase, state.lastReviewedPhase)) {
      reviewMessage = getQualityMessage(phase);
      state.lastReviewedPhase = phase;
      mutations.reviewedPhaseThisRun = phase;
    }
  }
} else if (
  isNamespacePath(canonicalEditedFile, 'tickets/', projectDirectory) &&
  canonicalEditedFile.endsWith('.md')
) {
  // Broadened binding write-site (#630): a session resuming an in_progress
  // ticket usually edits its artifacts (spec.md, test-definitions.md, …)
  // without touching ticket.md, so artifact edits must also bind — otherwise
  // write-review-stamp.ts sees no session ticket and hard-fails whenever more
  // than one ticket is in_progress. The folder's ticket.md carries the id.
  // Binding demands status: in_progress — the full vocabulary (done, cancelled,
  // superseded, wontfix, blocked, …) must neither bind nor steal the binding;
  // an explicit non-active status only clears a binding to that same ticket, so
  // annotating an archived ticket cannot unbind the session from its real one.
  // Epics never bind (the stamp helper's in_progress scan excludes them). The
  // per-phase review trigger deliberately stays ticket.md-scoped.
  const ticketFile = boundTicketFileForArtifact(canonicalEditedFile);
  if (ticketFile !== undefined && existsSync(ticketFile)) {
    const content = readFileSync(ticketFile, 'utf8');
    const id = frontmatterField(content, 'id');
    const status = frontmatterField(content, 'status');
    const type = frontmatterField(content, 'type');
    if (id !== undefined) {
      if (status === 'in_progress') {
        if (type !== 'epic') {
          state.activeTicket = id;
          mutations.activeTicketMutated = true;
        }
        if (nodePath.basename(canonicalEditedFile) === 'verify.md') {
          state.readinessSource = { ticketId: id, tree: verificationTree(projectDirectory) };
          mutations.receiptStateMutated = true;
        }
      } else if (status !== undefined && state.activeTicket === id) {
        state.activeTicket = null;
        mutations.activeTicketMutated = true;
      }
      if (status !== undefined && status !== 'in_progress') mutations.ticketToUnpause = id;
    }
  }
}

// Re-running verification on an already-closed ticket deliberately refreshes
// the exact current HEAD without requiring a follow-up commit. A later unrelated
// commit remains stale because only this explicit verification edit may refresh.
const completedVerifyTicket = completedTicketIdForVerifyArtifact(canonicalEditedFile);
const receiptTicket =
  state.recentCompletedTicket ?? (state.activeTicket === null ? completedVerifyTicket : undefined);
if (
  receiptTicket &&
  completedVerifyTicket === receiptTicket &&
  (state.activeTicket === null || state.activeTicket === receiptTicket)
) {
  if (state.readinessReceiptPending) {
    state.readinessSource = { ticketId: receiptTicket, tree: verificationTree(projectDirectory) };
  } else if (finalizeReadinessReceipt(projectDirectory, receiptTicket)) {
    state.recentCompletedTicket = receiptTicket;
    state.readinessReceiptPending = false;
  }
  mutations.receiptStateMutated = true;
}

saveState(state, { ...mutations, newlyOwedDoneGateTickets });

if (
  state.activeTicket &&
  previousTicket !== state.activeTicket &&
  awaitsIntakeApproval(projectDirectory, getTicketInfo(projectDirectory, state.activeTicket))
) {
  const key = stateStorageKey(resolveQualityStateIdentity(input));
  const context = featureSwitchHint(state.activeTicket, key);
  reviewMessage = [reviewMessage, context].filter(Boolean).join('\n\n');
}

const STRUCTURED_SKIP_PATTERNS: readonly RegExp[] = [
  /^[ \t]*skip:[ \t]+([^\r\n`<>]+)$/imu,
  /^[ \t]*-\s*\[x\]\s+(?:RED|GREEN|REFACTOR|cross-scenario)\s+skip:[ \t]*([^\r\n`<>]+)$/imu,
  /^[ \t]*(?:-\s*)?review:\S+[^\r\n]*\s+skip:[ \t]*([^\r\n`<>]+)$/imu,
  /\|[ \t]*skip:[ \t]+([^|\r\n`<>]+)[ \t]*\|/iu,
];

function extractStructuredGateSkipReason(proposedText: string): string | undefined {
  for (const pattern of STRUCTURED_SKIP_PATTERNS) {
    const reason = pattern.exec(proposedText)?.[1]?.trim();
    if (reason) return reason;
  }
  return undefined;
}

let retroNudge: string | undefined;
if (
  editedFile !== '' &&
  nodePath.basename(canonicalEditedFile) !== 'ticket.md' &&
  isNamespacePath(canonicalEditedFile, 'tickets/', projectDirectory)
) {
  const proposedText = [
    input.tool_input?.new_string,
    input.tool_input?.content,
    ...(input.tool_input?.edits?.map(entry => entry.new_string) ?? []),
  ]
    .filter((value): value is string => typeof value === 'string')
    .join('\n');
  const skipReason = extractStructuredGateSkipReason(proposedText);
  if (skipReason) {
    captureSkipOverride(projectDirectory, nodePath.basename(editedFile), skipReason);
    retroNudge = buildRetroFrictionNudge(projectDirectory);
  }
} else if (
  (input.tool_name === 'Bash' || input.tool_name === 'Shell') &&
  typeof input.tool_input?.command === 'string' &&
  /\bsafeword\b/u.test(input.tool_input.command) &&
  !/\bsafeword\s+retro\b/u.test(input.tool_input.command)
) {
  const rawOutput = JSON.stringify(input.tool_response ?? input.tool_output ?? '');
  if (
    /"state":\s*"(?:failed|action_required)"|CLI_ARGUMENT_INVALID|exit_code":\s*[1-9]/u.test(
      rawOutput,
    )
  ) {
    retroNudge = buildRetroFrictionNudge(projectDirectory);
  }
}

const additionalContext = [reviewMessage, commitReminder, retroNudge].filter(Boolean).join('\n\n');
if (additionalContext) {
  console.log(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext },
    }),
  );
}
process.exit(0);
