#!/usr/bin/env bun
// Safeword: Completion & Evidence Stop Hook
// Enforces cumulative artifacts, parent-plan/impl-plan/architecture prerequisites,
// done-phase evidence gates, and implement-phase incremental typecheck advice.

import { existsSync, readFileSync } from 'node:fs';

import { getActiveTicket, getTicketInfo, resolveStopPhase } from './lib/active-ticket.ts';
import { checkFeatureScenarios, checkVerifyArtifact } from './lib/done-gate.ts';
import { findNextWork, updateTicketStatus } from './lib/hierarchy.ts';
import {
  architectureReviewReason,
  implPlanPrerequisiteReason,
} from './lib/architecture-review-gate.ts';
import { createLedgerShaResolver } from './lib/ledger-git.ts';
import { validateLedger, wholeTicketPassApplies } from './lib/ledger-validation.ts';
import type { BddPhase } from './lib/quality.ts';
import {
  EXPLAIN_HINT,
  evidenceSnapshot,
  nextOwedDoneGate,
  type OwedDoneGate,
  readSessionState,
  recordFailure,
  resolveQualityStateIdentity,
  settleOwedDoneGate,
  updateSessionState,
} from './lib/quality-state.ts';
import type { RunIdentity } from './lib/run-identity.ts';
import { checkSkillInvocations, requiredSkillsForDone } from './lib/skill-invocation-log.ts';
import { runTests } from './lib/test-runner.ts';
import { changedFilesSinceHead, evaluateImplementStopTypecheck } from './lib/typecheck-gate.ts';
import { resolveNamespaceRoot } from './lib/namespace-root.ts';
import { resolveSessionProjectDirectory } from './lib/project-directory.ts';
import { architectureDocumentNudgeForProject } from './lib/architecture-document-nudge.ts';
import { evaluateParentContract } from './lib/product-plan-contract.ts';
import { claudeScenarioEvent } from './lib/scenario-handoff.ts';
import { installCrashCapture } from './lib/self-report.ts';

const crashCapture = installCrashCapture('stop-quality');

interface HookInput {
  session_id?: string;
  cwd?: string;
  transcript_path?: string;
  stop_hook_active?: boolean;
  last_assistant_message?: string;
}

/** The run identity this Stop keys session state by; see resolveQualityStateIdentity. */
type StateIdentity = string | RunIdentity | undefined;

interface ContentItem {
  type: string;
  text?: string;
}

interface TranscriptMessage {
  type: string;
  message?: {
    role?: string;
    content?: ContentItem[] | string;
  };
}

/** Short usage notices can share a JSONL record with much larger metadata. */
const MAX_TRANSCRIPT_TAIL_BYTES = 256 * 1024;
const USAGE_LIMIT_PATTERN = /\b(usage limit reached|5-hour limit reached)\b/i;

interface TicketInfo {
  phase: BddPhase | undefined;
  type: string | undefined;
  folder: string | undefined;
}

/**
 * Resolve the active ticket for this session.
 * A ticket this session closed with its done gate still owed comes first; then
 * the session state binding (session-scoped); then a global scan
 * (needed for hierarchy navigation after done gate passes).
 */
function getCurrentTicketInfo(sessionId: StateIdentity): TicketInfo {
  const empty: TicketInfo = { phase: undefined, type: undefined, folder: undefined };

  // Try session-scoped resolution first
  if (sessionId) {
    const nextGate = nextOwedDoneGate(projectDir, sessionId);
    if (nextGate && 'blockReason' in nextGate) hardBlockDone(nextGate.blockReason);
    owedDoneGate = nextGate;
    if (owedDoneGate)
      return { phase: 'done', type: owedDoneGate.type, folder: owedDoneGate.folder };

    const state = readSessionState(projectDir, sessionId);
    if (state?.activeTicket === undefined) return fallbackGlobalScan();
    if (!state.activeTicket) return empty;

    const ticket = getTicketInfo(projectDir, state.activeTicket);
    // resolveStopPhase closes the status/phase done-gate sidestep (ticket
    // 2JMQMX): a build ticket or epic flipped to status:done without reaching
    // phase:done is surfaced as phase:'done' so the done-gate still runs.
    const hasTestDefinitions =
      ticket.folder !== undefined &&
      existsSync(`${ticketsDir}/${ticket.folder}/test-definitions.md`);
    const resolved = resolveStopPhase(ticket, hasTestDefinitions);

    return {
      phase: resolved.phase as BddPhase | undefined,
      type: resolved.type,
      folder: resolved.folder,
    };
  }

  return fallbackGlobalScan();
}

