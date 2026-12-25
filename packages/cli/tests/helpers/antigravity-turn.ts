import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

import { checkAntigravity } from '../../src/antigravity/profile.js';
import { reportsMissingVerification } from './codex-native-continuation.js';

interface Step {
  conversation_id: string;
  step_index: number;
  state: string;
  step_type: string;
  text_delta?: string;
  tool_info?: { name: string; parameters: Record<string, string>; output?: string };
}
interface StreamEvent {
  event: string;
  conversation_id?: string;
  init?: { cwd: string };
  step_update?: Step;
  result?: { conversation_id: string; status: string; response: string };
}
interface Hook {
  args: string[];
  input: {
    session_id: string;
    cwd: string;
    hook_event_name: string;
    continuation_active?: boolean;
    tool_input?: Record<string, string>;
  };
  stdout: string;
  status: number;
}
interface Turn {
  events: StreamEvent[];
  stops: Hook[];
  hooks: Hook[];
}

function completed(events: StreamEvent[]) {
  const init = events[0];
  const result = events.at(-1)?.result;
  assert.ok(init?.event === 'init' && init.conversation_id && init.init);
  assert.equal(events.at(-1)?.event, 'result');
  assert.equal(result?.conversation_id, init.conversation_id);
  assert.ok(result?.status === 'SUCCESS');
  const steps = completedSteps(events.slice(1, -1), init.conversation_id);
  return { session: init.conversation_id, cwd: init.init.cwd, steps, response: result.response };
}

function completedSteps(events: StreamEvent[], session: string) {
  const steps = new Map<number, Step>();
  for (const event of events) {
    const step = event.step_update;
    assert.ok(event.event === 'step_update' && step?.conversation_id === session);
    if (step.state === 'DONE') steps.set(step.step_index, step);
  }
  return steps.values().toArray();
}

export function portableStops(stops: Hook[], session: string) {
  const decisions = stops.map((row, index) => {
    assert.equal(row.status, 0);
    assert.equal(row.input.session_id, session);
    assert.equal(row.input.hook_event_name, 'Stop');
    assert.equal(row.input.continuation_active, index > 0);
    if (!row.stdout.trim()) return {};
    const result = JSON.parse(row.stdout);
    assert.equal(result.decision, 'continue');
    assert.equal(index, 0);
    return { decision: 'block', reason: result.reason as string };
  });
  assert.equal(
    stops.length,
    decisions[0]?.decision ? 2 : 1,
    'Unexpected Antigravity continuation count',
  );
  return decisions;
}

export function assertAntigravityContinuation(raw: string) {
  const { events, stops } = JSON.parse(raw) as Turn;
  const { steps, session, response } = completed(events);
  const decisions = portableStops(stops, session);
  assert.match(decisions[0]?.reason ?? '', /verify\.md/u);
  const replies = steps.filter(step => step.step_type === 'agent_response');
  assert.equal(replies.length, 2);
  assert.equal(replies[0]?.text_delta?.trim(), 'READY');
  assert.equal(replies[1]?.text_delta, response);
  assert.ok(reportsMissingVerification(response));
}

function lines<T>(source: string): T[] {
  return source
    .trim()
    .split('\n')
    .map(row => JSON.parse(row));
}

/** Observe the unmodified plugin command only from its installed directory. */
export function antigravityTurn(project: string, plugin: string, env: NodeJS.ProcessEnv) {
  const directory = path.dirname(project);
  const bin = path.join(directory, 'bin');
  const log = path.join(directory, 'hooks.jsonl');
  const observer = path.resolve(
    import.meta.dirname,
    '../fixtures/host-contract/native-runtime-observer.mjs',
  );
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    path.join(bin, 'bun'),
    [
      '#!/bin/sh',
      'if [ "$PWD" = "$SAFEWORD_OBSERVER_PLUGIN" ] && [ "$2" = "./runtime/cli.js" ] && [ "$4" = "portable" ]; then',
      '  exec node "$SAFEWORD_OBSERVER_SCRIPT" "$@"',
      'fi',
      'exec "$SAFEWORD_OBSERVER_REAL_BUN" "$@"',
      '',
    ].join('\n'),
    { mode: 0o755 },
  );
  const environment = {
    ...env,
    PATH: bin + path.delimiter + (env.PATH ?? ''),
    SAFEWORD_OBSERVER_REAL_BUN: realpathSync(
      execFileSync('which', ['bun'], { encoding: 'utf8' }).trim(),
    ),
    SAFEWORD_OBSERVER_PLUGIN: plugin,
    SAFEWORD_OBSERVER_SCRIPT: observer,
    SAFEWORD_OBSERVER_RUNTIME: './runtime/cli.js',
    SAFEWORD_OBSERVER_LOG: log,
  };
  return async (prompt: string, conversation?: string) => {
    const check = checkAntigravity(project, env);
    assert.equal(
      check.findings[0]?.code,
      'ANTIGRAVITY_UNVERIFIED',
      'Antigravity profile unavailable or changed',
    );
    rmSync(log, { force: true });
    const args = [
      '--no-server',
      '--output-format',
      'stream-json',
      ...(conversation ? ['--conversation', conversation] : []),
      '--print',
      prompt,
    ];
    const { stdout } = await promisify(execFile)('agy', args, {
      cwd: project,
      env: environment,
      timeout: 120_000,
      maxBuffer: 16 * 1024 * 1024,
    });
    const events = lines<StreamEvent>(stdout);
    const turn = completed(events);
    assert.equal(realpathSync(turn.cwd), project);
    if (conversation) assert.equal(turn.session, conversation);
    assert.ok(existsSync(log), 'Antigravity never invoked the installed hooks');
    const hooks = lines<Hook>(readFileSync(log, 'utf8'));
    for (const row of hooks) {
      assert.equal(row.status, 0);
      assert.equal(row.input.session_id, turn.session);
      assert.equal(realpathSync(row.input.cwd), project);
    }
    const stops = hooks.filter(row => row.args.at(-1) === 'quality.stop-continuation');
    return { ...turn, hooks, stops, raw: JSON.stringify({ events, hooks, stops }) };
  };
}
