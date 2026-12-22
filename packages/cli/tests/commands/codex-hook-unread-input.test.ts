import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { runHookFile } from '../../src/commands/codex-hook.js';

// A hook may exit before reading its input. Input larger than the pipe buffer makes the
// parent's write fail with EPIPE every time, which reproduces the Node 24 CI race (#9943).
const UNREAD_INPUT = 'x'.repeat(8 * 1024 * 1024);

// The same test every caller applies to a hook run (see emitPackagedPreToolResult).
function failed(result: ReturnType<typeof runHookFile>): boolean {
  return result.error !== undefined || result.status !== 0;
}

describe('runHookFile with a hook that never reads its input', () => {
  const directories: string[] = [];

  afterEach(() => {
    for (const directory of directories.splice(0)) rmSync(directory, { recursive: true });
  });

  function hookThatSkipsInput(body: string): string {
    const directory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-unread-input-'));
    directories.push(directory);
    const hookPath = nodePath.join(directory, 'hook.ts');
    writeFileSync(hookPath, body);
    return hookPath;
  }

  it('reports a clean exit as success and keeps its output', () => {
    const hookPath = hookThatSkipsInput("process.stdout.write('allowed');\nprocess.exit(0);\n");

    const result = runHookFile(hookPath, UNREAD_INPUT, nodePath.dirname(hookPath));

    expect(result.error).toBeUndefined();
    expect(failed(result)).toBe(false);
    expect(result.stdout).toBe('allowed');
  });

  it('still reports a non-zero exit as a failure', () => {
    const hookPath = hookThatSkipsInput("process.stderr.write('denied');\nprocess.exit(3);\n");

    const result = runHookFile(hookPath, UNREAD_INPUT, nodePath.dirname(hookPath));

    expect(failed(result)).toBe(true);
    expect(result.status).toBe(3);
    expect(result.stderr).toBe('denied');
  });

  it('still reports a hook killed by a signal as a failure', () => {
    const hookPath = hookThatSkipsInput("process.kill(process.pid, 'SIGKILL');\n");

    const result = runHookFile(hookPath, UNREAD_INPUT, nodePath.dirname(hookPath));

    expect(failed(result)).toBe(true);
    expect(result.status).toBeUndefined();
  });
});