/** The owed done gate this Stop is running, settled once it passes. */
let owedDoneGate: OwedDoneGate | undefined;

/** Global scan fallback — used when no session state exists */
function fallbackGlobalScan(): TicketInfo {
  const info = getActiveTicket(projectDir);
  return {
    phase: info.phase as BddPhase | undefined,
    type: info.type,
    folder: info.folder,
  };
}

/**
 * Check cumulative artifact requirements for features.
 * Features at scenario-gate+ phases require test-definitions.md with at least one scenario.
 * Uses hardBlockDone — no stop_hook_active bypass. A feature with no scenarios is broken.
 */
function checkCumulativeArtifacts(ticketInfo: TicketInfo): void {
  // Only enforce for features
  if (ticketInfo.type !== 'feature') return;
  if (!ticketInfo.folder || !ticketInfo.phase) return;

  // Phases that require test-definitions.md
  const phasesRequiringTestDefs = ['scenario-gate', 'plan-implementation', 'implement', 'done'];
  if (!phasesRequiringTestDefs.includes(ticketInfo.phase)) return;

  const testDefsPath = `${ticketsDir}/${ticketInfo.folder}/test-definitions.md`;

  if (!existsSync(testDefsPath)) {
    hardBlockDone(
      `Feature at ${ticketInfo.phase} phase requires test-definitions.md. Create it with at least one scenario before stopping.`,
    );
  }

  // File exists — verify it has at least one scenario (not empty/stub).
  // Counts GFM task list checkboxes (- [ ] / - [x]). Threshold: > 0.
  const content = readFileSync(testDefsPath, 'utf8');
  const scenarioCount = (content.match(/^\s*- \[.\]/gm) ?? []).length;
  if (scenarioCount === 0) {
    hardBlockDone(
      `Feature at ${ticketInfo.phase} phase: test-definitions.md has no scenarios defined. Add at least one before stopping.`,
    );
  }
}

function checkParentProductPlan(ticketInfo: TicketInfo): void {
  if (ticketInfo.phase !== 'done' || !ticketInfo.folder) return;
  const ticketPath = `${ticketsDir}/${ticketInfo.folder}/ticket.md`;
  if (!existsSync(ticketPath)) return;
  const verdict = evaluateParentContract(projectDir, readFileSync(ticketPath, 'utf8'));
  if (!verdict.ok) {
    hardBlockDone(
      `Parent Product Plan reconciliation required: ${verdict.reason}. Review the parent changes, then run \`safeword ticket reconcile-parent <ticket-id> --accept\`.`,
    );
  }
}

// Read hook input from stdin
let input: HookInput;
try {
  input = await Bun.stdin.json();
} catch {
  process.exit(0);
}

// The session's project: the tree its last edit landed in (a worktree, even
// when the host's cwd and CLAUDE_PROJECT_DIR stay at the launch checkout),
// else the rule applied to the host cwd (#5467). Every reader below uses it.
const projectDir = resolveSessionProjectDirectory({ sessionId: input.session_id, cwd: input.cwd });
crashCapture.setProject(projectDir);
const safewordDir = `${projectDir}/.safeword`;
const ticketsDir = `${resolveNamespaceRoot(projectDir)}/tickets`;

// Not a safeword project, skip silently
if (!existsSync(safewordDir)) {
  process.exit(0);
}

// Dispatch scenario-handoff Stop unconditionally before any terminating gate
// (usage limit, owed done gate, cumulative artifacts, or planning prerequisites)
// while keeping all hard-block enforcement intact below.
const scenarioQuestionPresented = presentedScenarioQuestion();

