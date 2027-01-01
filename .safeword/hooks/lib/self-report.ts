import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs, {
  closeSync,
  constants as fsConstants,
  existsSync,
  fstatSync,
  ftruncateSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  renameSync,
  rmdirSync,
  statSync,
  unlinkSync,
} from 'node:fs';
import nodePath from 'node:path';
import process from 'node:process';

import { boundRedactionInput, redactSecrets } from './redact-secrets.js';
import { resolveRunIdentity } from './run-identity.js';
import {
  packageSafewordVersion,
  pinnedSafewordVersion,
  runningPluginVersion,
} from './safeword-cli.js';

export type RetroAgentId =
  'claude' | 'codex' | 'antigravity' | 'grok' | 'cursor' | 'opencode' | 'unknown';

export type RetroFindingType = 'bug' | 'rough-edge' | 'gap';
export type RetroSource = 'auto' | 'agent';

export interface RetroRecord {
  id: string;
  firstSeen: string;
  lastSeen: string;
  occurrences: number;
  source: RetroSource;
  type: RetroFindingType;
  agent: RetroAgentId;
  component: string;
  summary: string;
  evidence?: string;
  version?: string;
}

export interface RetroConfig {
  capture: boolean;
  retro: boolean;
}

const VALID_TYPES = new Set<RetroFindingType>(['bug', 'rough-edge', 'gap']);
const VALID_AGENTS = new Set<RetroAgentId>([
  'claude',
  'codex',
  'antigravity',
  'grok',
  'cursor',
  'opencode',
  'unknown',
]);
const SAFE_SEMVER_PATTERN = /^[vV]?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u;
export const MAX_RETRO_LEDGER_BYTES = 2 * 1024 * 1024;
export function isRetroFindingType(value: unknown): value is RetroFindingType {
  return typeof value === 'string' && VALID_TYPES.has(value as RetroFindingType);
}

function detectFallbackHostFromEnv(env: Record<string, string | undefined>): RetroAgentId {
  if (Boolean(env.ANTIGRAVITY_AGENT) || Boolean(env.ANTIGRAVITY_CLI_ALIAS)) return 'antigravity';
  if (Boolean(env.OPENCODE) || Boolean(env.OPENCODE_CONFIG_DIR)) return 'opencode';
  if (Boolean(env.CURSOR_PLUGIN_ROOT) || Boolean(env.CURSOR_TRACE_ID)) return 'cursor';
  if (env.CODEX_CI !== undefined && env.CODEX_CI !== '') return 'codex';
  if (
    Boolean(env.CLAUDECODE) ||
    Boolean(env.CLAUDE_CODE_ENTRYPOINT) ||
    Boolean(env.CLAUDE_PLUGIN_ROOT) ||
    Boolean(env.CLAUDE_PROJECT_DIR)
  ) {
    return 'claude';
  }
  return 'unknown';
}

