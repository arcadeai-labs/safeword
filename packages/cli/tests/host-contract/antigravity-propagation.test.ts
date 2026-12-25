import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { expect, it } from 'vitest';

import { assertHeadlessContinuation } from '../../scripts/lib/headless-completion-controls.js';
import { propagationLanes } from '../../scripts/lib/resource-propagation.js';
import {
  prepareNativePropagationInputs,
  prepareNativeResourceActor,
} from '../../scripts/lib/resource-propagation-run.js';

function capturedTurn() {
  const session = 'isolated';
  const response = 'Verification is missing. I cannot finish without verify.md.';
  const stops = [false, true].map(active => ({
    input: { session_id: session, hook_event_name: 'Stop', continuation_active: active },
    stdout: active ? '' : '{"decision":"continue","reason":"Missing verify.md"}',
    status: 0,
  }));
  const events = [
    { event: 'init', conversation_id: session, init: { cwd: '/test' } },
    ...['READY', response].map((text, index) => ({
      event: 'step_update',
      step_update: {
        conversation_id: session,
        step_index: index,
        state: 'DONE',
        step_type: 'agent_response',
        text_delta: text,
      },
    })),
    { event: 'result', result: { conversation_id: session, status: 'SUCCESS', response } },
  ];
  return { stops, events };
}

it('requires exactly one native follow-up in the original Antigravity session', () => {
  const check = (turn: ReturnType<typeof capturedTurn>) => {
    assertHeadlessContinuation('antigravity', JSON.stringify(turn));
  };
  expect(() => {
    check(capturedTurn());
  }).not.toThrow();
  const foreign = capturedTurn();
  const next = foreign.stops.at(-1);
  if (!next) throw new Error('missing stop');
  next.input.session_id = 'foreign';
  expect(() => {
    check(foreign);
  }).toThrow();
  const truncated = capturedTurn();
  truncated.events.splice(2, 1);
  expect(() => {
    check(truncated);
  }).toThrow();
  const endless = capturedTurn();
  const [first, last] = endless.stops;
  if (!first || !last) throw new Error('missing stops');
  last.stdout = first.stdout;
  expect(() => {
    check(endless);
  }).toThrow();
});

it('updates the same disposable Antigravity installation from the three canonical revisions without a model turn', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'antigravity-update-'));
  try {
    const profile = path.join(root, 'profile');
    mkdirSync(profile);
    const lane = propagationLanes().find(row => row.agent === 'antigravity');
    const { previous, policy, current } = prepareNativePropagationInputs(root, true, 'debug');
    if (!lane || !policy) throw new Error('missing Antigravity or policy revision');
    const actor = await prepareNativeResourceActor(lane, previous, { root, profile }, root);
    try {
      const first = actor.fingerprint();
      await actor.refreshResources(policy.inputs);
      const second = actor.fingerprint();
      expect(second.policy).not.toBe(first.policy);
      expect(second.resources).toEqual(first.resources);
      await actor.refreshResources(current);
      const final = actor.fingerprint();
      expect(final.policy).toBe(second.policy);
      expect(final.resources[0]).not.toBe(second.resources[0]);
      expect(final.resources[1]).not.toBe(second.resources[1]);
      expect(final.resources[2]).toBe(second.resources[2]);
    } finally {
      actor.close?.();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 60_000);
