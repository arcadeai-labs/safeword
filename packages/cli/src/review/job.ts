import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { homedir } from 'node:os';
import nodePath from 'node:path';

import { beforePlanReconciliation } from '../../templates/hooks/lib/impl-plan.js';
import { isTestFile } from '../../templates/hooks/lib/project-directory.js';
import { reviewGateAppliesToPhase } from '../../templates/hooks/lib/review-ledger.js';
import { appendWorkLogEntry } from '../../templates/hooks/lib/work-log-stamp.js';
import type { ProgressReporter } from '../cli-protocol/handler.js';
import { createBestEffortByteSink } from '../cli-protocol/policy.js';
import { type CliResult, createResult, type NextAction } from '../cli-protocol/result.js';
import { beforeDeliveryProgress, openDeliveryCells } from '../execution-plan/delivery-checklist.js';
import {
  executionPlanReviewIdentity,
  hasExecutionPlanDeliveryChecklist,
} from '../execution-plan/review-identity.js';
import { resolveTicketsDirectory } from '../utils/configured-paths.js';
import { readFileSafe } from '../utils/fs.js';
import { computeSkipMask, parseHeading } from '../utils/markdown-sections.js';
import { parseTicketMetadata } from '../utils/ticket-metadata.js';
import { retryCommand, reviewStampCommand } from './command.js';
import { REVIEW_AUTHORS } from './contract.js';
import {
  isReviewKind,
  type PriorReview,
  type RedExecutionRequest,
  type ReviewerOutput,
  type ReviewFailure,
  type ReviewKind,
  type ReviewPacket,
  type ReviewPacketFile,
  type SupportedReviewAuthor,
} from './contract.js';
import { hostContinuationCompletion, isPlanningReview } from './coordinator.js';
import {
  addedPatchSpec,
  canRecoverPatchReview,
  closedTicketContext,
  type DeliveryRevision,
  reviewedIntake,
  reviewedRevisions,
  revisionsBeforeProofRefresh,
} from './delivery-revisions.js';
import { validateExecutionPlanOutput } from './execution-plan-output.js';
import { intakeReceipt, needsIndependentIntakeReview } from './intake-receipt.js';
import {
  acceptedLedger,
  beforeTestProgress,
  recordedRows,
  reviewedLedgerCandidates,
} from './ledger-progress.js';
import { type PlanningContractUse, prepareReviewPacket, toReviewPath } from './packet.js';
import {
  createPlanningReviewIdentity,
  generalReviewTicketIdentities,
  productParentContextIdentity,
  semanticTicketIdentity,
  withoutPhaseStamps,
} from './planning-context-identity.js';
import { isPlanningReviewIdentity, type PlanningReviewIdentity } from './planning-role-context.js';
import {
  hasRequiredPlanningEvidence,
  hasValidReviewerOutputBody,
  reconcilePlanContract,
  reviewWorkerRunBoundMs,
} from './runtime.js';
import { beforeScenarioActivation } from './scenario-activation.js';

type ReviewJobState = 'launching' | 'running' | 'completed' | 'failed' | 'canceled';
type WorkerInspection = 'match' | 'mismatch' | 'unavailable';

interface ReviewJobRecord {
  /** Earlier objections actually included in this job's review packet. */
  readonly rechecks?: readonly string[];
  readonly schema_version: 1;
  readonly id: string;
  readonly state: ReviewJobState;
  readonly kind: ReviewKind;
  readonly targets: readonly string[];
  readonly context?: readonly string[];
  readonly execution?: RedExecutionRequest;
  readonly source_fingerprint: string;
  /** What the review judged, apart from edits to its background that `reviewHashes` leaves out. */
  readonly plan_fingerprint?: string;
  readonly open_delivery_cells?: readonly string[];
  readonly recorded_test_rows?: readonly number[];
  readonly review_identity?: PlanningReviewIdentity;
  readonly started_at: string;
  readonly updated_at: string;
  readonly deadline_at?: string;
  readonly pid?: number;
  readonly result?: CliResult;
  readonly integrity?: string;
}

const COURTESY_WAIT_MS = 75_000;
const POLL_INTERVAL_MS = 100;
const WORKER_INSPECTION_INTERVAL_MS = 1000;
const JOB_LOCK_WAIT_MS = 2000;

function jobsDirectory(cwd: string): string {
  return nodePath.join(cwd, '.safeword', 'state', 'reviews');
}

function jobPath(cwd: string, id: string): string {
  if (!isJobId(id)) throw new Error('invalid review job id');
  return nodePath.join(jobsDirectory(cwd), `${id}.json`);
}

function integrityKeyPath(): string {
  const testRoot = process.env.SAFEWORD_REVIEW_KEY_ROOT;
  const stateRoot =
    process.env.NODE_ENV === 'test' && testRoot !== undefined
      ? testRoot
      : (process.env.XDG_STATE_HOME ?? nodePath.join(homedir(), '.local', 'state'));
  return nodePath.join(stateRoot, 'safeword', 'review-integrity.key');
}

/** Whether review jobs can be authenticated without creating observe-time state. */
export function reviewIntegrityKeyExists(): boolean {
  return existsSync(integrityKeyPath());
}

function readOrCreateIntegrityKey(): Buffer {
  const keyPath = integrityKeyPath();
  try {
    return decodeIntegrityKey(readFileSync(keyPath, 'utf8'));
  } catch {
    mkdirSync(nodePath.dirname(keyPath), { recursive: true, mode: 0o700 });
    const key = randomBytes(32);
    try {
      const descriptor = openSync(keyPath, 'wx', 0o600);
      try {
        writeFileSync(descriptor, `${key.toString('hex')}\n`);
      } finally {
        closeSync(descriptor);
      }
      return key;
    } catch (error) {
      if (!isFileExistsError(error)) throw error;
      return decodeIntegrityKey(readFileSync(keyPath, 'utf8'));
    }
  }
}

function decodeIntegrityKey(value: string): Buffer {
  const encoded = value.trim();
  if (!/^[a-f\d]{64}$/u.test(encoded)) throw new Error('invalid review integrity key');
  return Buffer.from(encoded, 'hex');
}

function unsignedRecord(record: ReviewJobRecord): Omit<ReviewJobRecord, 'integrity'> {
  // eslint-disable-next-line sonarjs/no-unused-vars -- destructuring is the typed omission seam
  const { integrity: _integrity, ...unsigned } = record;
  return unsigned;
}

function recordIntegrity(cwd: string, record: ReviewJobRecord): string {
  return createHmac('sha256', readOrCreateIntegrityKey())
    .update(realpathSync.native(cwd))
    .update('\0')
    .update(JSON.stringify(unsignedRecord(record)))
    .digest('hex');
}