export function detectAgent(
  env: Record<string, string | undefined> = process.env,
  rawInput: unknown = {},
): RetroAgentId {
  // The adapter's declaration wins over inherited host variables. GROK_HOME only
  // names a profile directory, so it never identifies the running host.
  const declared = env.SAFEWORD_AGENT_RUNTIME as RetroAgentId | undefined;
  if (declared && declared !== 'unknown' && VALID_AGENTS.has(declared)) return declared;
  if (
    Boolean(env.GROK_PLUGIN_ROOT) ||
    env.CURSOR_PLUGIN_ROOT?.includes(`${nodePath.sep}.grok${nodePath.sep}`) === true
  ) {
    return 'grok';
  }
  const resolved = resolveRunIdentity(rawInput, { env }).runtime;
  return resolved === 'unknown' ? detectFallbackHostFromEnv(env) : resolved;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readRetroConfig(projectDirectory: string): RetroConfig {
  try {
    const raw = readFileSync(nodePath.join(projectDirectory, '.safeword', 'config.json'), 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainRecord(parsed)) return { capture: true, retro: false };
    const retroField = parsed.retro;
    const selfReportField = parsed.selfReport;
    const retro = retroField === true || (isPlainRecord(retroField) && retroField.enabled === true);
    const captureDisabled =
      (isPlainRecord(selfReportField) && selfReportField.capture === false) ||
      (isPlainRecord(retroField) && retroField.capture === false);
    return { capture: !captureDisabled, retro };
  } catch {
    return { capture: true, retro: false };
  }
}

function canonicalPath(targetPath: string): string {
  try {
    return nodePath.resolve(process.cwd(), targetPath);
  } catch {
    return targetPath;
  }
}

function samePhysicalDirectory(left: string, right: string): boolean {
  try {
    const leftStats = statSync(left);
    const rightStats = statSync(right);
    return leftStats.dev === rightStats.dev && leftStats.ino === rightStats.ino;
  } catch {
    return canonicalPath(left) === canonicalPath(right);
  }
}

function ownsGitLedger(projectDirectory: string, toplevel: string): boolean {
  if (samePhysicalDirectory(toplevel, projectDirectory)) return true;
  const projectConfigured = existsSync(nodePath.join(projectDirectory, '.safeword'));
  const toplevelConfigured = existsSync(nodePath.join(toplevel, '.safeword'));
  return !projectConfigured && toplevelConfigured;
}

export function resolveRetrosPath(projectDirectory: string): string {
  const dotGit = nodePath.join(projectDirectory, '.git');
  const dotGitStats = lstatSync(dotGit, { throwIfNoEntry: false });
  if (
    dotGitStats?.isDirectory() &&
    !dotGitStats.isSymbolicLink() &&
    existsSync(nodePath.join(dotGit, 'HEAD'))
  ) {
    return nodePath.join(dotGit, 'safeword', 'retros.jsonl');
  }
  const result = spawnSync('git', ['rev-parse', '--show-toplevel', '--git-common-dir'], {
    cwd: projectDirectory,
    encoding: 'utf8',
    timeout: 5000,
  });
  if (result.status === 0) {
    const lines = result.stdout
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean);
    const [toplevel, common] = lines;
    if (toplevel && common && ownsGitLedger(projectDirectory, toplevel)) {
      const resolvedCommon = nodePath.isAbsolute(common)
        ? common
        : nodePath.resolve(projectDirectory, common);
      return nodePath.join(resolvedCommon, 'safeword', 'retros.jsonl');
    }
  }
  return nodePath.join(projectDirectory, '.safeword', 'retros.jsonl');
}

function normalizeField(value: string, maxLength: number): string {
  return redactSecrets(boundRedactionInput(value))
    .replaceAll(/\s+/gu, ' ')
    .trim()
    .slice(0, maxLength)
    .trimEnd();
}

export function retroFingerprint(
  type: RetroFindingType,
  component: string,
  summary: string,
): string {
  const normalizedComponent = normalizeField(component || 'safeword', 80).toLowerCase();
  const normalizedSummary = normalizeField(summary, 240).toLowerCase();
  const key = `${type}|${normalizedComponent}|${normalizedSummary}`;
  return createHash('sha256').update(key).digest('hex').slice(0, 12);
}

function isSafeParentDirectory(directory: string, createIfMissing: boolean): boolean {
  const stats = lstatSync(directory, { throwIfNoEntry: false });
  if (stats === undefined) {
    if (!createIfMissing) return false;
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const created = lstatSync(directory, { throwIfNoEntry: false });
    return Boolean(created?.isDirectory() && !created.isSymbolicLink());
  }
  return stats.isDirectory() && !stats.isSymbolicLink();
}

function isSafeLedgerEntry(filePath: string): boolean {
  const stats = lstatSync(filePath, { throwIfNoEntry: false });
  if (stats === undefined) return true;
  return stats.isFile() && !stats.isSymbolicLink() && stats.nlink === 1;
}

