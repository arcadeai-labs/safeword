import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs, {
  closeSync,
  constants as fsConstants,
  existsSync,
  fstatSync,
  ftruncateSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  statSync,
  unlinkSync,
} from 'node:fs';
import nodePath from 'node:path';
import process from 'node:process';

import { resolveRunIdentity } from './run-identity.js';
import {
  packageSafewordVersion,
  pinnedSafewordVersion,
  runningPluginVersion,
} from './safeword-cli.js';

export type RetroAgentId =
  'claude' | 'codex' | 'antigravity' | 'grok-build' | 'cursor' | 'opencode' | 'unknown';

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
export const MAX_RETRO_LEDGER_BYTES = 2 * 1024 * 1024;

const SECRET_REDACTION_PATTERNS: readonly RegExp[] = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/gu,
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/gu,
  /\bBearer\s+[\w.~+/=-]{16,}\b/gu,
  /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}\b/gu,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{24,}\b/gu,
  /\bgithub_pat_\w{24,}\b/gu,
  /\bnpm_[A-Za-z0-9]{24,}\b/gu,
  /\bpypi-[\w-]{24,}\b/gu,
  /\bAIza[\w-]{30,}\b/gu,
  /\bsk-[\w-]{16,}\b/gu,
  /\bAKIA[0-9A-Z]{16}\b/gu,
  /\bxox[baprs]-[A-Za-z0-9-]{16,}\b/gu,
];

const URL_CREDENTIAL_PATTERN = /\b([a-z][a-z\d+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/giu;
const KEY_VALUE_SECRET_PATTERN =
  /\b(api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|password|passwd|secret)\s*([:=])\s*['"]?(?!\[REDACTED\])[^\s'",;]{8,}['"]?/giu;

export function isRetroFindingType(value: unknown): value is RetroFindingType {
  return typeof value === 'string' && VALID_TYPES.has(value as RetroFindingType);
}

export function detectAgent(
  env: Record<string, string | undefined> = process.env,
  rawInput: unknown = {},
): RetroAgentId {
  if (
    Boolean(env.GROK_PLUGIN_ROOT) ||
    Boolean(env.GROK_HOME) ||
    env.CURSOR_PLUGIN_ROOT?.includes(`${nodePath.sep}.grok${nodePath.sep}`) === true
  ) {
    return 'grok-build';
  }
  return resolveRunIdentity(rawInput, { env }).runtime;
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

export const readSelfReportConfig = readRetroConfig;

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

export function redactSecrets(value: string): string {
  let sanitized = value.replaceAll(URL_CREDENTIAL_PATTERN, '$1[REDACTED]@');
  for (const pattern of SECRET_REDACTION_PATTERNS) {
    sanitized = sanitized.replaceAll(pattern, '[REDACTED]');
  }
  return sanitized.replaceAll(KEY_VALUE_SECRET_PATTERN, '$1$2[REDACTED]');
}

function normalizeField(value: string, maxLength: number): string {
  return redactSecrets(value).replaceAll(/\s+/gu, ' ').trim().slice(0, maxLength).trimEnd();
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
    return record;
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

function readRetroRecordsFromPath(filePath: string): RetroRecord[] {
  const content = readSafeLedgerText(filePath);
  if (content === undefined) return [];
  return foldRetroText(content);
}

export function readRetroRecords(projectDirectory: string): RetroRecord[] {
  return readRetroRecordsFromPath(resolveRetrosPath(projectDirectory));
}

export const readReports = readRetroRecords;

const LOCK_WAIT_BUFFER = new Int32Array(new SharedArrayBuffer(4));
const LOCK_ACQUIRE_TIMEOUT_MS = 4000;
const STALE_LOCK_CHECK_MS = 5000;
const STALE_LOCK_FORCE_MS = 30_000;

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException)?.code === 'EPERM';
  }
}

function tryBreakStaleLedgerLock(lockPath: string): boolean {
  const stats = lstatSync(lockPath, { throwIfNoEntry: false });
  if (stats === undefined) return true;
  if (stats.isSymbolicLink() || !stats.isFile() || stats.nlink !== 1) return false;
  const ageMs = Date.now() - stats.mtimeMs;
  if (ageMs < STALE_LOCK_CHECK_MS) return true;
  const rawPid = Number(readSafeLedgerText(lockPath)?.trim() ?? '');
  if (ageMs >= STALE_LOCK_FORCE_MS || !isProcessAlive(rawPid)) {
    try {
      if (lstatSync(lockPath, { throwIfNoEntry: false })?.ino === stats.ino) {
        unlinkSync(lockPath);
      }
    } catch {
      // Another contender already removed the stale lock.
    }
  }
  return true;
}

function withRetroLedgerLock<T>(
  filePath: string,
  createDirectory: boolean,
  action: () => T,
): T | undefined {
  const directory = nodePath.dirname(filePath);
  if (!isSafeParentDirectory(directory, createDirectory)) return undefined;
  const lockPath = `${filePath}.lock`;
  const deadline = Date.now() + LOCK_ACQUIRE_TIMEOUT_MS;
  let ownedInode: number | undefined;

  while (ownedInode === undefined) {
    let lockFd: number | undefined;
    try {
      lockFd = openSync(
        lockPath,
        fsConstants.O_CREAT |
          fsConstants.O_EXCL |
          fsConstants.O_WRONLY |
          (fsConstants.O_NOFOLLOW ?? 0),
        0o600,
      );
      const lockStat = fstatSync(lockFd);
      if (!lockStat.isFile() || lockStat.nlink !== 1) return undefined;
      if (!writeAllBytes(lockFd, Buffer.from(`${String(process.pid)}\n`, 'utf8'))) {
        try {
          if (lstatSync(lockPath, { throwIfNoEntry: false })?.ino === lockStat.ino) {
            unlinkSync(lockPath);
          }
        } catch {
          // Ignore cleanup failure after partial lock write.
        }
        return undefined;
      }
      ownedInode = lockStat.ino;
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'EEXIST') return undefined;
      if (!tryBreakStaleLedgerLock(lockPath) || Date.now() >= deadline) return undefined;
      Atomics.wait(LOCK_WAIT_BUFFER, 0, 0, 2);
    } finally {
      if (lockFd !== undefined) closeSync(lockFd);
    }
  }

  try {
    return action();
  } finally {
    try {
      if (lstatSync(lockPath, { throwIfNoEntry: false })?.ino === ownedInode) {
        unlinkSync(lockPath);
      }
    } catch {
      // Lock was already cleaned up.
    }
  }
}