// Every state read and write below goes through the identity PostToolUse
// wrote under, so a Codex run without session_id still finds its state (#5633).
const stateIdentity = resolveQualityStateIdentity(input);
// The skill-invocation log is keyed by the raw run session key.
const skillSessionId =
  typeof stateIdentity === 'string' ? stateIdentity : (stateIdentity?.sessionKey ?? undefined);

const stopHookActive = input.stop_hook_active ?? false;

const transcriptFile = input.transcript_path ? Bun.file(input.transcript_path) : undefined;
const lines =
  transcriptFile && (await transcriptFile.exists())
    ? await readBoundedTranscriptLines(transcriptFile)
    : [];

checkUsageLimit(lines);

const ticketInfo = getCurrentTicketInfo(stateIdentity);
const currentPhase = ticketInfo.phase;
const sessionState = readSessionState(projectDir, stateIdentity);
const hadTurnEdit = sessionState?.editedSinceLastStop === true;
function consumeEdit(): void {
  updateSessionState(projectDir, stateIdentity, state => {
    delete state.editedSinceLastStop;
  });
}

// Done runs its own checks. Earlier phases keep the edit pending across hard blocks.
if (hadTurnEdit && currentPhase === 'done') consumeEdit();

try {
  checkCumulativeArtifacts(ticketInfo);
  checkParentProductPlan(ticketInfo);
  const implPlanReason = implPlanPrerequisiteReason(projectDir, ticketInfo);
  if (implPlanReason) hardBlockDone(implPlanReason);
  const architectureReason = architectureReviewReason(projectDir, ticketInfo);
  if (architectureReason) hardBlockDone(architectureReason);
} catch (error) {
  hardBlockDone(
    `Cannot verify the ticket, impl-plan.md or supporting evidence (${String(error)}). Restore the unreadable file and stop again.`,
  );
}

if (currentPhase !== 'done' && scenarioQuestionPresented) {
  if (hadTurnEdit) consumeEdit();
  process.exit(0);
}
/**
 * Check last transcript line for usage limit phrases.
 * Exits with code 1 if found — avoids false positives from conversation content
 * by checking only the final message and capping text length at 200 chars.
 */
function checkUsageLimit(transcriptLines: string[]): void {
  try {
    const lastLine = transcriptLines[transcriptLines.length - 1] ?? '';
    const lastMessage: TranscriptMessage = JSON.parse(lastLine);
    const textContent =
      normalizeContentItems(lastMessage.message?.content)
        .filter(
          (item): item is ContentItem & { text: string } => item.type === 'text' && !!item.text,
        )
        .map(item => item.text)
        .join('') ?? '';
    if (
      textContent.length > 0 &&
      textContent.length < 200 &&
      USAGE_LIMIT_PATTERN.test(textContent)
    ) {
      console.error('Claude usage limit reached. Try again after reset.');
      process.exit(1);
    }
  } catch {
    // Not valid JSON or missing structure - continue with normal processing
  }
}

async function readBoundedTranscriptLines(
  transcriptFile: ReturnType<typeof Bun.file>,
  maxBytes = MAX_TRANSCRIPT_TAIL_BYTES,
): Promise<string[]> {
  const transcriptStart = Math.max(0, transcriptFile.size - maxBytes);
  let transcriptText = await transcriptFile.slice(transcriptStart).text();

  if (transcriptStart > 0) {
    const precedingByte = await transcriptFile.slice(transcriptStart - 1, transcriptStart).text();
    if (precedingByte !== '\n') {
      const firstNewline = transcriptText.indexOf('\n');
      transcriptText = firstNewline === -1 ? '' : transcriptText.slice(firstNewline + 1);
    }
  }

  const trimmedTranscript = transcriptText.trim();
  return trimmedTranscript.length === 0 ? [] : trimmedTranscript.split('\n');
}

function normalizeContentItems(content: ContentItem[] | string | undefined): ContentItem[] {
  if (typeof content === 'string') return [{ type: 'text', text: content }];
  return Array.isArray(content) ? content : [];
}