function readExactBytes(descriptor: number, byteLength: number): Buffer | undefined {
  if (byteLength === 0) return Buffer.alloc(0);
  const buffer = Buffer.alloc(byteLength);
  let offset = 0;
  while (offset < byteLength) {
    const chunk = readSync(descriptor, buffer, offset, byteLength - offset, offset);
    if (chunk <= 0) return undefined;
    offset += chunk;
  }
  return buffer;
}

function writeAllBytes(descriptor: number, buffer: Buffer): boolean {
  let offset = 0;
  try {
    while (offset < buffer.length) {
      const written = fs.writeSync(descriptor, buffer, offset, buffer.length - offset);
      if (written <= 0) return false;
      offset += written;
    }
    return true;
  } catch {
    return false;
  }
}

function readSafeLedgerText(filePath: string): string | undefined {
  const directory = nodePath.dirname(filePath);
  if (!isSafeParentDirectory(directory, false) || !isSafeLedgerEntry(filePath)) return undefined;
  if (!existsSync(filePath)) return undefined;
  let descriptor: number | undefined;
  try {
    descriptor = openSync(filePath, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    const opened = fstatSync(descriptor);
    if (!opened.isFile() || opened.nlink !== 1) return undefined;
    return readExactBytes(descriptor, opened.size)?.toString('utf8');
  } catch {
    return undefined;
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

function mergeRetroRow(existing: RetroRecord, incoming: RetroRecord, count: number): void {
  existing.occurrences += count;
  if (incoming.firstSeen < existing.firstSeen) existing.firstSeen = incoming.firstSeen;
  if (incoming.lastSeen >= existing.lastSeen) existing.lastSeen = incoming.lastSeen;
  existing.agent = incoming.agent;
  if (incoming.evidence) existing.evidence = incoming.evidence;
  if (incoming.version) existing.version = incoming.version;
}

function parseLedgerLine(line: string): RetroRecord | undefined {
  try {
    const record = JSON.parse(line) as RetroRecord;
    if (!isRetroFindingType(record?.type) || typeof record.id !== 'string') return undefined;
    if (typeof record.component !== 'string' || typeof record.summary !== 'string') {
      return undefined;
    }
    const firstSeen = typeof record.firstSeen === 'string' ? record.firstSeen : '';
    const lastSeen = typeof record.lastSeen === 'string' ? record.lastSeen : firstSeen;
    const source: RetroSource = record.source === 'auto' ? 'auto' : 'agent';
    const agent: RetroAgentId = typeof record.agent === 'string' ? record.agent : 'unknown';
    return { ...record, firstSeen, lastSeen, source, agent };
  } catch {
    return undefined;
  }
}

function foldRetroText(content: string): RetroRecord[] {
  const folded = new Map<string, RetroRecord>();
  for (const line of content.split('\n')) {
    if (line.trim().length === 0) continue;
    const record = parseLedgerLine(line);
    if (!record) continue;
    const count =
      typeof record.occurrences === 'number' &&
      Number.isInteger(record.occurrences) &&
      record.occurrences >= 1
        ? record.occurrences
        : 1;
    const existing = folded.get(record.id);
    if (existing) {
      mergeRetroRow(existing, record, count);
    } else {
      folded.set(record.id, { ...record, occurrences: count });
    }
  }
  return [...folded.values()];
}

/** One row per finding. Lines this version cannot parse are kept verbatim. */
function compactRetroText(content: string): string {
  const unparsed = content
    .split('\n')
    .filter(line => line.trim().length > 0 && parseLedgerLine(line) === undefined);
  const rows = foldRetroText(content).map(row => JSON.stringify(row));
  return `${[...unparsed, ...rows].join('\n')}\n`;
}

function readRetroRecordsFromPath(filePath: string): RetroRecord[] {
  const content = readSafeLedgerText(filePath);
  if (content === undefined) return [];
  return foldRetroText(content);
}

export function readRetroRecords(projectDirectory: string): RetroRecord[] {
  return readRetroRecordsFromPath(resolveRetrosPath(projectDirectory));
}

const LOCK_WAIT_BUFFER = new Int32Array(new SharedArrayBuffer(4));
const LOCK_ACQUIRE_TIMEOUT_MS = 4000;
const STALE_LOCK_CHECK_MS = 250;

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException)?.code === 'EPERM';
  }
}