function hasValidIntegrity(cwd: string, record: ReviewJobRecord): boolean {
  if (record.integrity === undefined || !/^[a-f\d]{64}$/u.test(record.integrity)) return false;
  try {
    const actual = Buffer.from(record.integrity, 'hex');
    const expected = Buffer.from(recordIntegrity(cwd, record), 'hex');
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function withRecordIntegrity(cwd: string, record: ReviewJobRecord): ReviewJobRecord {
  const unsigned = { ...record, integrity: undefined };
  return { ...unsigned, integrity: recordIntegrity(cwd, unsigned) };
}

export function scenarioDecisionTag(cwd: string, content: string): string {
  return createHmac('sha256', readOrCreateIntegrityKey())
    .update(realpathSync.native(cwd))
    .update('\0scenario-handoff\0')
    .update(content)
    .digest('hex');
}

interface LedgerFingerprintContext {
  readonly context: readonly string[];
  readonly missing: boolean;
}

function ledgerFingerprintContext(
  cwd: string,
  targets: readonly string[],
  context: readonly string[],
  execution?: RedExecutionRequest,
): LedgerFingerprintContext {
  if (execution === undefined) return { context, missing: false };

  const canonicalRoot = realpathSync.native(cwd);
  const ledgerPath = nodePath.resolve(canonicalRoot, execution.ledger);
  if (pathEscapes(canonicalRoot, ledgerPath)) {
    throw new Error(`Executable RED ledger escapes the project: ${execution.ledger}`);
  }

  const missing = !existsSync(ledgerPath);
  const included = [...targets, ...context].some(
    target => nodePath.resolve(canonicalRoot, target) === ledgerPath,
  );
  return {
    context: included || missing ? context : [...context, execution.ledger],
    missing,
  };
}

function legacyScenarioTicketIdentity(content: string): string | undefined {
  const { metadata, body } = parseTicketMetadata(content);
  if (metadata.type !== 'feature' || typeof metadata.phase !== 'string') return undefined;
  return JSON.stringify([
    { ...metadata, phase: undefined, last_modified: undefined },
    withoutPhaseStamps(body),
  ]);
}

function planningFingerprintContext(
  packet: Parameters<typeof productParentContextIdentity>[0],
  planningIdentity: PlanningReviewIdentity | undefined,
): ReadonlyMap<string, string> | undefined {
  // Legacy tickets lack a planning identity. Ignore phase bookkeeping while
  // retaining scope and authored notes, even in the work log.
  if (!planningIdentity && packet.kind === 'scenario-gate') {
    const spec = packet.context_files?.[0];
    if (!spec) return;
    const path = nodePath.join(nodePath.dirname(spec.path), 'ticket.md');
    const ticket = packet.context_files?.find(file => file.path === path);
    if (!ticket) return;
    const identity = legacyScenarioTicketIdentity(ticket.content);
    if (identity !== undefined) return new Map([[path, identity]]);
  }
  if (planningIdentity === undefined) return productParentContextIdentity(packet);
  // The complete identity already binds each role's semantic digest. Hashing its
  // captured raw bytes again would turn cosmetic changes into false staleness.
  return new Map(
    planningIdentity.dependencies.map(source => [source.path, 'planning-role-dependency']),
  );
}

function planningIdentityFingerprint(identity: PlanningReviewIdentity | undefined): string {
  return identity === undefined ? '' : `planning-review-identity-v1\0${JSON.stringify(identity)}\0`;
}

function representationDomain(packet: ReviewPacket): string {
  return packet.logical_files.some(file => file.representation !== undefined)
    ? 'represented-review-packet-v1\0'
    : '';
}

function fileFingerprint(file: ReviewPacketFile, content: string, domain: string): string {
  // Normal packets retain their historical identity. Represented packets use
  // a distinct domain and unambiguous framing for every file, including context.
  return domain === ''
    ? `${file.path}\0${content}`
    : JSON.stringify({ path: file.path, content, representation: file.representation });
}

// Documents, including scenarios, state what was agreed. Any other attached file is code the work
// may change.
const DOCUMENT = /\.(?:mdx?|feature|txt|rst|adoc)$/iu;

/**
 * Hash everything a review read, and separately what it judged. A planning review does not judge
 * the code it read as background. A general review judges a background ticket by its meaning.
 */
function reviewHashes(packet: ReviewPacket, domain: string) {
  const isPlanning = isPlanningReview(packet.kind);
  const tickets = generalReviewTicketIdentities(packet);
  const all = createHash('sha256');
  const plan = createHash('sha256');
  const add = (part: string, planPart = part) => {
    all.update(part);
    plan.update(planPart);
  };
  /** What was judged in a background file, when that is less than everything it says. */
  const judgedBackground = (file: ReviewPacketFile): string | undefined => {
    if (isPlanning) return DOCUMENT.test(file.path) ? undefined : file.path;
    const ticket = tickets.get(file.path);
    return ticket && fileFingerprint(file, ticket, domain);
  };
  return {
    add,
    addFile: (section: 'targets' | 'context', file: ReviewPacketFile, content: string) => {
      const part = fileFingerprint(file, content, domain);
      add(part, (section === 'context' && judgedBackground(file)) || part);
      add('\0');
    },
    digest: () => ({
      fingerprint: all.digest('hex'),
      planFingerprint:
        isPlanning || packet.kind === 'quality-review' ? plan.digest('hex') : undefined,
    }),
  };
}

interface FilePreimage {
  readonly path: string;
  readonly content: string;
  readonly files?: Record<string, string>;
  readonly recordedRows?: number[];
}

function packetWithFilePreimage(
  cwd: string,
  packet: ReviewPacket,
  preimage: FilePreimage | undefined,
): ReviewPacket {
  if (preimage === undefined) return packet;
  const restore = (file: ReviewPacketFile): ReviewPacketFile => {
    const name = nodePath.normalize(file.path);
    if (name === preimage.path) return { ...file, content: preimage.content };
    const digest = preimage.files?.[name];
    if (!digest || scenarioTicketDigest(file.content) === digest) return file;
    const content = acceptedLedger(cwd, preimage.path, name, file.content, {
      digest,
      recordedRows: preimage.recordedRows,
    });
    return content === undefined ? file : { ...file, content };
  };
  return {
    ...packet,
    logical_files: packet.logical_files.map(file => restore(file)),
    context_files: packet.context_files?.map(file => restore(file)),
  };
}

function preimageContent(file: ReviewPacketFile, preimages?: ReadonlyMap<string, string>) {
  return preimages?.get(file.path) ?? file.content;
}

function packetBeforeActivation(cwd: string, packet: ReviewPacket): ReviewPacket {
  const source = packet.planning_context?.dependencies.find(item => item.role === 'scenarios');
  const files = [...packet.logical_files, ...(packet.context_files ?? [])];
  const scenarios = files.filter(file =>
    source ? file.path === source.path : file.path.endsWith('.feature'),
  );
  const [file] = scenarios;
  if (scenarios.length !== 1 || !file) return packet;
  const content = beforeScenarioActivation(cwd, file.path, file.content);
  return content === undefined
    ? packet
    : packetWithFilePreimage(cwd, packet, { path: file.path, content });
}

function reviewedExecutionPlan(kind: ReviewKind, packet: ReviewPacket) {
  return kind === 'plan-execution'
    ? packet.logical_files.find(file => hasExecutionPlanDeliveryChecklist(file.content))
    : undefined;
}

function scenarioLedger(packet: ReviewPacket): ReviewPacketFile | undefined {
  if (packet.kind === 'plan-execution') {
    // Execution review also reads the ticket's ledger, but as context.
    const plan = packet.logical_files[0];
    if (!plan) return;
    const ledger = nodePath.posix.join(nodePath.posix.dirname(plan.path), 'test-definitions.md');
    return packet.context_files?.find(file => file.path === ledger);
  }
  if (packet.kind !== 'scenario-gate') return;
  const ledgers = packet.logical_files.filter(
    file => nodePath.basename(file.path) === 'test-definitions.md',
  );
  return ledgers.length === 1 ? ledgers[0] : undefined;
}

function scenarioRows(packet: ReviewPacket) {
  const ledger = scenarioLedger(packet);
  return ledger && recordedRows(ledger.content);
}

/** Whether the ticket beside a reviewed file has reached the phases that build and close it. */
function isBuilding(cwd: string, reviewed: string): boolean {
  const ticket = nodePath.resolve(cwd, nodePath.dirname(reviewed), 'ticket.md');
  if (!existsSync(ticket)) return false;
  const { phase } = parseTicketMetadata(readFileSync(ticket, 'utf8')).metadata;
  return ['implement', 'verify', 'done'].includes(String(phase));
}

// Manual handoffs have no signed owner decision to supply the original rows.
// Once implementation starts, try the same progress projection against the
// signed review. Dispatch and the scenario decision still use the saved bytes.
function beforeScenarioProgress(packet: ReviewPacket, progress?: ProgressPoint): ReviewPacket {
  if (progress?.reviewedLedger === undefined) return packet;
  const { cwd, reviewedLedger: content } = progress;
  const ledger = scenarioLedger(packet);
  if (!ledger || !isBuilding(cwd, ledger.path)) return packet;
  return packetWithFilePreimage(cwd, packet, { path: nodePath.normalize(ledger.path), content });
}

function reviewIdentity(
  cwd: string,
  kind: ReviewKind,
  targets: readonly string[],
  context: readonly string[],
  options: {
    readonly execution?: RedExecutionRequest;
    readonly planningContractUse: PlanningContractUse;
    readonly filePreimage?: FilePreimage;
    readonly beforeActivation?: boolean;
    /** Git content before validated mechanical closure edits. */
    readonly closurePreimages?: ReadonlyMap<string, string>;
    readonly beforeProgress?: ProgressPoint;
  },
): {
  fingerprint: string;
  planFingerprint?: string;
  excludedTargets: readonly string[];
  reviewIdentity?: PlanningReviewIdentity;
  deliveryPlan?: ReviewPacketFile;
  ledger?: ReviewPacketFile;
  testRows?: number[];
} {
  const { execution, planningContractUse } = options;
  // A GREEN receipt is bound to the reviewed scenario's ledger block, not just
  // its human-readable label. Other scenarios share this progress ledger, so
  // their later GREEN/REFACTOR updates are outputs rather than proof inputs.
  const ledger = ledgerFingerprintContext(cwd, targets, context, execution);
  const prepared = prepareReviewPacket(cwd, kind, targets, ledger.context, {
    allowMissingExecutableRedAttestation: true,
    planningContractUse,
  });
  try {
    const captured = beforeScenarioProgress(
      packetWithFilePreimage(cwd, prepared.packet, options.filePreimage),
      options.beforeProgress,
    );
    const packet = options.beforeActivation ? packetBeforeActivation(cwd, captured) : captured;
    const planningIdentity = createPlanningReviewIdentity(packet);
    const projectedContext = planningFingerprintContext(packet, planningIdentity);
    const domain = representationDomain(prepared.packet);
    const hashes = reviewHashes(packet, domain);
    hashes.add(domain);
    hashes.add(`kind\0${kind}\0`);
    hashes.add(planningIdentityFingerprint(planningIdentity));
    if (execution !== undefined) hashes.add(`execution\0${JSON.stringify(execution)}\0`);
    if (ledger.missing) hashes.add('ledger\0missing\0');
    const executionPlanTarget = reviewedExecutionPlan(kind, prepared.packet);
    const executionPlanFingerprint =
      executionPlanTarget === undefined
        ? undefined
        : executionPlanReviewIdentity(executionPlanTarget.content, cwd);
    let testRows = scenarioRows(packet);
    for (const [section, files] of [
      ['targets', packet.logical_files],
      ['context', packet.context_files ?? []],
    ] as const) {
      hashes.add(`${section}\0${files.length}\0`);
      for (const file of files) {
        const scenario = executableRedScenarioForFile(cwd, file.path, execution);
        const source = preimageContent(file, options.closurePreimages);
        const content = reviewFingerprintContent(section, file.path, source, {
          projectedContext,
          executionPlanTargetPath: executionPlanTarget?.path,
          executionPlanFingerprint,
          executableRedScenario: scenario,
          progress: options.beforeProgress,
        });
        if (scenario) testRows = recordedRows(content);
        hashes.addFile(section, file, content);
      }
    }
    return {
      ...hashes.digest(),
      excludedTargets: prepared.excludedTargets,
      reviewIdentity: planningIdentity,
      deliveryPlan: deliveryPlanContext(cwd, execution, packet),
      ledger: scenarioLedger(packet),
      testRows,
    };
  } finally {
    prepared.cleanup();
  }
}

function deliveryPlanContext(
  cwd: string,
  execution: RedExecutionRequest | undefined,
  packet: ReviewPacket,
): ReviewPacketFile | undefined {
  if (!execution || nodePath.basename(execution.ledger) !== 'test-definitions.md') return undefined;
  const plan = nodePath.resolve(cwd, nodePath.dirname(execution.ledger), 'execution-plan.md');
  return packet.context_files?.find(file => nodePath.resolve(cwd, file.path) === plan);
}

interface ProgressPoint {
  /** The ledger as it may have been reviewed, before recording test progress. */
  readonly reviewedLedger?: string;
  readonly cwd: string;
  readonly keepRed: boolean;
  readonly recorded?: readonly number[];
  readonly plan?: string;
  readonly cells?: readonly string[];
}

interface ReviewFingerprintOptions {
  readonly projectedContext?: ReadonlyMap<string, string>;
  readonly executionPlanTargetPath?: string;
  readonly executionPlanFingerprint?: string;
  readonly executableRedScenario?: string;
  readonly progress?: ProgressPoint;
}

function reviewFingerprintContent(
  section: 'targets' | 'context',
  path: string,
  content: string,
  options: ReviewFingerprintOptions,
): string {
  if (
    section === 'targets' &&
    path === options.executionPlanTargetPath &&
    options.executionPlanFingerprint !== undefined
  ) {
    return options.executionPlanFingerprint;
  }
  if (options.executableRedScenario !== undefined) {
    return executableRedLedgerIdentity(content, options.executableRedScenario, options.progress);
  }
  if (section !== 'context') return content;
  if (options.progress?.plan === path)
    return beforeDeliveryProgress(content, options.progress.cells);
  return options.projectedContext?.get(path) ?? content;
}

function executableRedScenarioForFile(
  cwd: string,
  file: string,
  execution: RedExecutionRequest | undefined,
): string | undefined {
  if (execution === undefined) return undefined;
  return nodePath.resolve(cwd, file) === nodePath.resolve(cwd, execution.ledger)
    ? execution.scenario
    : undefined;
}

interface LedgerHeading {
  readonly index: number;
  readonly level: number;
  readonly text: string;
  readonly line: string;
}

function ledgerHeadings(lines: readonly string[], skipped: readonly boolean[]): LedgerHeading[] {
  return lines.flatMap((line, index) => {
    if (skipped.at(index) === true) return [];
    const heading = parseHeading(line);
    return heading === undefined ? [] : [{ index, line, ...heading }];
  });
}

function executableRedLedgerIdentity(
  content: string,
  scenario: string,
  progress?: ProgressPoint,
): string {
  const lines = content.split('\n');
  const skipped = computeSkipMask(lines);
  const headings = ledgerHeadings(lines, skipped);
  const featureSources = lines.filter(
    (line, index) =>
      skipped.at(index) !== true && /^\s*(?:\*\*)?Feature source:(?:\*\*)?\s*`[^`]+`/iu.test(line),
  );
  const matches = headings.filter(heading => heading.text === scenario);

  // Missing or duplicate bindings are ambiguous. Hash the whole ledger so no
  // normalization can make a stale receipt look current.
  if (matches.length !== 1) return content;
  const [match] = matches;
  if (match === undefined) return content;
  const end =
    headings.find(heading => heading.index > match.index && heading.level <= match.level)?.index ??
    lines.length;
  const parent = headings.findLast(
    heading => heading.index < match.index && heading.level < match.level,
  );
  const rule = parent?.text.startsWith('Rule:') === true ? parent.line : undefined;
  const identity = [
    ...featureSources,
    ...(rule === undefined ? [] : [rule]),
    ...lines.slice(match.index, end),
  ].join('\n');
  return progress
    ? beforeTestProgress(progress.cwd, identity, progress.keepRed, progress.recorded)
    : identity;
}

function pathEscapes(root: string, candidate: string): boolean {
  const relative = nodePath.relative(root, candidate);
  return (
    relative === '..' || relative.startsWith(`..${nodePath.sep}`) || nodePath.isAbsolute(relative)
  );
}

function writeJob(cwd: string, record: ReviewJobRecord): ReviewJobRecord {
  const secured = withRecordIntegrity(cwd, record);
  if (!isReviewJobRecord(secured)) throw new Error('invalid review job record');
  const directory = jobsDirectory(cwd);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const destination = jobPath(cwd, secured.id);
  const temporary = `${destination}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(secured)}\n`, { mode: 0o600 });
  renameSync(temporary, destination);
  return secured;
}

function withJobLock<T>(cwd: string, id: string, operation: () => T): T {
  return withFileLock(`${jobPath(cwd, id)}.lock`, operation);
}

export function withFileLock<T>(lock: string, operation: () => T): T {
  const deadline = Date.now() + JOB_LOCK_WAIT_MS;
  let descriptor: number | undefined;
  while (descriptor === undefined) {
    try {
      descriptor = openSync(lock, 'wx', 0o600);
      try {
        writeFileSync(descriptor, String(process.pid));
      } catch (error) {
        closeSync(descriptor);
        descriptor = undefined;
        try {
          unlinkSync(lock);
        } catch {
          // The failed lock may already have been removed.
        }
        throw error;
      }
    } catch (error) {
      if (!isFileExistsError(error) || Date.now() >= deadline) throw error;
      recoverStaleLock(lock);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
  try {
    return operation();
  } finally {
    const ownedLock = fstatSync(descriptor);
    closeSync(descriptor);
    try {
      const currentLock = statSync(lock);
      if (currentLock.dev === ownedLock.dev && currentLock.ino === ownedLock.ino) unlinkSync(lock);
    } catch {
      // A stale-lock recovery may already have removed this lock.
    }
  }
}

function recoverStaleLock(lock: string): void {
  try {
    const inspected = statSync(lock);
    const owner = Number(readFileSync(lock, 'utf8'));
    const invalidOwnerIsOld =
      !isProcessId(owner) && Date.now() - statSync(lock).mtimeMs >= JOB_LOCK_WAIT_MS;
    if ((isProcessId(owner) && !processExists(owner)) || invalidOwnerIsOld) {
      const current = statSync(lock);
      if (current.dev === inspected.dev && current.ino === inspected.ino) unlinkSync(lock);
    }
  } catch {
    // Another process may have released or replaced the lock while inspecting it.
  }
}

function isFileExistsError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'EEXIST';
}

function updateActiveJob(
  cwd: string,
  id: string,
  update: (record: ReviewJobRecord) => ReviewJobRecord,
): ReviewJobRecord {
  return withJobLock(cwd, id, () => {
    const latest = readJob(cwd, id);
    if (latest.state !== 'launching' && latest.state !== 'running') return latest;
    const next = update(latest);
    return writeJob(cwd, next);
  });
}

function isReviewJobRecord(value: unknown): value is ReviewJobRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return hasReviewJobIdentity(candidate) && hasReviewJobLifecycle(candidate);
}

function hasMatchingPlanningIdentity(candidate: Record<string, unknown>): boolean {
  const identity = candidate.review_identity;
  if (identity === undefined) return true;
  return (
    isPlanningReviewIdentity(identity) &&
    identity.review_kind === candidate.kind &&
    JSON.stringify(identity.targets.map(target => target.path)) ===
      JSON.stringify(candidate.targets)
  );
}

function hasValidProgress(candidate: Record<string, unknown>): boolean {
  return (
    isOptional(candidate.rechecks, isStringArray) &&
    isOptional(candidate.plan_fingerprint, value => typeof value === 'string') &&
    isOptional(candidate.open_delivery_cells, isStringArray) &&
    isOptional(
      candidate.recorded_test_rows,
      rows => Array.isArray(rows) && rows.every(row => Number.isSafeInteger(row)),
    )
  );
}

function hasReviewJobIdentity(candidate: Record<string, unknown>): boolean {
  const hasStrings = ['id', 'source_fingerprint', 'started_at', 'updated_at'].every(
    key => typeof candidate[key] === 'string',
  );
  return (
    candidate.schema_version === 1 &&
    hasStrings &&
    isStringArray(candidate.targets) &&
    isOptional(candidate.context, isStringArray) &&
    hasValidProgress(candidate) &&
    hasMatchingPlanningIdentity(candidate) &&
    (candidate.kind === 'executable-red'
      ? isRedExecutionRequest(candidate.execution)
      : candidate.execution === undefined) &&
    isOptional(
      candidate.deadline_at,
      value => typeof value === 'string' && Number.isFinite(Date.parse(value)),
    ) &&
    isReviewKind(candidate.kind)
  );
}

function isRedExecutionRequest(value: unknown): value is RedExecutionRequest {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return (
    ['scenario', 'ledger', 'cwd', 'expectedFailure'].every(
      key => typeof candidate[key] === 'string' && candidate[key].length > 0,
    ) &&
    isStringArray(candidate.argv) &&
    candidate.argv.length > 0 &&
    ['pure-contract', 'simulated-host', 'local-live-host', 'external-live-host'].includes(
      candidate.evidenceClass as string,
    ) &&
    Number.isSafeInteger(candidate.timeoutMs) &&
    (candidate.timeoutMs as number) > 0 &&
    isOptional(candidate.temporaryBreak, what => typeof what === 'string' && what.length > 0)
  );
}

function hasReviewJobLifecycle(candidate: Record<string, unknown>): boolean {
  if (!isJobState(candidate.state)) return false;
  switch (candidate.state) {
    case 'launching':
    case 'running': {
      return isProcessId(candidate.pid) && candidate.result === undefined;
    }
    case 'completed': {
      return isCoherentTerminalResult(candidate, false);
    }
    case 'failed': {
      return isCoherentTerminalResult(candidate, true);
    }
    case 'canceled': {
      return candidate.result === undefined;
    }
  }
}

function isCoherentTerminalResult(candidate: Record<string, unknown>, failed: boolean): boolean {
  return (
    isCliResult(candidate.result) &&
    (candidate.result.state === 'failed') === failed &&
    hasContinuationJobIdentity(candidate) &&
    typeof candidate.integrity === 'string'
  );
}

// eslint-disable-next-line complexity -- Persisted continuation identity must bind the packet to this planning job.
function hasContinuationJobIdentity(record: Record<string, unknown>): boolean {
  const result = plainRecord(record.result);
  const data = plainRecord(result?.data);
  if (data?.status !== 'continuation_required') return true;
  const continuation = plainRecord(data.continuation);
  const packet = plainRecord(continuation?.packet);
  const logicalFiles = packet?.logical_files;
  const targets = record.targets;
  return (
    packet?.kind === record.kind &&
    (record.kind === 'scenario-gate' ||
      record.kind === 'plan-implementation' ||
      record.kind === 'plan-execution' ||
      (record.kind === 'quality-review' && packet?.planning_phase === 'product-plan')) &&
    Array.isArray(targets) &&
    Array.isArray(logicalFiles) &&
    JSON.stringify(logicalFiles.map(file => plainRecord(file)?.path)) === JSON.stringify(targets)
  );
}

function isOptional(value: unknown, predicate: (candidate: unknown) => boolean): boolean {
  return value === undefined || predicate(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string');
}

function isProcessId(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) > 1;
}

function isJobState(value: unknown): value is ReviewJobState {
  return ['launching', 'running', 'completed', 'failed', 'canceled'].includes(String(value));
}

function isCliResult(value: unknown): value is CliResult {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  const state = candidate.state;
  const effects = candidate.effects;
  const data = candidate.data;
  const expectedOk = state !== 'failed';
  const expectedChanged = state === 'changed';
  const hasHeader =
    candidate.schemaVersion === 1 &&
    candidate.ok === expectedOk &&
    candidate.changed === expectedChanged;
  const hasState = ['healthy', 'changed', 'action_required', 'failed'].includes(String(state));
  const hasArrays = ['findings', 'errors', 'recovery', 'nextActions'].every(key =>
    Array.isArray(candidate[key]),
  );
  return (
    hasHeader && hasState && hasArrays && isEffects(effects) && isReviewResultData(data, state)
  );
}

function isEffects(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return ['files', 'packages', 'configuration', 'network', 'destructive'].every(key =>
    Array.isArray((value as Record<string, unknown>)[key]),
  );
}

function isReviewResultData(value: unknown, state: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const data = value as Record<string, unknown>;
  if (!['review run', 'review status'].includes(String(data.command))) return false;
  if (typeof data.status !== 'string') return false;
  if (data.command === 'review status') return ['failed', 'stale'].includes(data.status);
  if (data.status === 'continuation_required') return isContinuationResultData(data, state);
  if (data.status !== 'approved' && data.status !== 'changes_requested')
    return ['blocked', 'existing_route', 'failed', 'stale'].includes(data.status);
  return isCompletedReviewData(data, state);
}

// eslint-disable-next-line complexity -- Every required field is part of the sealed continuation contract.
function isContinuationResultData(data: Record<string, unknown>, state: unknown): boolean {
  const continuation = plainRecord(data.continuation);
  const packet = plainRecord(continuation?.packet);
  const files = packet?.logical_files;
  return (
    state === 'action_required' &&
    data.review_policy === 'prefer' &&
    data.independence === 'none' &&
    REVIEW_AUTHORS.includes(data.author_agent as SupportedReviewAuthor) &&
    ['fresh-context', 'self-review'].includes(String(continuation?.tier)) &&
    typeof continuation?.instructions === 'string' &&
    continuation.instructions.length > 0 &&
    packet?.schema_version === 1 &&
    typeof packet.dispatch_id === 'string' &&
    packet.dispatch_id.length > 0 &&
    Array.isArray(files) &&
    files.length > 0 &&
    files.every(
      file =>
        typeof plainRecord(file)?.path === 'string' &&
        typeof plainRecord(file)?.content === 'string',
    ) &&
    hasExhaustedRoutesForHostContinuation(data.review_routes)
  );
}

function hasExhaustedRoutesForHostContinuation(value: unknown): boolean {
  // Any planning review that no reviewer completed may continue on the host;
  // the routes are retained as evidence of what was tried, not as a gate.
  return Array.isArray(value) && value.every(route => plainRecord(route) !== undefined);
}

function isCompletedReviewData(data: Record<string, unknown>, state: unknown): boolean {
  const output = data.reviewer_output;
  if (typeof output !== 'object' || output === null || Array.isArray(output)) return false;
  const reviewer = output as Record<string, unknown>;
  const verdict = data.status === 'approved' ? 'approve' : 'request_changes';
  return (
    hasReviewerIdentity(reviewer) &&
    reviewer.verdict === verdict &&
    typeof reviewer.summary === 'string' &&
    Array.isArray(reviewer.findings) &&
    state === (data.status === 'approved' ? 'healthy' : 'action_required')
  );
}

function hasReviewerIdentity(reviewer: Record<string, unknown>): boolean {
  return (
    typeof reviewer.dispatch_id === 'string' &&
    reviewer.dispatch_id.length > 0 &&
    (REVIEW_AUTHORS as readonly string[]).includes(String(reviewer.reviewer_agent))
  );
}

function readJob(cwd: string, id: string): ReviewJobRecord {
  const parsed: unknown = JSON.parse(readFileSync(jobPath(cwd, id), 'utf8'));
  if (!isReviewJobRecord(parsed) || parsed.id !== id || !hasValidIntegrity(cwd, parsed))
    throw new Error('invalid review job record');
  return parsed;
}

function plainRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function authenticatedTerminalReceipt(
  cwd: string,
  id: string,
):
  | {
      readonly kind: ReviewKind;
      readonly targets: readonly string[];
      readonly result: unknown;
    }
  | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(jobPath(cwd, id), 'utf8'));
    const candidate = plainRecord(parsed);
    if (
      candidate?.id !== id ||
      candidate.state !== 'completed' ||
      !hasReviewJobIdentity(candidate) ||
      !hasValidIntegrity(cwd, candidate as unknown as ReviewJobRecord)
    ) {
      return undefined;
    }
    return {
      kind: candidate.kind as ReviewKind,
      targets: candidate.targets as readonly string[],
      result: candidate.result,
    };
  } catch {
    return undefined;
  }
}

/** Read authenticated terminal receipt data without requiring a valid reviewer payload. */
function authenticatedReviewReceiptData(
  cwd: string,
  id: string,
): Record<string, unknown> | undefined {
  const receipt = authenticatedTerminalReceipt(cwd, id);
  const result = plainRecord(receipt?.result);
  const data = plainRecord(result?.data);
  if (receipt === undefined || data === undefined) return undefined;
  return {
    ...data,
    review_id: id,
    review_kind: receipt.kind,
    review_targets: receipt.targets,
  };
}

function pendingResult(record: ReviewJobRecord): CliResult {
  return createResult({
    state: 'action_required',
    findings: [
      {
        code: 'REVIEW_PENDING',
        message:
          record.kind === 'quality-review' &&
          record.review_identity?.targets.length === 1 &&
          record.review_identity.targets[0]?.path.endsWith('/spec.md')
            ? 'The Product Plan review is pending. Stay in intake. Run the returned status command before writing scenarios, tests, or code.'
            : 'The independent review is still working in the background. Collect its result when it finishes.',
        severity: 'info',
      },
    ],
    nextActions: [
      {
        command: reviewStatusCommand(record.id),
        mutates: false,
        requiresHuman: false,
      },
    ],
    data: {
      command: 'review run',
      status: 'pending',
      review_id: record.id,
      started_at: record.started_at,
    },
  });
}

function shellQuote(value: string): string {
  if (/^[\w./-]+$/u.test(value)) return value;
  return `'${value.replaceAll("'", "'\"'\"'")}'`;
}

