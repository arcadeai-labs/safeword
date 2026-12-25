import { strict as assert } from 'node:assert';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { After, Given, Then, When } from '@cucumber/cucumber';

import type { SafewordWorld } from './world.js';

const REPO_ROOT = nodePath.resolve(import.meta.dirname, '..');
const STOP_QUALITY = nodePath.join(REPO_ROOT, '.safeword/hooks/stop-quality.ts');

export interface ReplyFormatState {
  projectDirectory: string;
  reply: string;
  stopHookActive: boolean;
}

const states = new WeakMap<SafewordWorld, ReplyFormatState>();

export function setReplyFormatState(world: SafewordWorld, state: ReplyFormatState): void {
  states.set(world, state);
}

export function getReplyFormatState(world: SafewordWorld): ReplyFormatState {
  const state = states.get(world);
  assert.ok(state, 'reply-format fixture was not created');
  return state;
}

export function ensureReplyFormatState(world: SafewordWorld): ReplyFormatState {
  const existing = states.get(world);
  if (existing) return existing;
  const state = {
    projectDirectory: buildReplyFormatProject(),
    reply: '',
    stopHookActive: false,
  };
  states.set(world, state);
  return state;
}

export function buildReplyFormatProject(): string {
  const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-reply-format-'));
  mkdirSync(nodePath.join(projectDirectory, '.safeword'), { recursive: true });
  writeFileSync(
    nodePath.join(projectDirectory, '.safeword', 'config.json'),
    `${JSON.stringify({ stopQualityReview: false }, undefined, 2)}\n`,
  );
  mkdirSync(nodePath.join(projectDirectory, '.project/tickets/099-reply-format'), {
    recursive: true,
  });
  writeFileSync(nodePath.join(projectDirectory, '.safeword/.gitkeep'), '');
  writeFileSync(
    nodePath.join(projectDirectory, '.project/tickets/099-reply-format/ticket.md'),
    ['---', 'id: 099', 'status: in_progress', 'type: task', 'phase: define-behavior', '---'].join(
      '\n',
    ),
  );
  writeFileSync(
    nodePath.join(projectDirectory, '.project/quality-state-reply-format.json'),
    JSON.stringify({ activeTicket: '099', recentFailures: [], incrementedPatterns: [] }),
  );
  writeFileSync(
    nodePath.join(projectDirectory, 'transcript.jsonl'),
    JSON.stringify({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', name: 'Edit', id: 'toolu_reply_format' }] },
    }),
  );
  execFileSync('git', ['init', '-q'], { cwd: projectDirectory });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: projectDirectory });
  execFileSync('git', ['config', 'user.name', 'Safeword Test'], { cwd: projectDirectory });
  execFileSync('git', ['add', '.'], { cwd: projectDirectory });
  execFileSync('git', ['commit', '-qm', 'fixture'], { cwd: projectDirectory });
  return projectDirectory;
}

function runReplyFormatStop(world: SafewordWorld): void {
  const state = states.get(world);
  assert.ok(state, 'reply-format fixture was not created');
  const result = spawnSync('bun', [STOP_QUALITY], {
    cwd: state.projectDirectory,
    env: {
      ...process.env,
      CLAUDE_PROJECT_DIR: state.projectDirectory,
      SAFEWORD_CLI: nodePath.join(REPO_ROOT, 'packages/cli/src/cli.ts'),
    },
    input: JSON.stringify({
      session_id: 'reply-format',
      transcript_path: nodePath.join(state.projectDirectory, 'transcript.jsonl'),
      last_assistant_message: state.reply,
      stop_hook_active: state.stopHookActive,
    }),
    encoding: 'utf8',
    timeout: 60_000,
  });
  world.result = {
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    exitCode: result.status ?? 1,
  };
}

function assertNoCorrection(world: SafewordWorld): void {
  assert.equal(world.result.exitCode, 0, world.result.stderr);
  assert.equal(world.result.stdout.trim(), '');
}

After(function (this: SafewordWorld) {
  const state = states.get(this);
  if (state) rmSync(state.projectDirectory, { recursive: true, force: true });
  states.delete(this);
});

Given('no Stop correction is active', function (this: SafewordWorld) {
  const state = states.get(this);
  assert.ok(state, 'reply-format fixture was not created');
  state.stopHookActive = false;
});

Given('a Stop correction is already active', function (this: SafewordWorld) {
  const state = states.get(this);
  assert.ok(state, 'reply-format fixture was not created');
  state.stopHookActive = true;
});

When('the reply reaches the Stop hook', function (this: SafewordWorld) {
  runReplyFormatStop(this);
});

When('the correction reply reaches the Stop hook', function (this: SafewordWorld) {
  runReplyFormatStop(this);
});

Then('no format-correction continuation is emitted', function (this: SafewordWorld) {
  assertNoCorrection(this);
});