const OWNER_TOKEN_PATTERN = /^owner-(\d+)-/u;

function parseOwnerTokenPid(entryName: string): number | undefined {
  const match = OWNER_TOKEN_PATTERN.exec(entryName);
  if (!match?.[1]) return undefined;
  const pid = Number(match[1]);
  return Number.isInteger(pid) && pid > 0 ? pid : undefined;
}

function cleanupLockDirectory(directoryPath: string, tokenName: string): void {
  try {
    unlinkSync(nodePath.join(directoryPath, tokenName));
  } catch {
    // Token was already removed.
  }
  try {
    rmdirSync(directoryPath);
  } catch {
    // Non-empty (already replaced by a new live owner) or already removed.
  }
}

function tryBreakStaleLedgerLock(lockPath: string): boolean {
  const stats = lstatSync(lockPath, { throwIfNoEntry: false });
  if (stats === undefined) return true;
  if (stats.isSymbolicLink() || !stats.isDirectory()) return false;

  let entries: string[];
  try {
    entries = readdirSync(lockPath);
  } catch (error) {
    return (error as NodeJS.ErrnoException)?.code === 'ENOENT';
  }

  const now = Date.now();
  if (entries.length === 0) {
    if (now - stats.mtimeMs >= STALE_LOCK_CHECK_MS) {
      try {
        rmdirSync(lockPath);
      } catch {
        // Another contender already replaced or removed the empty directory.
      }
    }
    return true;
  }

  let removedDeadToken = false;
  for (const entryName of entries) {
    const pid = parseOwnerTokenPid(entryName);
    if (pid === undefined) return false;
    const entryPath = nodePath.join(lockPath, entryName);
    const entryStats = lstatSync(entryPath, { throwIfNoEntry: false });
    if (entryStats === undefined) continue;
    if (entryStats.isSymbolicLink() || !entryStats.isFile()) return false;
    if (now - entryStats.mtimeMs < STALE_LOCK_CHECK_MS) continue;
    if (!isProcessAlive(pid)) {
      try {
        unlinkSync(entryPath);
        removedDeadToken = true;
      } catch {
        // Another reclaimer already removed this exact dead owner token.
      }
    }
  }

  if (removedDeadToken) {
    try {
      rmdirSync(lockPath);
    } catch {
      // Non-empty (a live contender already published its replacement lock) or already removed.
    }
  }
  return true;
}

function createStagedLockDirectory(
  parentDirectory: string,
): { stagingPath: string; tokenName: string } | undefined {
  const suffix = `${String(process.pid)}-${randomUUID()}`;
  const stagingPath = nodePath.join(parentDirectory, `.retros-lock-stage-${suffix}`);
  const tokenName = `owner-${suffix}`;
  let tokenFd: number | undefined;
  try {
    mkdirSync(stagingPath, { mode: 0o700 });
    const dirStats = lstatSync(stagingPath, { throwIfNoEntry: false });
    if (!dirStats?.isDirectory() || dirStats.isSymbolicLink()) return undefined;
    tokenFd = openSync(
      nodePath.join(stagingPath, tokenName),
      fsConstants.O_CREAT |
        fsConstants.O_EXCL |
        fsConstants.O_WRONLY |
        (fsConstants.O_NOFOLLOW ?? 0),
      0o600,
    );
    if (!writeAllBytes(tokenFd, Buffer.from(`${String(process.pid)}\n`, 'utf8'))) {
      cleanupLockDirectory(stagingPath, tokenName);
      return undefined;
    }
    return { stagingPath, tokenName };
  } catch {
    cleanupLockDirectory(stagingPath, tokenName);
    return undefined;
  } finally {
    if (tokenFd !== undefined) closeSync(tokenFd);
  }
}