function reviewStatusCommand(id: string): string {
  return `${shellQuote(process.execPath)} ${shellQuote(cliEntrypoint())} review status ${id}`;
}

/**
 * Planning sources whose recorded digest differs from the current identity, so
 * a stale result can say what changed instead of sending the agent to diff
 * files itself (issue #5766). Empty when either identity is unavailable.
 */
export function changedPlanningSources(
  recorded: PlanningReviewIdentity | undefined,
  current: PlanningReviewIdentity | undefined,
): readonly string[] {
  if (recorded === undefined || current === undefined) return [];
  const before = planningSourceDigests(recorded);
  const after = planningSourceDigests(current);
  return [...new Set([...before.keys(), ...after.keys()])].filter(
    key => before.get(key) !== after.get(key),
  );
}

function planningSourceDigests(identity: PlanningReviewIdentity): ReadonlyMap<string, string> {
  return new Map([
    ...identity.targets.map(target => [`target ${target.path}`, target.digest] as const),
    ...identity.dependencies.map(
      source => [`${source.role} ${source.path}`, source.semantic_digest] as const,
    ),
  ]);
}

function staleMessage(changed: readonly string[]): string {
  return changed.length === 0
    ? 'The reviewed source changed after this review started; run a fresh review.'
    : `The reviewed source changed after this review started (${changed.join(', ')}); run a fresh review.`;
}

function staleResult(
  record: ReviewJobRecord,
  changed: readonly string[] = [],
  replacement?: string,
): CliResult {
  return createResult({
    state: 'action_required',
    findings: [
      {
        code: 'REVIEW_STALE',
        message: replacement
          ? `This review is stale. Collect review ${replacement}, which already covers the current change.`
          : staleMessage(changed),
        severity: 'warning',
      },
    ],
    nextActions: [
      {
        command: replacement
          ? reviewStatusCommand(replacement)
          : retryCommand(record.kind, record.targets, record.context, record.execution),
        mutates: !replacement,
        requiresHuman: false,
      },
    ],
    data: {
      command: 'review status',
      status: 'stale',
      review_id: record.id,
      ...(record.review_identity !== undefined && { review_identity: record.review_identity }),
    },
  });
}

function currentResult(cwd: string, record: ReviewJobRecord): CliResult {
  if (isActiveJobPastDeadline(record)) return failTimedOutJob(cwd, record);
  if (record.state === 'launching') {
    if (record.pid !== undefined && processExists(record.pid)) return pendingResult(record);
    return failExitedJob(cwd, record);
  }
  if (record.state === 'running') {
    if (workerDefinitelyMismatches(record)) {
      return failExitedJob(cwd, record);
    }
    return pendingResult(record);
  }
  return terminalResult(cwd, record);
}

function isActiveJobPastDeadline(record: ReviewJobRecord): boolean {
  if (record.state !== 'launching' && record.state !== 'running') return false;
  const deadline = record.deadline_at === undefined ? NaN : Date.parse(record.deadline_at);
  return Number.isFinite(deadline) && Date.now() >= deadline;
}

function failActiveJob(
  cwd: string,
  record: ReviewJobRecord,
  error: { readonly code: string; readonly message: string },
): CliResult {
  const failed = createResult({
    state: 'failed',
    errors: [{ code: error.code, message: error.message, retryable: true }],
    data: { command: 'review status', status: 'failed', review_id: record.id },
  });
  const latest = updateActiveJob(cwd, record.id, current => ({
    ...current,
    state: 'failed',
    result: failed,
    updated_at: new Date().toISOString(),
  }));
  return latest.state === 'failed' && latest.result === failed
    ? failed
    : terminalResult(cwd, latest);
}

function failTimedOutJob(cwd: string, record: ReviewJobRecord): CliResult {
  if (record.pid !== undefined && inspectReviewWorker(record.pid, record.id) === 'match') {
    terminateReviewWorker(record.pid);
  }
  return failActiveJob(cwd, record, {
    code: 'REVIEW_WORKER_TIMED_OUT',
    message: 'The background review worker exceeded its deadline before recording a result.',
  });
}

function failExitedJob(cwd: string, record: ReviewJobRecord): CliResult {
  return failActiveJob(cwd, record, {
    code: 'REVIEW_WORKER_EXITED',
    message: 'The background review worker exited before recording a result.',
  });
}