function appendAndVerifyRetroEvent(filePath: string, event: RetroRecord): RetroRecord | undefined {
  const payload = `${JSON.stringify(event)}\n`;
  if (Buffer.byteLength(payload, 'utf8') > MAX_RETRO_LEDGER_BYTES) return undefined;

  return withRetroLedgerLock(filePath, true, () => {
    if (!isSafeLedgerEntry(filePath)) return undefined;
    let descriptor: number | undefined;
    try {
      descriptor = openSync(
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
        return undefined;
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

function resolveCurrentVersion(
  projectDirectory: string,
  explicitVersion: string | undefined,
): string | undefined {
  return (
    explicitVersion ??
    runningPluginVersion() ??
    pinnedSafewordVersion(projectDirectory) ??
    packageSafewordVersion(projectDirectory)
  );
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
    if (entry.source === 'auto' && !readRetroConfig(projectDirectory).capture) return undefined;
    const component = normalizeField(entry.component || 'safeword', 80);
    const summary = normalizeField(entry.summary, 240);
    if (!summary) return undefined;
    const evidence = entry.evidence ? normalizeField(entry.evidence, 400) : undefined;
    const id = retroFingerprint(entry.type, component, summary);
    const now = new Date().toISOString();
    const agent = entry.agent ?? detectAgent();
    const version = resolveCurrentVersion(projectDirectory, entry.version);
    const event: RetroRecord = {
      id,
      firstSeen: now,
      lastSeen: now,
      occurrences: 1,
      source: entry.source,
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
    withRetroLedgerLock<ClearRetroOutcome>(filePath, false, () => {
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

export function clearRetroRecords(projectDirectory: string): boolean {
  return clearRetroLedger(projectDirectory) === 'cleared';
}

export function sanitizeInternalStack(stack: string | undefined): string | undefined {
  if (!stack) return undefined;
  const frames = stack
    .split('\n')
    .slice(1)
    .map(line => line.trim().replaceAll('\\', '/'))
    .filter(line =>
      /(?:\/\.safeword\/|\/templates\/hooks\/|\/packages\/cli\/|\/runtime\/)/u.test(line),
    )
    .slice(0, 3)
    .map(line =>
      redactSecrets(
        line.replace(/^.*?(?=(?:\.safeword|templates\/hooks|packages\/cli|runtime)\/)/u, ''),
      ),
    );
  return frames.length > 0 ? frames.join(' <- ') : undefined;
}

export function installCrashCapture(
  source: string,
  initialProjectDirectory?: string,
  runtime?: RetroAgentId,
): { setProject(directory: string): void } {
  let hasExplicitProject = initialProjectDirectory !== undefined;
  let projectDirectory = initialProjectDirectory ?? process.env.CLAUDE_PROJECT_DIR;
  const capture = (reason: unknown): void => {
    const target = projectDirectory ?? process.cwd();
    if (hasExplicitProject || existsSync(nodePath.join(target, '.safeword'))) {
      const thrown = reason instanceof Error ? reason : new Error(String(reason));
      recordRetroEntry(target, {
        source: 'auto',
        type: 'bug',
        component: source,
        summary: `Uncaught ${thrown.name || 'Error'} in ${source}`,
        evidence: sanitizeInternalStack(thrown.stack),
        ...(runtime && { agent: runtime }),
      });
    }
    process.exit(0);
  };
  process.on('uncaughtException', capture);
  process.on('unhandledRejection', capture);
  return {
    setProject(directory: string): void {
      hasExplicitProject = true;
      projectDirectory = directory;
    },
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

export function buildRetroFrictionNudge(projectDirectory: string): string | undefined {
  if (!readRetroConfig(projectDirectory).retro) return undefined;
  return 'Safeword retro (opt-in): after helping the user, if this turn exposed a Safeword bug, rough-edge, or gap, record it once via `safeword retro record --type <bug|rough-edge|gap> --component <name> --summary "<1 line>" --evidence "<quote or command>"`.';
}