export function withExclusivePathLock<T>(
  filePath: string,
  createDirectory: boolean,
  action: () => T,
): T | undefined {
  const directory = nodePath.dirname(filePath);
  if (!isSafeParentDirectory(directory, createDirectory)) return undefined;
  const staged = createStagedLockDirectory(directory);
  if (!staged) return undefined;

  const lockPath = `${filePath}.lock`;
  const deadline = Date.now() + LOCK_ACQUIRE_TIMEOUT_MS;
  let acquired = false;

  try {
    while (!acquired) {
      try {
        const existing = lstatSync(lockPath, { throwIfNoEntry: false });
        if (existing !== undefined && (existing.isSymbolicLink() || !existing.isDirectory())) {
          return undefined;
        }
        renameSync(staged.stagingPath, lockPath);
        acquired = true;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException)?.code;
        if (code !== 'EEXIST' && code !== 'ENOTEMPTY' && code !== 'EBUSY') {
          return undefined;
        }
        if (!tryBreakStaleLedgerLock(lockPath) || Date.now() >= deadline) {
          return undefined;
        }
        Atomics.wait(LOCK_WAIT_BUFFER, 0, 0, 2);
      }
    }
    return action();
  } finally {
    if (acquired) {
      cleanupLockDirectory(lockPath, staged.tokenName);
    } else {
      cleanupLockDirectory(staged.stagingPath, staged.tokenName);
    }
  }
}

/**
 * Replace a full ledger with its folded rows plus the new event. The caller holds the
 * lock; the rename keeps unlocked readers on either the old or the new complete file.
 */
function compactLedgerWithEvent(
  filePath: string,
  original: string,
  payload: string,
  eventId: string,
): RetroRecord | undefined {
  const compacted = compactRetroText(`${original}\n${payload}`);
  const buffer = Buffer.from(compacted, 'utf8');
  if (buffer.length > MAX_RETRO_LEDGER_BYTES) return undefined;
  const temporaryPath = `${filePath}.compact-${String(process.pid)}-${randomUUID()}`;
  let descriptor: number | undefined;
  try {
    descriptor = openSync(
      temporaryPath,
      fsConstants.O_CREAT |
        fsConstants.O_EXCL |
        fsConstants.O_WRONLY |
        (fsConstants.O_NOFOLLOW ?? 0),
      0o600,
    );
    if (!writeAllBytes(descriptor, buffer)) return undefined;
    renameSync(temporaryPath, filePath);
    return foldRetroText(compacted).find(row => row.id === eventId);
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
    try {
      unlinkSync(temporaryPath);
    } catch {
      // Already renamed into place, or never created.
    }
  }
}