// A signed acceptance may append exactly one decision to its reviewed ticket.
// Restore the authenticated preimage only while checking the reviews it names.
interface ScenarioDecisionPreimage {
  ticket: string;
  stage: string;
  logged?: string;
  originalTicket?: string;
  recordedRows?: number[];
  revision?: { ids?: string[]; files?: Record<string, string> };
}

function scenarioTicketDigest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function scenarioPreimageMatches(
  decision: ScenarioDecisionPreimage,
  ticket: string,
  record: ReviewJobRecord,
): boolean {
  if (decision.ticket !== ticket || !['recording', 'accepted'].includes(decision.stage))
    return false;
  if (!decision.revision?.ids?.includes(record.id) || typeof decision.originalTicket !== 'string')
    return false;
  return scenarioTicketDigest(decision.originalTicket) === decision.revision.files?.[ticket];
}

// A false result means the signed state is absent or invalid.
// eslint-disable-next-line sonarjs/function-return-type -- false is the fail-closed sentinel.
function ticketPreimageForReview(cwd: string, ticket: string, record: ReviewJobRecord) {
  try {
    const key = createHash('sha256').update(ticket).digest('hex');
    const file = nodePath.join(cwd, '.safeword/state/scenario-handoff', key, 'decision.json');
    const envelope = JSON.parse(readFileSync(file, 'utf8')) as { body: string; tag: string };
    if (
      typeof envelope.body !== 'string' ||
      scenarioDecisionTag(cwd, envelope.body) !== envelope.tag
    )
      return false;
    const decision = JSON.parse(envelope.body) as ScenarioDecisionPreimage;
    const current = readFileSync(nodePath.join(cwd, ticket), 'utf8');
    if (!scenarioPreimageMatches(decision, ticket, record) || decision.originalTicket === undefined)
      return false;
    return {
      // Signed file keys use native separators, including for the ticket itself.
      path: ticket,
      // Only undo the exact acceptance edit. After a phase change, the existing
      // planning identity must validate the current ticket, including its scope.
      content:
        scenarioTicketDigest(current) === decision.logged ? decision.originalTicket : current,
      files: decision.revision?.files,
      recordedRows: decision.recordedRows,
      originalTicket: decision.originalTicket,
      stage: decision.stage,
      logged: decision.logged,
      ids: decision.revision?.ids,
    };
  } catch {
    return false;
  }
}

type AcceptedScenarioPreimage = Exclude<ReturnType<typeof acceptedScenarioTicketPreimage>, false>;

export function scenarioAcceptanceTicket(
  original: string,
  [specialist, general]: readonly string[],
): string {
  const reviewIds = general
    ? `Specialist ${specialist}, general ${general}.`
    : `Specialist ${specialist}.`;
  return appendWorkLogEntry(
    original,
    `- Human decision: operator approved the reviewed scenarios. ${reviewIds}`,
  );
}

function repairTicketMatches(
  cwd: string,
  record: ReviewJobRecord,
  accepted: AcceptedScenarioPreimage,
): boolean {
  if (accepted.stage !== 'accepted' || !accepted.ids || !accepted.logged) return false;
  const ticket = readFileSync(nodePath.join(cwd, accepted.path), 'utf8');
  if (parseTicketMetadata(ticket).metadata.phase !== 'implement') return false;
  const logged = scenarioAcceptanceTicket(accepted.originalTicket, accepted.ids);
  if (scenarioTicketDigest(logged) !== accepted.logged) return false;
  if (record.review_identity)
    return (
      semanticTicketIdentity(ticket, record.kind) ===
      semanticTicketIdentity(accepted.originalTicket, record.kind)
    );
  const prior = legacyScenarioTicketIdentity(logged);
  return prior !== undefined && legacyScenarioTicketIdentity(ticket) === prior;
}

function supportingSources(root: string, record: ReviewJobRecord) {
  const canonical = (file: string) =>
    nodePath.relative(root, realpathSync.native(nodePath.resolve(root, file)));
  const sources = new Set(
    (record.context ?? []).map(file => canonical(file)).filter(file => !DOCUMENT.test(file)),
  );
  for (const target of record.targets) sources.delete(canonical(target));
  const dependencies = record.review_identity?.dependencies ?? [];
  for (const dependency of dependencies) sources.delete(canonical(dependency.path));
  return sources;
}

function repairFilesFromAcceptance(
  cwd: string,
  record: ReviewJobRecord,
  accepted: AcceptedScenarioPreimage,
): readonly string[] {
  if (!accepted.files) return [];
  const root = realpathSync.native(cwd);
  const sources = supportingSources(root, record);
  const tests = Object.keys(accepted.files).filter(
    file => sources.has(file) && isTestFile(toReviewPath(file)),
  );
  let changed = false;
  for (const [file, digest] of Object.entries(accepted.files)) {
    if (file === accepted.path) continue;
    const absolute = realpathSync.native(nodePath.resolve(root, file));
    if (pathEscapes(root, absolute) || nodePath.relative(root, absolute) !== file) return [];
    const content = readFileSync(absolute, 'utf8');
    if (scenarioTicketDigest(content) === digest) continue;
    if (
      acceptedLedger(cwd, accepted.path, file, content, {
        digest,
        recordedRows: accepted.recordedRows,
      }) !== undefined
    )
      continue;
    // A changed review target or planning dependency invalidates the entire exception.
    if (!sources.has(file)) return [];
    changed = true;
  }
  return changed ? tests : [];
}

function approvedScenarioRecord(record: ReviewJobRecord): boolean {
  const data = plainRecord(record.result?.data);
  const output = plainRecord(data?.reviewer_output);
  return (
    record.kind === 'scenario-gate' &&
    record.state === 'completed' &&
    data?.status === 'approved' &&
    output?.verdict === 'approve'
  );
}

/** Identify previously accepted test context that can be repaired without accepting a review. */
export function scenarioEvidenceRepairFiles(cwd: string, id: string): readonly string[] {
  try {
    const record = readJob(cwd, id);
    if (!approvedScenarioRecord(record)) return [];
    const accepted = acceptedScenarioTicketPreimage(cwd, record);
    if (accepted === false || !repairTicketMatches(cwd, record, accepted)) return [];
    return repairFilesFromAcceptance(cwd, record, accepted);
  } catch {
    return [];
  }
}

function reviewedTickets(record: ReviewJobRecord): string[] {
  return [
    ...record.targets,
    ...(record.context ?? []),
    ...(record.review_identity?.dependencies.map(source => source.path) ?? []),
  ].filter(input => nodePath.basename(input) === 'ticket.md');
}

// eslint-disable-next-line sonarjs/function-return-type -- false is the fail-closed sentinel.
function acceptedScenarioTicketPreimage(cwd: string, record: ReviewJobRecord) {
  if (record.kind !== 'quality-review' && record.kind !== 'scenario-gate') return false;
  for (const input of reviewedTickets(record)) {
    const canonicalRoot = realpathSync.native(cwd);
    const canonicalTicket = realpathSync.native(nodePath.resolve(cwd, input));
    if (pathEscapes(canonicalRoot, canonicalTicket)) continue;
    const ticket = nodePath.relative(canonicalRoot, canonicalTicket);
    const preimage = ticketPreimageForReview(cwd, ticket, record);
    if (preimage !== false) return preimage;
  }
  return false;
}

function isDeliveryReview(record: ReviewJobRecord) {
  return record.kind === 'quality-review' && !record.review_identity;
}

function deliveryPlanTarget(
  cwd: string,
  record: ReviewJobRecord,
  name: 'impl-plan.md' | 'execution-plan.md',
): string | undefined {
  if (!isDeliveryReview(record)) return;
  const targets = (effectiveReviewTargets(cwd, record) ?? []).map(target =>
    nodePath.resolve(cwd, target),
  );
  const plans = targets.filter(path => nodePath.basename(path) === name);
  const plan = plans[0];
  if (!plan || plans.length !== 1) return;
  const folder = nodePath.dirname(plan);
  if (nodePath.dirname(folder) !== resolveTicketsDirectory(cwd)) return;
  const inputs = [...targets, ...(record.context ?? []).map(path => nodePath.resolve(cwd, path))];
  if (!inputs.includes(nodePath.join(folder, 'spec.md'))) return;
  return targets.some(path => pathEscapes(folder, path)) ? plan : undefined;
}

// Execution reviews include the adjacent implementation plan as context.
// Only that file can be reconciled, and only for its own ticket.
function executionPlanUpstream(cwd: string, record: ReviewJobRecord): string | undefined {
  const [target] = record.targets;
  if (record.targets.length !== 1 || !target || nodePath.basename(target) !== 'execution-plan.md')
    return;
  const folder = nodePath.dirname(nodePath.resolve(cwd, target));
  if (nodePath.dirname(folder) !== resolveTicketsDirectory(cwd)) return;
  const plan = nodePath.join(folder, 'impl-plan.md');
  const inputs =
    record.review_identity?.dependencies
      .filter(item => item.role === 'accepted-upstream-plan')
      .map(item => item.path) ??
    record.context ??
    [];
  return inputs.some(item => nodePath.resolve(cwd, item) === plan) ? plan : undefined;
}

// Restore just the forward status flip before recomputing the full authenticated
// identity. A changed decision, other context, or a reversed flip stays stale.
function reconciledPlanPreimage(
  cwd: string,
  record: ReviewJobRecord,
): { path: string; content: string } | undefined {
  if (!record.result || !hasIndependentApproval(plainRecord(record.result.data))) return;
  const plan =
    record.kind === 'plan-execution'
      ? executionPlanUpstream(cwd, record)
      : deliveryPlanTarget(cwd, record, 'impl-plan.md');
  if (!plan) return;
  const prior = beforePlanReconciliation(readFileSync(plan, 'utf8'));
  if (prior === undefined) return;
  const path = toReviewPath(nodePath.relative(cwd, plan));
  return { path, content: prior };
}

function identityBeforeProgress(
  cwd: string,
  record: ReviewJobRecord,
): ReturnType<typeof reviewIdentity> | undefined {
  if (!record.result || plainRecord(record.result.data)?.status !== 'approved') return;
  const ticket = acceptedScenarioTicketPreimage(cwd, record);
  const filePreimage = ticket || reconciledPlanPreimage(cwd, record);
  // A general quality review can use this comparison only when the signed
  // scenario decision explicitly identifies that review.
  const scenarioReview =
    ticket || ['scenario-gate', 'plan-implementation', 'plan-execution'].includes(record.kind);
  const compare = (beforeActivation: boolean) =>
    currentReviewIdentity(cwd, record, 'currency', { filePreimage, beforeActivation });
  const prior = filePreimage && compare(false);
  if (prior && matchesReview(cwd, record, prior)) return prior;
  return scenarioReview ? compare(true) : prior;
}

function approvedBeforeDeliveryProgress(cwd: string, record: ReviewJobRecord): boolean {
  const plan = deliveryPlanTarget(cwd, record, 'execution-plan.md');
  const targets = reviewPaths(cwd, effectiveReviewTargets(cwd, record));
  if (!plan) {
    const context = reviewPaths(cwd, record.context);
    for (const preimages of closedTicketContext(cwd, context, targets)) {
      if (matchesDeliveryContent(cwd, record, preimages)) return true;
    }
    return false;
  }
  const path = toReviewPath(nodePath.relative(cwd, plan));
  for (const { paths, preimages } of revisionsBeforeProofRefresh(cwd, path)) {
    if (paths.every(file => targets.has(file)) && matchesDeliveryContent(cwd, record, preimages))
      return true;
  }
  return false;
}

type Identity = ReturnType<typeof reviewIdentity>;

/**
 * Whether what the review judged is unchanged. Building a feature changes the code its planning
 * reviews read as background, so from `implement` on, that code no longer counts. Logging progress
 * in a ticket that a general review read as background never counts.
 */
function matchesReview(cwd: string, record: ReviewJobRecord, current: Identity): boolean {
  if (current.fingerprint === record.source_fingerprint) return true;
  return (
    record.plan_fingerprint !== undefined &&
    record.plan_fingerprint === current.planFingerprint &&
    (record.kind === 'quality-review' || record.targets.some(target => isBuilding(cwd, target)))
  );
}

function scenarioProgressIdentity(
  cwd: string,
  record: ReviewJobRecord,
  identity: (progress: ProgressPoint) => Identity,
  current: Identity,
) {
  const recorded = record.recorded_test_rows;
  if (!recorded || !current.ledger) return current;
  const ledgers = reviewedLedgerCandidates(cwd, current.ledger.content, false, recorded);
  for (const reviewedLedger of ledgers) {
    const before = identity({ cwd, keepRed: false, reviewedLedger });
    if (matchesReview(cwd, record, before)) return before;
  }
  return current;
}

function currentReviewIdentity(
  cwd: string,
  record: ReviewJobRecord,
  planningContractUse: PlanningContractUse,
  preimage?: { filePreimage?: FilePreimage; beforeActivation: boolean },
) {
  const identity = (beforeProgress?: ProgressPoint) =>
    reviewIdentity(cwd, record.kind, record.targets, record.context ?? [], {
      ...preimage,
      execution: record.execution,
      planningContractUse,
      beforeProgress,
    });
  const current = identity();
  if (matchesReview(cwd, record, current)) return current;
  // Signed decisions restore their ledger with the ticket. Manual reviews still
  // need to account for recorded progress when undoing @wip removal.
  if (
    planningContractUse === 'currency' &&
    (record.kind === 'plan-execution' ||
      (record.kind === 'scenario-gate' && !preimage?.filePreimage))
  )
    return scenarioProgressIdentity(cwd, record, identity, current);
  return executableProgressIdentity(cwd, record, identity, current);
}