/**
 * Hard block for done phase — requires specific evidence before Claude can stop.
 * No bypass: stop_hook_active does not skip this check.
 */
function hardBlockDone(reason: string): never {
  console.log(
    JSON.stringify({
      decision: 'block',
      reason: `${reason}\n\n${EXPLAIN_HINT}`,
      systemMessage: EXPLAIN_HINT,
    }),
  );
  process.exit(0);
}

/**
 * Bypassable block — delivers a reason or instruction to Claude via JSON decision:block.
 * The stop_hook_active guard (below) allows one bypass per continuation cycle.
 */
function softBlock(reason: string): never {
  console.log(JSON.stringify({ decision: 'block', reason }));
  process.exit(0);
}

function readDoneFile(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    hardBlockDone(`Cannot read ${path} (${String(error)}). Restore the file and stop again.`);
  }
}

function readEvidence(folder: string): string {
  try {
    return evidenceSnapshot(projectDir, folder);
  } catch (error) {
    hardBlockDone(
      `Cannot read evidence for ${folder} (${String(error)}). Restore the file and stop again.`,
    );
  }
}

function presentedScenarioQuestion(): boolean {
  return (
    claudeScenarioEvent({ ...input, cwd: projectDir, hook_event_name: 'Stop' }).status ===
    'presented'
  );
}