function appendAndVerifyRetroEvent(filePath: string, event: RetroRecord): RetroRecord | undefined {
  const payload = `${JSON.stringify(event)}\n`;
  if (Buffer.byteLength(payload, 'utf8') > MAX_RETRO_LEDGER_BYTES) return undefined;

  return withExclusivePathLock(filePath, true, () => {
    if (!isSafeLedgerEntry(filePath)) return undefined;
    let descriptor: number | undefined;
    try {
      descriptor = fs.openSync(
        filePath,
        fsConstants.O_RDWR |
          fsConstants.O_CREAT |
          fsConstants.O_APPEND |
          (fsConstants.O_NOFOLLOW ?? 0),
        0o600,
      );
      const opened = fstatSync(descriptor);
      if (!opened.isFile() || opened.nlink !== 1) {
        return undefined;
      }
      const originalBytes = readExactBytes(descriptor, opened.size);
      if (!originalBytes) return undefined;
      const beforeCount =
        foldRetroText(originalBytes.toString('utf8')).find(row => row.id === event.id)
          ?.occurrences ?? 0;
      const needsLeadingNewline =
        originalBytes.length > 0 && originalBytes[originalBytes.length - 1] !== 0x0a;
      const framedBuffer = Buffer.from(needsLeadingNewline ? `\n${payload}` : payload, 'utf8');
      if (originalBytes.length + framedBuffer.length > MAX_RETRO_LEDGER_BYTES) {
        return compactLedgerWithEvent(filePath, originalBytes.toString('utf8'), payload, event.id);
      }
      if (!writeAllBytes(descriptor, framedBuffer)) {
        try {
          ftruncateSync(descriptor, originalBytes.length);
        } catch {
          // Best-effort rollback of partial trailing bytes.
        }
        return undefined;
      }
      const updatedBytes = readExactBytes(descriptor, originalBytes.length + framedBuffer.length);
      const stored = updatedBytes
        ? foldRetroText(updatedBytes.toString('utf8')).find(row => row.id === event.id)
        : undefined;
      if (stored?.occurrences !== beforeCount + 1) {
        try {
          ftruncateSync(descriptor, originalBytes.length);
        } catch {
          // Best-effort rollback when verified readback does not match.
        }
        return undefined;
      }
      return stored;
    } catch {
      return undefined;
    } finally {
      if (descriptor !== undefined) closeSync(descriptor);
    }
  });
}

function sanitizeVersionField(candidate: unknown): string | undefined {
  if (typeof candidate !== 'string') return undefined;
  const trimmed = candidate.trim();
  if (trimmed.length === 0 || trimmed.length > 64) return undefined;
  if (!SAFE_SEMVER_PATTERN.test(trimmed)) return undefined;
  if (redactSecrets(trimmed) !== trimmed) return undefined;
  return trimmed;
}

function resolveCurrentVersion(
  projectDirectory: string,
  explicitVersion: string | undefined,
): string | undefined {
  const candidates = [
    explicitVersion,
    runningPluginVersion(),
    pinnedSafewordVersion(projectDirectory),
    packageSafewordVersion(projectDirectory),
  ];
  for (const candidate of candidates) {
    const valid = sanitizeVersionField(candidate);
    if (valid !== undefined) return valid;
  }
  return undefined;
}

export function recordRetroEntry(
  projectDirectory: string,
  entry: {
    source: RetroSource;
    type: RetroFindingType;
    component: string;
    summary: string;
    evidence?: string;
    agent?: RetroAgentId;
    version?: string;
  },
): RetroRecord | undefined {
  try {
    if (!isRetroFindingType(entry.type)) return undefined;
    const source: RetroSource = entry.source === 'auto' ? 'auto' : 'agent';
    if (source === 'auto' && !readRetroConfig(projectDirectory).capture) return undefined;
    const component = normalizeField(entry.component || 'safeword', 80);
    const summary = normalizeField(entry.summary, 240);
    if (!summary) return undefined;
    const evidence = entry.evidence ? normalizeField(entry.evidence, 400) : undefined;
    const id = retroFingerprint(entry.type, component, summary);
    const now = new Date().toISOString();
    const agent =
      entry.agent !== undefined && VALID_AGENTS.has(entry.agent) ? entry.agent : detectAgent();
    const version = resolveCurrentVersion(projectDirectory, entry.version);
    const event: RetroRecord = {
      id,
      firstSeen: now,
      lastSeen: now,
      occurrences: 1,
      source,
      type: entry.type,
      agent,
      component,
      summary,
      ...(evidence && { evidence }),
      ...(version && { version }),
    };
    const filePath = resolveRetrosPath(projectDirectory);
    return appendAndVerifyRetroEvent(filePath, event);
  } catch {
    return undefined;
  }
}

export type ClearRetroOutcome = 'cleared' | 'absent' | 'failed';