function executableProgressIdentity(
  cwd: string,
  record: ReviewJobRecord,
  identity: (progress: ProgressPoint) => Identity,
  current: Identity,
) {
  if (record.kind !== 'executable-red') return current;
  const plan = current.deliveryPlan?.path;
  const candidates = plan ? [undefined, plan] : [undefined];
  const recorded = record.recorded_test_rows;
  const modes = recorded === undefined ? [false, true] : [false];
  for (const candidate of candidates) {
    for (const keepRed of modes) {
      const before = identity({
        cwd,
        keepRed,
        recorded,
        plan: candidate,
        cells: record.open_delivery_cells,
      });
      if (before.fingerprint === record.source_fingerprint) return before;
    }
  }
  return current;
}

function terminalResult(cwd: string, record: ReviewJobRecord): CliResult {
  if (!hasValidIntegrity(cwd, record)) return invalidJobResult(record.id);
  if (record.state === 'canceled') {
    return createResult({
      state: 'action_required',
      findings: [
        { code: 'REVIEW_CANCELED', message: 'The review was canceled.', severity: 'warning' },
      ],
      data: { command: 'review status', status: 'canceled', review_id: record.id },
    });
  }
  try {
    const current = currentReviewIdentity(cwd, record, 'currency');
    const prior = matchesReview(cwd, record, current)
      ? current
      : (identityBeforeProgress(cwd, record) ?? current);
    if (!matchesReview(cwd, record, prior)) {
      const approval = approvalAfterProgress(cwd, record);
      if (approval !== record.id)
        return staleResult(
          record,
          changedPlanningSources(record.review_identity, prior.reviewIdentity),
          approval,
        );
    }
    if (record.result !== undefined)
      return (
        supersededResult(cwd, record) ??
        withReviewProvenance(cwd, record, record.result, prior.excludedTargets)
      );
  } catch {
    return staleResult(record);
  }
  return createResult({
    state: 'failed',
    errors: [
      { code: 'REVIEW_JOB_INVALID', message: 'The review job has no result.', retryable: true },
    ],
    data: { command: 'review status', status: 'failed', review_id: record.id },
  });
}

/** Review kinds whose approval clears a phase exit. */
const PHASE_EXIT_KINDS: ReadonlySet<ReviewKind> = new Set([
  'quality-review',
  'scenario-gate',
  'plan-implementation',
  'plan-execution',
]);

/**
 * Files a review read: its targets minus those it excluded as oversized generated output. A
 * running review has no exclusions yet, and a malformed exclusion list waives nothing.
 */
function readTargets(cwd: string, record: ReviewJobRecord): string[] {
  const targets = effectiveReviewTargets(cwd, record) ?? record.targets;
  return targets.map(target => nodePath.resolve(cwd, target));
}

// A saved patch covers only the files of the revision it matches byte for byte.
function approvedTargets(cwd: string, approval: ReviewJobRecord) {
  const reviewed = new Set(readTargets(cwd, approval));
  if (!isDeliveryReview(approval) || approval.targets.every(path => !path.endsWith('.diff')))
    return reviewed;
  const targets = reviewPaths(cwd, [...reviewed]);
  const intake = reviewedIntake(cwd, targets, reviewPaths(cwd, approval.context));
  if (!intake) return reviewed;
  for (const revision of reviewedRevisions(cwd, intake, 'HEAD')) {
    if (!revision.matchesPatch(targets)) continue;
    for (const file of revision.paths) reviewed.add(nodePath.resolve(cwd, file));
    break;
  }
  return reviewed;
}

/** Other authenticated reviews of the approval's kind that read a file it read, newest first. */
function sameWorkReviews(cwd: string, approval: ReviewJobRecord): ReviewJobRecord[] {
  const reviewed = approvedTargets(cwd, approval);
  return reviewJobs(cwd)
    .filter(
      other =>
        other.id !== approval.id &&
        other.kind === approval.kind &&
        readTargets(cwd, other).some(target => reviewed.has(target)),
    )
    .toSorted((left, right) => right.started_at.localeCompare(left.started_at));
}

/**
 * The newest finished review of the same work decides (ticket CMEH27). An approval stops
 * counting while another review of its kind that shares a target is still running, or once
 * one finished with changes requested at or after this approval started. Re-running a review
 * therefore cannot bury an objection, and an objection that lands mid-review wins the
 * overlap. Failed, cancelled and continuation-pending reviews never decide.
 */
function supersedingReview(
  cwd: string,
  approval: ReviewJobRecord,
): { readonly id: string; readonly running: boolean } | undefined {
  if (!PHASE_EXIT_KINDS.has(approval.kind)) return undefined;
  for (const other of sameWorkReviews(cwd, approval)) {
    if (isActiveReviewJob(other) && !isActiveJobPastDeadline(other))
      return { id: other.id, running: true };
    const objected =
      other.state === 'completed' &&
      plainRecord(other.result?.data)?.status === 'changes_requested';
    if (objected && other.updated_at >= approval.started_at)
      return { id: other.id, running: false };
  }
  return undefined;
}

/**
 * Whether a review attempt can decide its work: still running, or finished with a verdict.
 * Failed, cancelled and continuation-pending attempts cannot (ticket CMEH27).
 */
export function canDecideReview(record: ReviewJobRecord): boolean {
  if (record.state === 'launching' || record.state === 'running') return true;
  const status = plainRecord(record.result?.data)?.status;
  return record.state === 'completed' && (status === 'approved' || status === 'changes_requested');
}

function supersededResult(cwd: string, record: ReviewJobRecord): CliResult | undefined {
  if (plainRecord(record.result?.data)?.status !== 'approved') return undefined;
  const newer = supersedingReview(cwd, record);
  if (newer === undefined) return undefined;
  return createResult({
    state: 'action_required',
    findings: [
      {
        code: 'REVIEW_SUPERSEDED',
        message: newer.running
          ? `Review ${newer.id} of the same files is still running, so this approval does not count until it finishes. Wait for its result, or cancel it.`
          : `Review ${newer.id} of the same files requested changes after this review started, so this approval no longer counts. Address its findings, then run a new review.`,
        severity: 'warning',
      },
    ],
    nextActions: [{ command: reviewStatusCommand(newer.id), mutates: false, requiresHuman: false }],
    data: {
      command: 'review status',
      status: 'superseded',
      review_id: record.id,
      superseded_by: newer.id,
    },
  });
}

/**
 * Name the review behind a terminal verdict (ticket PB1GMZ). The agent that
 * stamps a phase or artifact has to cite the review that approved it, and until
 * this the happy path was the one result that never carried its own id — only
 * the pending and failed paths did. `kind` and effective targets come from
 * the integrity-checked record and its excluded-target report, so a stamp
 * names what the reviewer actually saw.
 */
function effectiveReviewTargets(
  cwd: string,
  record: ReviewJobRecord,
): readonly string[] | undefined {
  const data = record.result?.data;
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return record.targets;
  const excluded = (data as Record<string, unknown>).excluded_targets;
  if (excluded === undefined) return record.targets;
  if (!Array.isArray(excluded) || excluded.some(target => typeof target !== 'string'))
    return undefined;
  const excludedPaths = new Set<string>(excluded);
  const root = realpathSync.native(cwd);
  return record.targets.filter(target => {
    const relative = nodePath.relative(root, nodePath.resolve(root, target));
    return !excludedPaths.has(toReviewPath(relative));
  });
}

/** Exclusions waive coverage only when the packet classifier confirms them now. */
function verifiedExcludedTargets(
  record: ReviewJobRecord,
  current: readonly string[],
): readonly string[] {
  const data = record.result?.data as Record<string, unknown> | undefined;
  const recorded = data?.excluded_targets;
  if (!Array.isArray(recorded) || recorded.some(target => typeof target !== 'string')) return [];
  if (recorded.length === 0) return [];
  const recordedPaths = new Set<string>(recorded);
  return current.filter(target => recordedPaths.has(target));
}

interface ReviewNextStep {
  readonly action: NextAction;
  /** Set when the approved review is not enough and has to run again. */
  readonly reviewAgain?: CliResult['findings'][number];
}

function reviewAgain(record: ReviewJobRecord, code: string, message: string): ReviewNextStep {
  return {
    action: {
      command: retryCommand(record.kind, record.targets, record.context),
      mutates: true,
      requiresHuman: false,
    },
    reviewAgain: { code, message, severity: 'warning' },
  };
}

function intakeNextStep(
  cwd: string,
  data: unknown,
  record: ReviewJobRecord,
): ReviewNextStep | undefined {
  try {
    const receipt = intakeReceipt(cwd, data);
    if (receipt === undefined) return undefined;
    const { metadata } = parseTicketMetadata(readFileSync(receipt.ticketPath, 'utf8'));
    if (
      metadata.type !== 'feature' ||
      metadata.status !== 'in_progress' ||
      metadata.phase !== 'intake'
    )
      return undefined;
    if (needsIndependentIntakeReview(cwd, receipt))
      return reviewAgain(
        record,
        'INTAKE_INDEPENDENT_REVIEW_REQUIRED',
        'Intake remains open. Retry the plan review when the independent reviewer is available.',
      );
    return {
      action: {
        command: `${shellQuote(process.execPath)} ${shellQuote(cliEntrypoint())} review advance-intake ${shellQuote(receipt.id)} --cwd ${shellQuote(cwd)}`,
        mutates: true,
        requiresHuman: false,
      },
    };
  } catch {
    // A ticket that cannot be opened does not invalidate the review itself.
    return undefined;
  }
}

/** Scenario approval only counts after another agent's review, so a fallback has to run again. */
function scenarioNextStep(
  cwd: string,
  data: Record<string, unknown>,
  record: ReviewJobRecord,
): ReviewNextStep | undefined {
  // Only Claude and Codex record scenario approval.
  if (
    record.kind !== 'scenario-gate' ||
    data.status !== 'approved' ||
    data.independence === 'cross-agent' ||
    (data.author_agent !== 'claude' && data.author_agent !== 'codex')
  )
    return undefined;
  try {
    const config = readFileSafe(nodePath.join(cwd, '.safeword', 'config.json'));
    // Either historical phase name turns the scenario review on.
    const reviewed = ['scenario-gate', 'define-behavior'].some(phase =>
      reviewGateAppliesToPhase(config, phase),
    );
    const awaitingApproval = reviewedTickets(record).some(input => {
      const { metadata } = parseTicketMetadata(readFileSync(nodePath.resolve(cwd, input), 'utf8'));
      return metadata.status === 'in_progress' && metadata.phase === 'scenario-gate';
    });
    if (!reviewed || !awaitingApproval) return undefined;
  } catch {
    // A ticket that cannot be opened does not invalidate the review itself.
    return undefined;
  }
  return reviewAgain(
    record,
    'SCENARIO_INDEPENDENT_REVIEW_REQUIRED',
    'The user cannot approve these scenarios until another agent reviews them. Run the review again. If it falls back again, tell the user which reviewer is unavailable and wait.',
  );
}

function withReviewProvenance(
  cwd: string,
  record: ReviewJobRecord,
  result: CliResult,
  currentExclusions: readonly string[],
): CliResult {
  const source =
    typeof result.data === 'object' && result.data !== null && !Array.isArray(result.data)
      ? (result.data as Record<string, unknown>)
      : {};
  const data = {
    ...source,
    review_id: record.id,
    review_kind: record.kind,
    review_started_at: record.started_at,
    review_completed_at: record.updated_at,
    review_targets: effectiveReviewTargets(cwd, record) ?? [],
    review_excluded_targets: verifiedExcludedTargets(record, currentExclusions),
    ...(record.review_identity !== undefined && { review_identity: record.review_identity }),
  };
  const next = intakeNextStep(cwd, data, record) ?? scenarioNextStep(cwd, data, record);
  if (next?.reviewAgain !== undefined) {
    return {
      ...result,
      state: 'action_required',
      data,
      findings: [...result.findings, next.reviewAgain],
      nextActions: [next.action],
    };
  }
  return {
    ...result,
    data,
    ...(next !== undefined && { nextActions: [next.action, ...result.nextActions] }),
  };
}

function invalidJobResult(id: string): CliResult {
  return createResult({
    state: 'failed',
    errors: [
      {
        code: 'REVIEW_JOB_INVALID',
        message: 'The review job could not be verified as Safeword-produced.',
        retryable: true,
      },
    ],
    data: { command: 'review status', status: 'failed', review_id: id },
  });
}

function processExists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}

function processTool(name: 'powershell.exe' | 'ps' | 'taskkill'): string {
  const [baseName] = name.split('.', 1);
  const testOverride = process.env[`SAFEWORD_REVIEW_${baseName?.toUpperCase()}_PATH`];
  if (process.env.NODE_ENV === 'test' && testOverride !== undefined) return testOverride;
  if (process.platform !== 'win32') return `/bin/${name}`;
  const systemRoot = process.env.SystemRoot ?? String.raw`C:\Windows`;
  return name === 'powershell.exe'
    ? nodePath.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', name)
    : nodePath.join(systemRoot, 'System32', name);
}

function configuredCourtesyWait(): number {
  const raw = process.env.SAFEWORD_REVIEW_FOREGROUND_MS;
  const value = raw === undefined || raw.trim() === '' ? NaN : Number(raw);
  return Number.isFinite(value) && value >= 0 ? Math.min(value, 540_000) : COURTESY_WAIT_MS;
}

function cliEntrypoint(): string {
  const configured = process.env.SAFEWORD_CLI_ENTRYPOINT;
  if (configured !== undefined && process.env.NODE_ENV === 'test') return configured;
  const invoked = process.argv[1];
  if (invoked !== undefined && /^cli\.(?:js|ts)$/u.test(nodePath.basename(invoked))) return invoked;
  const bundled = nodePath.join(import.meta.dirname, 'cli.js');
  if (existsSync(bundled)) return bundled;
  const developmentBuild = nodePath.resolve(import.meta.dirname, '../../dist/cli.js');
  if (existsSync(developmentBuild)) return developmentBuild;
  throw new Error('Safeword CLI entrypoint is unavailable');
}

