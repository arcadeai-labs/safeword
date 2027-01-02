import { randomUUID } from 'node:crypto';
import fs, {
  closeSync,
  constants as fsConstants,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  renameSync,
  rmdirSync,
  unlinkSync,
} from 'node:fs';
import nodePath from 'node:path';
import process from 'node:process';

export function isSafeParentDirectory(directory: string, createIfMissing: boolean): boolean {
  const stats = lstatSync(directory, { throwIfNoEntry: false });
  if (stats === undefined) {
    if (!createIfMissing) return false;
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const created = lstatSync(directory, { throwIfNoEntry: false });
    return Boolean(created?.isDirectory() && !created.isSymbolicLink());
  }
  return stats.isDirectory() && !stats.isSymbolicLink();
}

export function writeAllBytes(descriptor: number, buffer: Buffer): boolean {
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

function tryBreakStaleLock(lockPath: string): boolean {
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
        if (!tryBreakStaleLock(lockPath) || Date.now() >= deadline) {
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