if (currentPhase === 'done') {
  const before = !owedDoneGate && ticketInfo.folder ? readEvidence(ticketInfo.folder) : undefined;
  const isFeature = ticketInfo.type === 'feature';

  // Run tests directly — authoritative external gate, cannot be gamed by prose.
  // An empty test plan leaves verification to the ticket report below.
  const testResult = runTests(projectDir);
  if (!testResult.skipped && !testResult.passed) {
    // Surface a missing-toolchain cause (exit 127), not a misleading red-test verdict.
    if (testResult.toolchainMissing) {
      recordFailure(projectDir, stateIdentity, 'done-gate-toolchain-missing');
      hardBlockDone(
        `Test toolchain not found — dependencies are likely not installed. Install them, then retry.\n\n${testResult.output}`,
      );
    }
    recordFailure(projectDir, stateIdentity, 'done-gate-tests-failed');
    if (testResult.resolutionFailed) {
      hardBlockDone(
        `${testResult.output} Ensure the Safeword CLI is available and its test-plan command works, then retry.`,
      );
    }
    hardBlockDone(`Tests failed. Fix failures before marking done.\n\n${testResult.output}`);
  }

  const featureScenarioVerdict =
    isFeature && ticketInfo.folder
      ? checkFeatureScenarios(projectDir, `${ticketsDir}/${ticketInfo.folder}`)
      : { ok: !isFeature };

  let ledgerContent: string | undefined;
  let wholeTicketPass = false;
  if (ticketInfo.folder) {
    const testDefsPath = `${ticketsDir}/${ticketInfo.folder}/test-definitions.md`;
    if (existsSync(testDefsPath)) {
      ledgerContent = readDoneFile(testDefsPath);
      wholeTicketPass = wholeTicketPassApplies(ledgerContent);
    }
  }

  if (ticketInfo.folder) {
    const verifyPath = `${ticketsDir}/${ticketInfo.folder}/verify.md`;
    const verifyExists = existsSync(verifyPath);
    const verifyContent = verifyExists ? readDoneFile(verifyPath) : '';
    const verifyValid = verifyContent.trim().length > 0;

    if (!verifyValid) {
      recordFailure(projectDir, stateIdentity, 'done-gate-tests-failed');
      hardBlockDone(
        `No valid verify.md found in ticket folder. Run /verify to generate evidence before marking done.`,
      );
    }

    const verifyArtifactStatus = checkVerifyArtifact(verifyContent);
    if (!verifyArtifactStatus.ok) {
      recordFailure(projectDir, stateIdentity, 'done-gate-tests-failed');
      hardBlockDone(verifyArtifactStatus.reason ?? 'verify.md PR scope evidence is invalid.');
    }
  }

  const requiredSkills = requiredSkillsForDone(isFeature, wholeTicketPass);
  if (requiredSkills.length > 0 && !stopHookActive && skillSessionId) {
    const skillCheck = checkSkillInvocations({
      sessionId: skillSessionId,
      required: requiredSkills,
      rootDirectory: projectDir,
    });
    if (!skillCheck.ok) {
      recordFailure(projectDir, stateIdentity, 'done-gate-tests-failed');
      const missingList = skillCheck.missing.map(s => `/${s}`).join(' and ');
      hardBlockDone(
        `Required skill invocation(s) missing in this session: ${missingList}. Run ${missingList} before marking this ticket done. The helper-written log (skill-invocations.log under the project namespace root) proves current-session invocation; hand-written verify.md does not satisfy this gate. If you ran ${missingList} but no session-scoped proof was logged, inline shell execution may have been denied, the fallback helper may not have been run, the client may not have provided a compatible session id, or Bun could not run the installed helper. Check the invocation-log block at the top of the skill and .safeword/hooks/record-skill-invocation.ts.`,
      );
    }
  }

  if (isFeature && !featureScenarioVerdict.ok) {
    recordFailure(projectDir, stateIdentity, 'done-gate-tests-failed');
    hardBlockDone(featureScenarioVerdict.reason ?? 'Feature scenario evidence is incomplete.');
  }

  if (ledgerContent !== undefined) {
    const validation = validateLedger(ledgerContent, createLedgerShaResolver(projectDir));
    if (!validation.ok) {
      recordFailure(projectDir, stateIdentity, 'done-gate-ledger-invalid');
      hardBlockDone(
        `TDD annotation ledger validation failed in test-definitions.md:\n${validation.errors.map(e => `  - ${e}`).join('\n')}`,
      );
    }
  }

  if (owedDoneGate !== undefined) {
    const reason = settleOwedDoneGate(projectDir, stateIdentity, owedDoneGate);
    if (reason) hardBlockDone(reason);
  }

  if (ticketInfo.folder) {
    const currentTicketDirectory = `${ticketsDir}/${ticketInfo.folder}`;
    if (before !== undefined && before !== readEvidence(ticketInfo.folder))
      hardBlockDone(
        'The ticket or its evidence changed during verification. Check the current files and stop again.',
      );
    if (!owedDoneGate?.finish) updateTicketStatus(currentTicketDirectory, 'done', 'done');

    const archDriftNudge = architectureDocumentNudgeForProject(projectDir);
    const donePrefix = archDriftNudge === null ? '' : `${archDriftNudge}\n\n`;

    let directory = currentTicketDirectory;
    const MAX_CASCADE = 10;
    for (let depth = 0; depth < MAX_CASCADE; depth++) {
      const next = findNextWork(directory, ticketsDir);
      if (next.type === 'navigate') {
        const nextInfo = getTicketInfo(projectDir, next.ticketId);
        const nextLabel = nextInfo.slug ? `${nextInfo.slug} (${next.ticketId})` : next.ticketId;
        softBlock(
          `${donePrefix}Ticket complete! Next up: read ${next.ticketDirectory}/ticket.md and begin work on ${nextLabel}.`,
        );
      } else if (next.type === 'cascade-done') {
        updateTicketStatus(next.ticketDirectory, 'done', 'done');
        directory = next.ticketDirectory;
      } else {
        break;
      }
    }

    if (archDriftNudge !== null) softBlock(archDriftNudge);
  }

  process.exit(0);
}

if (stopHookActive || !hadTurnEdit) {
  process.exit(0);
}

const typecheckAdvice = evaluateImplementStopTypecheck({
  projectDirectory: projectDir,
  changedFiles: changedFilesSinceHead(projectDir),
  phase: currentPhase,
});
consumeEdit();
if (typecheckAdvice.advice !== null) {
  softBlock(
    `TypeScript errors reported by the configs covering your changes — advisory, not a block (fix now, or stop and address later). Some may sit in files you did not touch. The done gate still requires a clean typecheck.\n\n${typecheckAdvice.advice}`,
  );
}