function launchReviewWorker(input: {
  readonly context: readonly string[];
  readonly cwd: string;
  readonly entrypoint: string;
  readonly id: string;
  readonly kind: ReviewKind;
  readonly managedProgress: boolean;
  readonly targets: readonly string[];
}) {
  return spawn(
    process.execPath,
    [
      input.entrypoint,
      'review',
      'run',
      input.kind,
      ...(input.managedProgress ? ['--json'] : []),
      '--worker-job-id',
      input.id,
      ...input.context.flatMap(target => ['--context', target]),
      '--',
      ...input.targets,
    ],
    {
      cwd: input.cwd,
      env: {
        ...process.env,
        SAFEWORD_REVIEW_JOB_ID: input.id,
        SAFEWORD_REVIEW_WORKER: '1',
        ...(input.managedProgress && { SAFEWORD_REVIEW_PROGRESS: '1' }),
      },
      detached: true,
      // Managed progress is relayed only while the foreground command owns it. Inheriting
      // stderr would keep a caller's capture pipe open for the detached worker's lifetime.
      stdio: input.managedProgress ? ['ignore', 'ignore', 'pipe'] : 'ignore',
    },
  );
}

function closeNoManagedProgress(): void {
  return;
}

function containManagedRelayError(): void {
  // Managed progress is advisory. A child-pipe read failure must not escape
  // this relay and bypass the CLI's typed result boundary.
}

export function relayManagedWorkerStderr(child: ChildProcess, enabled: boolean): () => void {
  const stderr = child.stderr;
  if (!enabled || stderr === null) return closeNoManagedProgress;
  const writeBytes = createBestEffortByteSink((buffer, offset, length) =>
    writeSync(2, buffer, offset, length),
  );
  const forward = (chunk: Buffer | string): void => {
    writeBytes(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  };
  stderr.on('data', forward);
  stderr.on('error', containManagedRelayError);
  return () => {
    stderr.off('data', forward);
    stderr.once('close', () => stderr.off('error', containManagedRelayError));
    stderr.destroy();
  };
}

function workerLaunchSettled(child: ChildProcess): Promise<void> {
  return new Promise(resolve => {
    child.once('spawn', resolve);
    child.once('error', resolve);
  });
}

function announceBackgroundProgress(
  progress: Pick<ProgressReporter, 'heartbeat' | 'start'> | undefined,
  managedProgress: boolean,
): void {
  if (managedProgress) return;
  progress?.start('Running the independent review in the background…');
  progress?.heartbeat?.('Still waiting for the independent review…');
}

function canonicalReviewTargets(
  identity: PlanningReviewIdentity | undefined,
  requested: readonly string[],
): readonly string[] {
  return identity === undefined ? requested : identity.targets.map(target => target.path);
}

export async function startReviewJob(input: {
  readonly cwd: string;
  readonly kind: ReviewKind;
  readonly targets: readonly string[];
  readonly context?: readonly string[];
  readonly execution?: RedExecutionRequest;
  readonly progress?: Pick<ProgressReporter, 'heartbeat' | 'managed' | 'start'>;
}): Promise<CliResult> {
  const context = input.context ?? [];
  const {
    fingerprint: sourceFingerprint,
    planFingerprint,
    reviewIdentity: planningIdentity,
    deliveryPlan,
    testRows,
  } = reviewIdentity(input.cwd, input.kind, input.targets, context, {
    execution: input.execution,
    planningContractUse: 'dispatch',
  });
  const targets = canonicalReviewTargets(planningIdentity, input.targets);
  mkdirSync(jobsDirectory(input.cwd), { recursive: true, mode: 0o700 });
  const reserved = withFileLock(nodePath.join(jobsDirectory(input.cwd), 'start.lock'), () => {
    const existing =
      runningJob(input.cwd, input.kind, sourceFingerprint) ??
      reusableApprovedJob(input.cwd, input.kind, sourceFingerprint);
    if (existing !== undefined) return { existing: true as const, record: existing };
    const now = new Date().toISOString();
    const record: ReviewJobRecord = {
      schema_version: 1,
      id: randomUUID(),
      state: 'launching',
      kind: input.kind,
      targets,
      context,
      execution: input.execution,
      source_fingerprint: sourceFingerprint,
      ...(planFingerprint && { plan_fingerprint: planFingerprint }),
      ...(testRows && { recorded_test_rows: testRows }),
      ...(deliveryPlan && { open_delivery_cells: openDeliveryCells(deliveryPlan.content) }),
      ...(planningIdentity !== undefined && { review_identity: planningIdentity }),
      started_at: now,
      updated_at: now,
      deadline_at: new Date(Date.now() + reviewWorkerRunBoundMs()).toISOString(),
      pid: process.pid,
    };
    writeJob(input.cwd, record);
    return { existing: false as const, record };
  });
  if (reserved.existing) return currentResult(input.cwd, reserved.record);
  const record = reserved.record;
  const id = record.id;
  const entrypoint = cliEntrypoint();
  const managedProgress = input.progress?.managed === true;
  const child = launchReviewWorker({
    context,
    cwd: input.cwd,
    entrypoint,
    id,
    kind: input.kind,
    managedProgress,
    targets,
  });
  const closeManagedProgress = relayManagedWorkerStderr(child, managedProgress);
  const launchSettled = workerLaunchSettled(child);
  child.once('error', error => {
    const failed = createResult({
      state: 'failed',
      errors: [
        {
          code: 'REVIEW_WORKER_START_FAILED',
          message: `The background review worker could not start: ${error.message}`,
          retryable: true,
        },
      ],
      data: { command: 'review run', status: 'failed', review_id: id },
    });
    try {
      updateActiveJob(input.cwd, id, latest => ({
        ...latest,
        state: 'failed',
        result: failed,
        updated_at: new Date().toISOString(),
      }));
    } catch {
      // The initiating command cannot recover a record removed after spawning.
    }
  });
  child.unref();
  try {
    if (child.pid === undefined) {
      const failed = createResult({
        state: 'failed',
        errors: [
          {
            code: 'REVIEW_WORKER_START_FAILED',
            message: 'The background review worker could not be started.',
            retryable: true,
          },
        ],
        data: { command: 'review run', status: 'failed', review_id: id },
      });
      writeJob(input.cwd, {
        ...record,
        state: 'failed',
        result: failed,
        updated_at: new Date().toISOString(),
      });
      return failed;
    }
    updateActiveJob(input.cwd, id, current => ({
      ...current,
      state: 'running',
      pid: child.pid,
      updated_at: new Date().toISOString(),
    }));
    await launchSettled;
    const observed = readJob(input.cwd, id);
    if (!isActivatedChild(observed, child.pid)) {
      terminateUnactivatedWorker(observed, child.pid);
      return currentResult(input.cwd, observed);
    }
    announceBackgroundProgress(input.progress, managedProgress);
    const deadline = Date.now() + configuredCourtesyWait();
    let nextInspectionAt = 0;
    while (Date.now() < deadline) {
      const latest = readJob(input.cwd, id);
      if (latest.state !== 'running') return currentResult(input.cwd, latest);
      const now = Date.now();
      if (now >= nextInspectionAt) {
        if (workerDefinitelyMismatches(latest)) return failExitedJob(input.cwd, latest);
        nextInspectionAt = now + WORKER_INSPECTION_INTERVAL_MS;
      }
      await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS));
    }
    return currentResult(input.cwd, readJob(input.cwd, id));
  } finally {
    closeManagedProgress();
  }
}

function isActivatedChild(record: ReviewJobRecord, pid: number): boolean {
  return record.state === 'running' && record.pid === pid;
}

function workerDefinitelyMismatches(record: ReviewJobRecord): boolean {
  return record.pid !== undefined && inspectReviewWorker(record.pid, record.id) === 'mismatch';
}

function terminateUnactivatedWorker(record: ReviewJobRecord, pid: number): void {
  // A cancellation can win after spawn but before the worker PID is published.
  // Completed/failed records won the race legitimately and must remain untouched.
  if (
    record.state !== 'completed' &&
    record.state !== 'failed' &&
    inspectReviewWorker(pid, record.id) === 'match'
  )
    terminateReviewWorker(pid);
}

function terminateReviewWorker(pid: number): void {
  if (process.platform === 'win32') {
    spawnSync(processTool('taskkill'), ['/PID', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      timeout: 5000,
      windowsHide: true,
    });
    return;
  }
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    // The child may have exited before the canceled launch was observed.
  }
}

export function completeReviewJob(cwd: string, id: string, result: CliResult): void {
  withJobLock(cwd, id, () => {
    const record = readJob(cwd, id);
    if (record.state === 'completed') {
      const invalidated = createResult({
        state: 'failed',
        errors: [
          {
            code: 'REVIEW_JOB_PREEMPTED',
            message: 'The review record completed before its worker published the result.',
            retryable: true,
          },
        ],
        data: { command: 'review run', status: 'failed', review_id: id },
      });
      writeJob(cwd, {
        ...record,
        state: 'failed',
        result: invalidated,
        updated_at: new Date().toISOString(),
      });
      return;
    }
    if (record.state !== 'launching' && record.state !== 'running') return;
    const completed: ReviewJobRecord = {
      ...record,
      state: result.state === 'failed' ? 'failed' : 'completed',
      result,
      updated_at: new Date().toISOString(),
    };
    writeJob(cwd, completed);
  });
}

function continuationFailure(id: string, code: string, message: string): CliResult {
  return createResult({
    state: 'failed',
    errors: [{ code, message, retryable: false }],
    data: { command: 'review status', status: 'failed', review_id: id },
  });
}

function failedHostContinuation(
  record: ReviewJobRecord,
  tier: 'fresh-context' | 'self-review',
  failure: ReviewFailure,
): CliResult {
  const data = record.result?.data as Record<string, unknown>;
  const continuation = data.continuation as Record<string, unknown>;
  const nextTier = tier === 'fresh-context' ? 'self-review' : undefined;
  return createResult({
    state: 'action_required',
    findings: [
      {
        code: nextTier === undefined ? 'REVIEW_ROUTES_EXHAUSTED' : 'REVIEW_SELF_REVIEW_REQUIRED',
        message:
          nextTier === undefined
            ? 'The final host review did not return valid output; this review remains blocked.'
            : 'The fresh-context review did not return valid output. One self-review of the same sealed packet remains.',
        severity: 'warning',
      },
    ],
    effects: { ...record.result?.effects, network: [] },
    data: {
      ...data,
      status: nextTier === undefined ? 'blocked' : 'continuation_required',
      independence: 'none',
      continuation: { ...continuation, ...(nextTier !== undefined && { tier: nextTier }) },
      continuation_attempts: [
        ...((data.continuation_attempts as readonly unknown[] | undefined) ?? []),
        { tier, failure },
      ],
    },
  });
}

function validatedHostOutput(
  value: unknown,
  kind: ReviewKind,
  packet: Record<string, unknown>,
  author: unknown,
): ReviewerOutput | undefined {
  if (
    !hasValidReviewerOutputBody(value, kind) ||
    !hasRequiredPlanningEvidence(
      value,
      kind,
      packet.planning_phase as ReviewPacket['planning_phase'],
    )
  )
    return undefined;
  const reviewer = value as ReviewerOutput;
  if (reviewer.dispatch_id !== packet.dispatch_id || reviewer.reviewer_agent !== author)
    return undefined;
  const sealedPacket = packet as unknown as ReviewPacket;
  if (kind !== 'plan-execution')
    return reconcilePlanContract(sealedPacket, reviewer) as ReviewerOutput;
  const validated = validateExecutionPlanOutput(
    reviewer,
    sealedPacket.execution_plan_delivery_definition,
    sealedPacket.execution_plan_normalized_digest,
  );
  if (validated.kind === 'invalid_output') return undefined;
  return reconcilePlanContract(sealedPacket, validated.output) as ReviewerOutput;
}

/** Atomically consume one authenticated, current host continuation. */
export function submitReviewContinuation(
  cwd: string,
  id: string,
  tier: 'fresh-context' | 'self-review',
  output: unknown,
  options: { readonly origin: SupportedReviewAuthor; readonly failure?: ReviewFailure },
): CliResult {
  try {
    // eslint-disable-next-line complexity -- Each refusal protects a distinct authenticated continuation invariant.
    return withJobLock(cwd, id, () => {
      const record = readJob(cwd, id);
      const pending = record.result;
      if (pending === undefined) return invalidJobResult(id);
      const data = plainRecord(pending.data);
      if (data?.status !== 'continuation_required')
        return continuationFailure(
          id,
          'REVIEW_CONTINUATION_ALREADY_USED',
          'This review has no pending continuation.',
        );
      if (!hasCurrentFingerprint(cwd, record)) return staleResult(record);
      if (data.author_agent !== options.origin)
        return continuationFailure(
          id,
          'REVIEW_CONTINUATION_ORIGIN_UNVERIFIED',
          'The current agent origin does not match the review author.',
        );
      const continuation = plainRecord(data.continuation);
      const packet = plainRecord(continuation?.packet);
      if (continuation?.tier !== tier || packet === undefined)
        return continuationFailure(
          id,
          'REVIEW_CONTINUATION_TIER_INVALID',
          'This continuation tier is not pending.',
        );
      const validated =
        options.failure === undefined
          ? validatedHostOutput(output, record.kind, packet, data.author_agent)
          : undefined;
      if (validated === undefined) {
        const result = failedHostContinuation(record, tier, options.failure ?? 'invalid_output');
        const updated = writeJob(cwd, {
          ...record,
          result,
          updated_at: new Date().toISOString(),
        });
        return terminalResult(cwd, updated);
      }
      const result = hostContinuationCompletion({
        pending,
        output: validated,
        tier,
        cwd,
        kind: record.kind,
        targets: record.targets,
      });
      const completed = writeJob(cwd, {
        ...record,
        result,
        updated_at: new Date().toISOString(),
      });
      return terminalResult(cwd, completed);
    });
  } catch {
    return invalidJobResult(id);
  }
}

