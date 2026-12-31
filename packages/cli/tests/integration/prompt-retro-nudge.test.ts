import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { TIMEOUT_QUICK } from '../helpers.js';

const HOOK = nodePath.resolve(import.meta.dirname, '../../templates/hooks/prompt-retro-nudge.ts');

describe('prompt-retro-nudge (UserPromptSubmit opt-in friction hint)', () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(nodePath.join(tmpdir(), 'sw-prompt-nudge-'));
    mkdirSync(nodePath.join(directory, '.safeword'), { recursive: true });
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  function runHook(prompt: string) {
    return spawnSync('bun', [HOOK], {
      cwd: directory,
      env: { ...process.env, CLAUDE_PROJECT_DIR: directory },
      input: JSON.stringify({ prompt }),
      encoding: 'utf8',
      timeout: TIMEOUT_QUICK,
    });
  }

  it('stays completely silent by default when retro is not opted in', () => {
    const result = runHook('Why did safeword block me with so much ceremony?');
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('');
  });

  it('stays silent on smooth prompts even when retro: true is enabled', () => {
    writeFileSync(
      nodePath.join(directory, '.safeword', 'config.json'),
      JSON.stringify({ retro: true }),
    );
    const result = runHook('Add dark mode toggle to the header component');
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('');
  });

  it('emits one local retro record hint when retro: true and user pushes back on Safeword', () => {
    writeFileSync(
      nodePath.join(directory, '.safeword', 'config.json'),
      JSON.stringify({ retro: true }),
    );
    const result = runHook('Stop asking me for ceremony — why did safeword block a typo fix?');
    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout);
    expect(parsed.hookSpecificOutput.hookEventName).toBe('UserPromptSubmit');
    expect(parsed.hookSpecificOutput.additionalContext).toContain('safeword retro record');
  });
});