export function clearRetroLedger(projectDirectory: string): ClearRetroOutcome {
  const filePath = resolveRetrosPath(projectDirectory);
  const directory = nodePath.dirname(filePath);
  const directoryStats = lstatSync(directory, { throwIfNoEntry: false });
  if (directoryStats === undefined) return 'absent';
  if (!directoryStats.isDirectory() || directoryStats.isSymbolicLink()) return 'failed';

  return (
    withExclusivePathLock<ClearRetroOutcome>(filePath, false, () => {
      const stats = lstatSync(filePath, { throwIfNoEntry: false });
      if (stats === undefined) return 'absent';
      if (!isSafeLedgerEntry(filePath)) return 'failed';
      try {
        unlinkSync(filePath);
        return 'cleared';
      } catch (error) {
        return (error as NodeJS.ErrnoException)?.code === 'ENOENT' ? 'absent' : 'failed';
      }
    }) ?? 'failed'
  );
}

export function sanitizeInternalStack(stack: string | undefined): string | undefined {
  if (!stack) return undefined;
  const frames = stack
    .split('\n')
    .slice(1)
    .map(line => line.trim().replaceAll('\\', '/'))
    .filter(line =>
      /(?:\/\.safeword\/|\/templates\/hooks\/|\/packages\/cli\/|\/runtime\/|\/safeword\/dist\/)/u.test(
        line,
      ),
    )
    .slice(0, 3)
    .map(line =>
      redactSecrets(
        line.replace(
          /^.*?(?=(?:\.safeword|templates\/hooks|packages\/cli|runtime|safeword\/dist)\/)/u,
          '',
        ),
      ),
    );
  return frames.length > 0 ? frames.join(' <- ') : undefined;
}

export const CRASH_CAPTURE_ACK_ENV = 'SAFEWORD_CRASH_CAPTURE_ACK_TOKEN';

export function formatCrashCaptureAck(token: string): string {
  return `[safeword-crash-captured:${token}]`;
}

export function formatPolicyDenialAck(token: string): string {
  return `[safeword-policy-denied:${token}]`;
}

export function installCrashCapture(
  source: string,
  initialProjectDirectory?: string,
  runtime?: RetroAgentId,
  exitCode = 0,
): {
  setProject(directory: string): void;
  capture(reason: unknown): void;
  readonly ackToken: string | undefined;
} {
  const ackToken = process.env[CRASH_CAPTURE_ACK_ENV];
  if (ackToken !== undefined) {
    delete process.env[CRASH_CAPTURE_ACK_ENV];
  }
  let hasExplicitProject = initialProjectDirectory !== undefined;
  let projectDirectory = initialProjectDirectory ?? process.env.CLAUDE_PROJECT_DIR;
  const captureWithReceipt = (reason: unknown): boolean => {
    const target = projectDirectory ?? process.cwd();
    if (hasExplicitProject || existsSync(nodePath.join(target, '.safeword'))) {
      const thrown = reason instanceof Error ? reason : new Error(String(reason));
      const agent = runtime ?? detectAgent();
      const recorded = recordRetroEntry(target, {
        source: 'auto',
        type: 'bug',
        component: source,
        summary: `Uncaught ${thrown.name || 'Error'} in ${source}`,
        evidence: sanitizeInternalStack(thrown.stack),
        agent,
      });
      return recorded !== undefined;
    }
    return false;
  };
  const capture = (reason: unknown): void => {
    captureWithReceipt(reason);
  };
  const onFatal = (reason: unknown): void => {
    const recorded = captureWithReceipt(reason);
    if (recorded && ackToken) {
      process.stderr.write(`${formatCrashCaptureAck(ackToken)}\n`);
    }
    if (exitCode !== 0) {
      const detail = reason instanceof Error ? reason.message : String(reason);
      process.stderr.write(`Safeword ${source} failed: ${detail}\n`);
    }
    process.exit(exitCode);
  };
  process.on('uncaughtException', onFatal);
  process.on('unhandledRejection', onFatal);
  return {
    setProject(directory: string): void {
      hasExplicitProject = true;
      projectDirectory = directory;
    },
    capture,
    ackToken,
  };
}