export function reviewJobWorkerInput(
  cwd: string,
  id: string,
): {
  readonly priorReviews: readonly PriorReview[];
  readonly kind: ReviewKind;
  readonly targets: readonly string[];
  readonly context: readonly string[];
  readonly execution?: RedExecutionRequest;
  readonly sourceFingerprint: string;
} {
  const priorReviews = deliveryObjections(cwd, readJob(cwd, id));
  const record = withJobLock(cwd, id, () => {
    const current = readJob(cwd, id);
    if (current.state !== 'launching' && current.state !== 'running')
      throw new Error('review job is not active');
    const claimed: ReviewJobRecord = {
      ...current,
      rechecks: priorReviews.length > 0 ? priorReviews.map(review => review.review_id) : undefined,
      state: 'running',
      pid: process.pid,
      updated_at: new Date().toISOString(),
    };
    writeJob(cwd, claimed);
    return claimed;
  });
  return {
    priorReviews,
    kind: record.kind,
    targets: record.targets,
    context: record.context ?? [],
    execution: record.execution,
    sourceFingerprint: record.source_fingerprint,
  };
}

/** Authenticated scenario review attempts, including newer objections and unfinished jobs. */
export function scenarioReviews(cwd: string, sources: readonly string[]) {
  const directory = jobsDirectory(cwd);
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter(name => isJobId(name.slice(0, -5)) && name.endsWith('.json'))
    .map(name => readJob(cwd, name.slice(0, -5)))
    .filter(
      record =>
        (record.kind === 'scenario-gate' || record.kind === 'quality-review') &&
        record.targets.some(target =>
          sources.includes(nodePath.relative(cwd, nodePath.resolve(cwd, target))),
        ),
    )
    .toSorted((left, right) => left.started_at.localeCompare(right.started_at));
}

function latestJobId(cwd: string): string | undefined {
  return reviewJobs(cwd).toSorted(newestFirst)[0]?.id;
}

function newestFirst(left: ReviewJobRecord, right: ReviewJobRecord): number {
  return right.started_at.localeCompare(left.started_at);
}

/** Suggest the next step for the exact plan. Only the stamp helper can record an approval. */
export function executionPlanReviewRecovery(
  cwd: string,
  planPath: string,
): { message: string; command: string } | undefined {
  const jobs = reviewJobs(cwd);
  const job = jobs
    .filter(
      record =>
        record.kind === 'plan-execution' &&
        effectiveReviewTargets(cwd, record)?.some(
          target => nodePath.resolve(cwd, target) === planPath,
        ),
    )
    .toSorted(newestFirst)[0];
  if (!job) return undefined;
  if (job.state === 'running' || job.state === 'launching')
    return {
      message: 'Collect the existing Execution Plan review.',
      command: reviewStatusCommand(job.id),
    };
  if (job.state !== 'completed') return undefined;
  const status = plainRecord(terminalResult(cwd, job).data)?.status;
  if (status === 'stale') {
    const ledger = nodePath.resolve(cwd, nodePath.dirname(planPath), 'test-definitions.md');
    const hasHistory = jobs.some(
      item =>
        item.kind === 'executable-red' &&
        item.execution &&
        nodePath.resolve(cwd, item.execution.ledger) === ledger &&
        approvedCrossAgentReceipt(item),
    );
    return {
      message: hasHistory
        ? `Review the remaining work against the changed inputs. This ticket has earlier RED approvals in ${nodePath.relative(cwd, jobsDirectory(cwd))}. Match the ledger and scenario before repeating a review. These records describe past runs only.`
        : 'The reviewed plan or its context changed. Review the updated inputs.',
      command: retryCommand(job.kind, job.targets, job.context),
    };
  }
  if (status === 'changes_requested')
    return {
      message: 'Address the existing Execution Plan findings before requesting another review.',
      command: reviewStatusCommand(job.id),
    };
  if (status !== 'approved') return undefined;
  const ticket = nodePath.basename(nodePath.dirname(planPath));
  return {
    message: 'The Execution Plan passed review. Record the existing approval to continue.',
    command: reviewStampCommand(ticket, 'plan-execution', job.id),
  };
}

export interface ReviewRouteProof {
  readonly reviewer: string;
  readonly model?: string;
  readonly runtime_default: boolean;
  readonly proof: 'proven' | 'known_failure';
  readonly failure?: string;
  readonly observed_at: string;
}

// eslint-disable-next-line complexity -- Integrity proof requires each route field to be validated independently.
function routeProofFromValue(
  value: unknown,
  actualReviewer: unknown,
  observedAt: string,
): ReviewRouteProof | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const route = value as Record<string, unknown>;
  if (
    typeof route.reviewer !== 'string' ||
    !['attempted', 'unavailable'].includes(String(route.status))
  )
    return undefined;
  const model = typeof route.model === 'string' ? route.model : undefined;
  const failure = typeof route.failure === 'string' ? route.failure : undefined;
  const proven = failure === undefined && actualReviewer === route.reviewer;
  if (!proven && failure === undefined) return undefined;
  return {
    reviewer: route.reviewer,
    ...(model !== undefined && { model }),
    runtime_default: model === undefined,
    proof: proven ? 'proven' : 'known_failure',
    ...(failure !== undefined && { failure }),
    observed_at: observedAt,
  };
}

function routeProofsFromRecord(record: ReviewJobRecord): readonly ReviewRouteProof[] {
  const data = record.result?.data;
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return [];
  const resultData = data as Record<string, unknown>;
  const routes = resultData.review_routes;
  return Array.isArray(routes)
    ? routes.flatMap(value => {
        const proof = routeProofFromValue(value, resultData.actual_reviewer, record.updated_at);
        return proof === undefined ? [] : [proof];
      })
    : [];
}

/** Most recent integrity-validated evidence for each exact reviewer/model route. */
export function readReviewRouteProofs(cwd: string): readonly ReviewRouteProof[] {
  const directory = jobsDirectory(cwd);
  // Status evidence is observational: without an existing integrity key it
  // cannot validate prior jobs and must not create state merely by reading.
  if (!existsSync(directory) || !existsSync(integrityKeyPath())) return [];
  let entries: string[];
  try {
    entries = readdirSync(directory);
  } catch {
    return [];
  }
  const records = entries
    .flatMap(name => {
      if (!/^[a-f\d-]{36}\.json$/u.test(name)) return [];
      try {
        return [readJob(cwd, name.slice(0, -5))];
      } catch {
        return [];
      }
    })
    .toSorted((left, right) => right.updated_at.localeCompare(left.updated_at));
  const proofs = new Map<string, ReviewRouteProof>();
  for (const record of records) {
    for (const proof of routeProofsFromRecord(record)) {
      const key = `${proof.reviewer}\0${proof.model ?? '<runtime-default>'}`;
      if (!proofs.has(key)) proofs.set(key, proof);
    }
  }
  return proofs.values().toArray();
}

function runningJob(
  cwd: string,
  kind: ReviewKind,
  sourceFingerprint: string,
): ReviewJobRecord | undefined {
  const directory = jobsDirectory(cwd);
  if (!existsSync(directory)) return undefined;
  for (const name of readdirSync(directory)) {
    if (!/^[a-f\d-]{36}\.json$/u.test(name)) continue;
    try {
      const record = readJob(cwd, name.slice(0, -5));
      if (
        isActiveReviewJob(record) &&
        record.kind === kind &&
        record.source_fingerprint === sourceFingerprint
      ) {
        return record;
      }
    } catch {
      // Corrupt records cannot deduplicate a new review.
    }
  }
  return undefined;
}

function reusableApprovedExecutableRedJob(
  cwd: string,
  sourceFingerprint: string,
): ReviewJobRecord | undefined {
  const directory = jobsDirectory(cwd);
  if (!existsSync(directory)) return undefined;
  for (const name of readdirSync(directory)) {
    if (!/^[a-f\d-]{36}\.json$/u.test(name)) continue;
    try {
      const record = readJob(cwd, name.slice(0, -5));
      if (
        record.kind === 'executable-red' &&
        record.source_fingerprint === sourceFingerprint &&
        approvedCrossAgentReceipt(record)
      )
        return record;
    } catch {
      // Invalid receipts cannot cover a new proof request.
    }
  }
  return undefined;
}

function reusableApprovedJob(
  cwd: string,
  kind: ReviewKind,
  sourceFingerprint: string,
): ReviewJobRecord | undefined {
  if (kind === 'executable-red') return reusableApprovedExecutableRedJob(cwd, sourceFingerprint);
  if (kind === 'delivery-compatibility')
    return reusableApprovedCompatibilityJob(cwd, sourceFingerprint);
  return undefined;
}

function reusableApprovedCompatibilityJob(
  cwd: string,
  sourceFingerprint: string,
): ReviewJobRecord | undefined {
  const directory = jobsDirectory(cwd);
  if (!existsSync(directory)) return undefined;
  for (const name of readdirSync(directory)) {
    if (!/^[a-f\d-]{36}\.json$/u.test(name)) continue;
    try {
      const record = readJob(cwd, name.slice(0, -5));
      const data = record.result?.data as Record<string, unknown> | undefined;
      if (
        record.kind === 'delivery-compatibility' &&
        record.source_fingerprint === sourceFingerprint &&
        record.state === 'completed' &&
        hasIndependentApproval(data)
      ) {
        return record;
      }
    } catch {
      // Invalid receipts cannot cover a new compatibility request.
    }
  }
  return undefined;
}

function hasIndependentApproval(data: Record<string, unknown> | undefined): boolean {
  const reviewerOutput = data?.reviewer_output as Record<string, unknown> | undefined;
  const actualReviewer = data?.actual_reviewer;
  return [
    data?.status === 'approved',
    data?.independence === 'cross-agent',
    typeof data?.author_agent === 'string',
    ['claude', 'codex', 'cursor', 'opencode'].includes(actualReviewer as string),
    data?.author_agent !== actualReviewer,
    reviewerOutput?.reviewer_agent === actualReviewer,
  ].every(Boolean);
}

function hasFailingExecutionAttestation(
  attestation: Record<string, unknown> | undefined,
  sourceFingerprint: string,
): boolean {
  const expectedFailure = attestation?.expected_failure as Record<string, unknown> | undefined;
  const termination = attestation?.termination as Record<string, unknown> | undefined;
  return [
    attestation?.source_fingerprint === sourceFingerprint,
    expectedFailure?.matched === true,
    typeof termination?.exit_code === 'number',
    termination?.exit_code !== 0,
    termination?.timed_out === false,
  ].every(Boolean);
}

function approvedCrossAgentReceipt(record: ReviewJobRecord): boolean {
  const data = record.result?.data as Record<string, unknown> | undefined;
  const attestation = data?.execution_attestation as Record<string, unknown> | undefined;
  return (
    record.state === 'completed' &&
    hasIndependentApproval(data) &&
    hasFailingExecutionAttestation(attestation, record.source_fingerprint)
  );
}

function executableRedJobsForScenario(
  cwd: string,
  scenario: string,
  ledger: string,
): ReviewJobRecord[] {
  const directory = jobsDirectory(cwd);
  if (!existsSync(directory)) return [];
  return readdirSync(directory).flatMap(name => {
    if (!/^[a-f\d-]{36}\.json$/u.test(name)) return [];
    try {
      const record = readJob(cwd, name.slice(0, -5));
      return record.kind === 'executable-red' &&
        record.execution?.scenario === scenario &&
        nodePath.resolve(cwd, record.execution.ledger) === nodePath.resolve(cwd, ledger)
        ? [record]
        : [];
    } catch {
      return []; // Invalid or fabricated records cannot authorize GREEN.
    }
  });
}

function hasCurrentFingerprint(cwd: string, record: ReviewJobRecord): boolean {
  try {
    return currentReviewIdentity(cwd, record, 'dispatch').fingerprint === record.source_fingerprint;
  } catch {
    return false;
  }
}

function reviewJobs(cwd: string) {
  const directory = jobsDirectory(cwd);
  if (!existsSync(directory) || !reviewIntegrityKeyExists()) return [];
  return readdirSync(directory).flatMap(file => {
    if (!file.endsWith('.json') || !isJobId(file.slice(0, -5))) return [];
    try {
      return [readJob(cwd, file.slice(0, -5))];
    } catch {
      return []; /* Unauthenticated records cannot establish coverage. */
    }
  });
}

function reviewPaths(cwd: string, paths: readonly string[] = []) {
  return new Set(
    paths.map(path => toReviewPath(nodePath.relative(cwd, nodePath.resolve(cwd, path)))),
  );
}

function scopedReviews(cwd: string, intake: string) {
  return reviewJobs(cwd).flatMap(job => {
    if (!isDeliveryReview(job)) return [];
    const targets = reviewPaths(cwd, effectiveReviewTargets(cwd, job));
    const context = reviewPaths(cwd, job.context);
    // The packet forbids submitting a changed intake again as context.
    return targets.has(intake) || context.has(intake) || addedPatchSpec(cwd, targets) === intake
      ? [{ job, targets, context }]
      : [];
  });
}

function matchingDeliveryReviews(
  cwd: string,
  jobs: ReturnType<typeof scopedReviews>,
  revisions: Iterable<DeliveryRevision>,
) {
  const matches = new Set<ReviewJobRecord>();
  for (const { paths, preimages, matchesPatch } of revisions) {
    if (matches.size === jobs.length) break;
    if (paths.length === 0) continue;
    for (const { job, targets } of jobs) {
      const covered = paths.every(path => targets.has(path)) || matchesPatch(targets);
      if (covered && !matches.has(job) && matchesDeliveryContent(cwd, job, preimages))
        matches.add(job);
    }
  }
  return matches;
}

function matchesDeliveryContent(
  cwd: string,
  job: ReviewJobRecord,
  preimages: DeliveryRevision['preimages'],
) {
  try {
    return (
      reviewIdentity(cwd, job.kind, job.targets, job.context ?? [], {
        planningContractUse: 'dispatch',
        closurePreimages: preimages,
      }).fingerprint === job.source_fingerprint
    );
  } catch {
    return false;
  }
}

function requestsChanges(data: Record<string, unknown> | undefined): boolean {
  return (
    data?.status === 'changes_requested' ||
    plainRecord(data?.reviewer_output)?.verdict === 'request_changes'
  );
}

function resolvedObjections(matches: Set<ReviewJobRecord>) {
  const resolved = new Set<string>();
  for (const job of matches) {
    const data = plainRecord(job.result?.data);
    if (
      job.state === 'completed' &&
      hasIndependentApproval(data) &&
      plainRecord(data?.reviewer_output)?.prior_findings_resolved === true
    ) {
      const ids = job.rechecks ?? [];
      for (const id of ids) resolved.add(id);
    }
  }
  return resolved;
}

function currentPatchApproval(cwd: string, record: ReviewJobRecord) {
  const targets = reviewPaths(cwd, record.targets);
  const intake = reviewedIntake(cwd, targets, reviewPaths(cwd, record.context));
  return intake && canRecoverPatchReview(cwd, intake, targets)
    ? deliveryReview(cwd, intake, reviewedRevisions(cwd, intake, 'HEAD')).approval
    : undefined;
}

function approvalAfterProgress(cwd: string, record: ReviewJobRecord): string | undefined {
  if (!isDeliveryReview(record) || !hasIndependentApproval(plainRecord(record.result?.data)))
    return;
  if (approvedBeforeDeliveryProgress(cwd, record)) return record.id;
  const approval = currentPatchApproval(cwd, record);
  if (!approval) return;
  // Closure may still use this exact review after the ticket in its context advances.
  if (approval.id === record.id) return record.id;
  if (newestFirst(approval, record) >= 0) return;
  const current =
    hasCurrentFingerprint(cwd, approval) || approvedBeforeDeliveryProgress(cwd, approval);
  return current ? approval.id : undefined;
}

// Limit follow-ups to the same ticket, targets and retained context. A new
// supporting file may answer an objection without changing the work itself.
function deliveryObjections(cwd: string, current: ReviewJobRecord): PriorReview[] {
  if (!isDeliveryReview(current)) return [];
  const targets = reviewPaths(cwd, current.targets);
  const context = reviewPaths(cwd, current.context);
  const intake = reviewedIntake(cwd, targets, context);
  if (!intake) return [];
  const jobs = scopedReviews(cwd, intake).filter(
    ({ job, targets: previous, context: evidence }) =>
      job.state === 'completed' &&
      targets.size === previous.size &&
      [...previous].every(path => targets.has(path)) &&
      (hasIndependentApproval(plainRecord(job.result?.data)) ||
        [...evidence].every(path => context.has(path))),
  );
  if (jobs.every(({ job }) => !requestsChanges(plainRecord(job.result?.data)))) return [];
  const matches = matchingDeliveryReviews(cwd, jobs, reviewedRevisions(cwd, intake, 'HEAD'));
  const resolved = resolvedObjections(matches);
  return [...matches].flatMap(job => {
    const data = plainRecord(job.result?.data);
    if (resolved.has(job.id) || !requestsChanges(data)) return [];
    const { summary, findings } = data?.reviewer_output as ReviewerOutput;
    return [{ review_id: job.id, summary, findings }];
  });
}

function collectReview(id: string) {
  return { gap: `Collect the existing review with safeword review status ${id}.` };
}

// A review of even one file can overturn the whole-change approval.
function currentDeliveryApproval(cwd: string, approval: ReviewJobRecord) {
  const newer = supersedingReview(cwd, approval);
  if (!newer) return { approval };
  if (newer.running) return collectReview(newer.id);
  return {
    gap: `A later review requested changes to part of the approved work. Check the findings from review ${newer.id} before repeating the whole-change review.`,
  };
}

/** Resolve current whole-change reviews without dispatching another reviewer. */
export function deliveryReview(
  cwd: string,
  intake: string,
  revisions: Iterable<DeliveryRevision>,
): { approval: ReviewJobRecord; gap?: never } | { gap: string; approval?: never } {
  const matches = matchingDeliveryReviews(cwd, scopedReviews(cwd, intake), revisions);
  const pending = [...matches].find(job => isActiveReviewJob(job) && !isActiveJobPastDeadline(job));
  if (pending) return collectReview(pending.id);
  const approvals: ReviewJobRecord[] = [];
  const resolved = resolvedObjections(matches);
  for (const job of matches) {
    if (job.state !== 'completed') continue;
    const data = plainRecord(job.result?.data);
    if (requestsChanges(data) && !resolved.has(job.id))
      return {
        gap: `Check the findings from review ${job.id}. Repeat the whole-change review with the same targets and supporting context, adding any missing evidence. Safeword includes the open findings automatically.`,
      };
    if (hasIndependentApproval(data)) approvals.push(job);
  }
  const approval = approvals.toSorted(newestFirst)[0];
  if (approval) return currentDeliveryApproval(cwd, approval);
  return {
    gap: `Request one independent review of every changed file. Include ${nodePath.basename(intake)} as a target if changed, otherwise as context.`,
  };
}

function currentIndependentQualityApproval(root: string, record: ReviewJobRecord) {
  const data = record.result?.data as Record<string, unknown> | undefined;
  const output = data?.reviewer_output as Record<string, unknown> | undefined;
  return (
    record.state === 'completed' &&
    hasIndependentApproval(data) &&
    data?.assigned_reviewer === data?.actual_reviewer &&
    output?.verdict === 'approve' &&
    matchesReview(root, record, currentReviewIdentity(root, record, 'dispatch'))
  );
}

/** Find the newest review of all retained targets, then verify its outcome and current inputs. */
export function currentDeliveryQualityReview(
  cwd: string,
  targets: readonly string[],
): string | undefined {
  try {
    const root = realpathSync.native(cwd);
    const relative = (path: string) => nodePath.relative(root, nodePath.resolve(root, path));
    const required = targets.map(path => relative(path));
    const covers = (paths: readonly string[]) => {
      const available = new Set(paths.map(path => relative(path)));
      return required.every(path => available.has(path));
    };
    const record = scenarioReviews(root, required).findLast(
      candidate => candidate.kind === 'quality-review' && covers(candidate.targets),
    );
    if (!record || !currentIndependentQualityApproval(root, record)) return undefined;
    if (!covers(effectiveReviewTargets(root, record) ?? [])) return undefined;
    return record.id;
  } catch {
    // An unreadable review history cannot establish the latest approval.
    return undefined;
  }
}

function approvedExecutableRedGateResult(
  record: ReviewJobRecord,
  scenario: string,
  ledger: string,
): CliResult {
  return createResult({
    state: 'healthy',
    findings: [
      {
        code: 'EXECUTABLE_RED_GATE_APPROVED',
        message: `GREEN is authorized for ${scenario} by a fresh independent executable RED review.`,
        severity: 'info',
      },
    ],
    data: {
      command: 'review gate executable-red',
      status: 'approved',
      review_id: record.id,
      scenario,
      ledger,
    },
  });
}

export function executableRedGate(cwd: string, scenario: string, ledger: string): CliResult {
  const matching = executableRedJobsForScenario(cwd, scenario, ledger);
  const current = matching.filter(record => hasCurrentFingerprint(cwd, record));
  // A published approval already deduplicates retries. Only authorize GREEN after its worker exits.
  const approved = current.find(
    record =>
      approvedCrossAgentReceipt(record) &&
      (record.pid === undefined || inspectReviewWorker(record.pid, record.id) !== 'match'),
  );
  if (approved !== undefined) return approvedExecutableRedGateResult(approved, scenario, ledger);

  let reason =
    matching.length > 0
      ? `The current executable RED review for ${scenario} is not an approved independent receipt.`
      : `No trusted executable RED receipt matches ${scenario}.`;
  reason =
    matching.length > 0 && current.length === 0
      ? `The executable RED approval for ${scenario} is stale because its declared proof inputs changed.`
      : reason;
  return createResult({
    state: 'action_required',
    findings: [{ code: 'EXECUTABLE_RED_GATE_BLOCKED', message: reason, severity: 'warning' }],
    data: { command: 'review gate executable-red', status: 'blocked', scenario, ledger },
  });
}

function isActiveReviewJob(record: ReviewJobRecord): boolean {
  if (record.pid === undefined) return false;
  // Active records are integrity-protected before reaching this point. A
  // launching PID is the authenticated initiating process; once the worker is
  // published, command-line inspection binds it to this exact review id.
  if (record.state === 'launching') return processExists(record.pid);
  return record.state === 'running' && inspectReviewWorker(record.pid, record.id) !== 'mismatch';
}

function validatedReviewJobStatus(cwd: string, id: string): CliResult {
  let record: ReviewJobRecord;
  try {
    record = readJob(cwd, id);
  } catch {
    const exists = isJobId(id) && existsSync(jobPath(cwd, id));
    return createResult({
      state: 'failed',
      errors: [
        {
          code: exists ? 'REVIEW_JOB_INVALID' : 'REVIEW_JOB_NOT_FOUND',
          message: exists ? `Review job ${id} is invalid.` : `Review job ${id} was not found.`,
          retryable: false,
        },
      ],
      data: { command: 'review status', review_id: id },
    });
  }
  try {
    const result = currentResult(cwd, record);
    const findings = [...result.findings];
    if (isDeliveryReview(record) && hasIndependentApproval(plainRecord(result.data))) {
      findings.push({
        code: 'REVIEW_INPUTS_CURRENT',
        severity: 'info',
        message:
          'The reviewed inputs still match. Reuse approval for the listed targets across commits. A saved diff covers only its contents.',
      });
    }
    return { ...result, findings, effects: { ...result.effects, network: [] } };
  } catch {
    return createResult({
      state: 'action_required',
      findings: [
        {
          code: 'REVIEW_STATUS_FAILED',
          message: 'The review exists, but its current status could not be validated or saved.',
          severity: 'warning',
        },
      ],
      data: { command: 'review status', status: 'blocked', review_id: id },
    });
  }
}

export function reviewJobStatus(
  cwd: string,
  requestedId?: string,
  options: { readonly allowMalformedReviewerOutput?: boolean } = {},
): CliResult {
  let id: string | undefined;
  try {
    id = requestedId ?? latestJobId(cwd);
  } catch {
    id = requestedId;
  }
  if (id === undefined) {
    return createResult({
      state: 'failed',
      errors: [
        { code: 'REVIEW_JOB_NOT_FOUND', message: 'No review job was found.', retryable: false },
      ],
      data: { command: 'review status' },
    });
  }
  if (options.allowMalformedReviewerOutput === true) {
    const data = authenticatedReviewReceiptData(cwd, id);
    if (data !== undefined) return createResult({ state: 'healthy', data });
  }
  return validatedReviewJobStatus(cwd, id);
}

export function cancelReviewJob(cwd: string, requestedId?: string): CliResult {
  try {
    const id = requestedId ?? latestJobId(cwd);
    if (id === undefined) return asCancelResult(reviewJobStatus(cwd, id));
    const canceled = withJobLock(cwd, id, () => {
      const record = readJob(cwd, id);
      if (record.state !== 'launching' && record.state !== 'running') return record;
      if (
        record.state === 'running' &&
        record.pid !== undefined &&
        inspectReviewWorker(record.pid, record.id) === 'match'
      ) {
        terminateReviewWorker(record.pid);
      }
      const next: ReviewJobRecord = {
        ...record,
        state: 'canceled',
        updated_at: new Date().toISOString(),
      };
      return writeJob(cwd, next);
    });
    return asCancelResult(currentResult(cwd, canceled));
  } catch {
    return asCancelResult(reviewJobStatus(cwd, requestedId));
  }
}

function asCancelResult(result: CliResult): CliResult {
  return {
    ...result,
    effects: { ...result.effects, network: [] },
    data: { ...(result.data as Record<string, unknown>), command: 'review cancel' },
  };
}

export function isJobId(value: string): boolean {
  return /^[a-f\d-]{36}$/u.test(value);
}

function inspectReviewWorker(pid: number, id: string): WorkerInspection {
  const inspected =
    process.platform === 'win32'
      ? spawnSync(
          processTool('powershell.exe'),
          [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            `(Get-CimInstance Win32_Process -Filter "ProcessId = ${pid}").CommandLine`,
          ],
          { encoding: 'utf8', timeout: 1000, windowsHide: true },
        )
      : spawnSync(processTool('ps'), ['-ww', '-p', String(pid), '-o', 'command='], {
          encoding: 'utf8',
          timeout: 1000,
        });
  if (inspected.status !== 0) return processExists(pid) ? 'unavailable' : 'mismatch';
  return /\breview run\b/u.test(inspected.stdout) &&
    inspected.stdout.includes(`--worker-job-id ${id}`)
    ? 'match'
    : 'mismatch';
}