export function captureGateEscalation(
  projectDirectory: string,
  _sessionId: string | undefined,
  pattern: string,
): void {
  recordRetroEntry(projectDirectory, {
    source: 'auto',
    type: 'rough-edge',
    component: 'quality-gate',
    summary: `Repeated gate block in one session: ${pattern}`,
  });
}

export function captureSkipOverride(
  projectDirectory: string,
  component: string,
  reason: string,
): void {
  if (!existsSync(nodePath.join(projectDirectory, '.safeword'))) return;
  recordRetroEntry(projectDirectory, {
    source: 'auto',
    type: 'rough-edge',
    component,
    summary: `Used skip override on ${component}`,
    evidence: `skip: ${reason}`,
  });
}

export function extractRedactedCrashEvidence(rawDetail: string): string | undefined {
  return redactSecrets(boundRedactionInput(rawDetail))
    .split(/\r?\n/u)
    .find(line => line.trim().length > 0);
}

export function finalizeSpawnedChildHookCapture(options: {
  hookPath: string;
  projectDirectory: string;
  childAckToken: string;
  outerAckToken?: string;
  agent: RetroAgentId;
  rawStderr: string;
  status: number | undefined;
  error: Error | undefined;
}): { stderr: string; handledCrash: boolean } {
  const {
    hookPath,
    projectDirectory,
    childAckToken,
    outerAckToken,
    agent,
    rawStderr,
    status,
    error,
  } = options;
  const childCrashMarker = formatCrashCaptureAck(childAckToken);
  const childPolicyMarker = formatPolicyDenialAck(childAckToken);
  const childRecorded = rawStderr.includes(childCrashMarker);
  const policyDenied = rawStderr.includes(childPolicyMarker) || status === 3 || status === 4;
  const cleanedStderr = rawStderr
    .replaceAll(`${childCrashMarker}\n`, '')
    .replaceAll(childCrashMarker, '')
    .replaceAll(`${childPolicyMarker}\n`, '')
    .replaceAll(childPolicyMarker, '');

  let handledCrash = childRecorded;
  if ((error !== undefined || (status ?? 0) !== 0) && !childRecorded && !policyDenied) {
    if (
      existsSync(nodePath.join(projectDirectory, '.safeword')) &&
      readRetroConfig(projectDirectory).capture
    ) {
      const parentDirectory = nodePath.basename(nodePath.dirname(hookPath));
      const stem = nodePath.basename(hookPath, nodePath.extname(hookPath));
      const component =
        parentDirectory === 'codex' || parentDirectory === 'grok'
          ? `${parentDirectory}-${stem}`
          : stem;
      const rawDetail =
        cleanedStderr.trim() || error?.message || `exit ${String(status ?? 'signal')}`;
      recordRetroEntry(projectDirectory, {
        source: 'auto',
        type: 'bug',
        component,
        summary: `Uncaught startup failure in ${component}`,
        evidence: extractRedactedCrashEvidence(rawDetail),
        agent,
      });
    }
    handledCrash = true;
  }

  const needsTrailingNewline = cleanedStderr !== '' && !cleanedStderr.endsWith('\n');
  const stderrWithOuterAck =
    handledCrash && outerAckToken
      ? `${cleanedStderr}${needsTrailingNewline ? '\n' : ''}${formatCrashCaptureAck(outerAckToken)}\n`
      : cleanedStderr;
  return { stderr: stderrWithOuterAck, handledCrash };
}

export function buildRetroFrictionNudge(projectDirectory: string): string | undefined {
  if (!readRetroConfig(projectDirectory).retro) return undefined;
  return 'Safeword retro (opt-in): after helping the user, if this turn exposed a Safeword bug, rough-edge, or gap, record it once via `safeword retro record --type <bug|rough-edge|gap> --component <name> --summary "<1 line>" --evidence "<quote or command>"`.';
}
