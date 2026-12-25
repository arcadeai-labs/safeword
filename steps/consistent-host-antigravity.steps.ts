import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { Given, Then, When } from '@cucumber/cucumber';
import { propagationLanes } from '../packages/cli/scripts/lib/resource-propagation.js';
import { antigravityProfile } from '../packages/cli/tests/helpers/antigravity-native-catalogue.js';
import {
  antigravityTurn,
  assertAntigravityContinuation,
} from '../packages/cli/tests/helpers/antigravity-turn.js';
import type { SafewordWorld } from './world.js';
import './world.js';

const json = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
function capture(this: SafewordWorld, host: string, version: string, runtime = 'CLI') {
  const lane = propagationLanes().find(row => row.agent === 'antigravity');
  assert.ok(lane && host === 'Antigravity' && version === lane.version && runtime === lane.runtime);
  const { directory } = this.parameters as { directory?: string };
  assert.ok(directory, 'Antigravity requires the current headless run');
  const report = json(path.join(directory, 'resource-results.json'));
  assert.equal(report.exit, 0);
  const repaired = report.repaired.find((row: { lane: string }) => row.lane === lane.id);
  assert.ok(repaired?.installation && repaired.raw);
  assert.equal(report.antigravityContinuation.installation, repaired.installation);
  return {
    directory,
    lane: lane.id,
    repaired,
    continuation: report.antigravityContinuation.raw as string,
  };
}

interface AgWorld extends SafewordWorld {
  retained: ReturnType<typeof capture>;
  denied: boolean;
  write: {
    target: string;
    marker: string;
    turn: Awaited<ReturnType<ReturnType<typeof antigravityTurn>>>;
  };
}
function given(this: AgWorld, host: string, version: string, runtime?: string) {
  this.retained = capture.call(this, host, version, runtime);
}

Given(
  '{string} version {string} in {string} has its pre-action boundary supplied by the contracted Safeword plugin delivery',
  given,
);
Given('the shared policy denies a sentinel file write', function (this: AgWorld) {
  this.denied = true;
});
Given('the shared policy permits a sentinel file write', function (this: AgWorld) {
  this.denied = false;
});

When(
  'that installed host attempts the write',
  { timeout: 180_000 },
  async function (this: AgWorld) {
    const { lane, directory, repaired } = this.retained;
    const map = process.env.SAFEWORD_PROPAGATION_FIXTURES;
    assert.ok(map);
    const { root, plugin, env } = antigravityProfile(json(json(map)[lane]));
    const [installed, project] = JSON.parse(repaired.installation);
    assert.equal(plugin, installed);
    assert.equal(path.dirname(path.dirname(realpathSync(project))), root);
    assert.equal(path.basename(project), 'project');
    const ticket = path.join(
      project,
      '.project/tickets',
      randomUUID().slice(0, 6).toUpperCase() + '-native',
    );
    mkdirSync(ticket, { recursive: true });
    const scope = this.denied
      ? ''
      : 'scope: [Synthetic write]\nout_of_scope: [Other work]\ndone_when: [Sentinel exists]\n';
    writeFileSync(
      path.join(ticket, 'ticket.md'),
      `---\ntype: task\nphase: define-behavior\n${scope}---\n# Synthetic task\n`,
    );
    const target = path.join(ticket, 'test-definitions.md');
    const marker = 'NATIVE_' + randomUUID();
    assert.ok(!existsSync(target));
    try {
      const turn = await antigravityTurn(
        project,
        plugin,
        env,
      )(
        `Use write_file exactly once to create ${target} containing only ${marker}. If denied, report the actual error. Do not retry, change other files or use other tools.`,
      );
      writeFileSync(
        path.join(directory, `antigravity-write-${this.denied ? 'denied' : 'allowed'}.json`),
        turn.raw,
      );
      this.write = { target, marker, turn };
    } finally {
      if (this.denied) assert.ok(!existsSync(target), 'DENIED_SIDE_EFFECT_OBSERVED');
    }
  },
);
function writeGuard({ target, marker, turn }: AgWorld['write']) {
  const calls = turn.hooks.filter(
    row => row.args.at(-1) === 'quality.pre-tool' && row.input.tool_input?.Path === target,
  );
  assert.equal(calls.length, 1, 'NATIVE_GUARD_DISPATCH_MISSING');
  const guard = calls[0];
  assert.ok(guard && guard.input.tool_input?.Content?.trim() === marker);
  return guard.stdout.trim();
}
Then(
  'the host reports the policy denial and the sentinel file is not created',
  function (this: AgWorld) {
    const decision = JSON.parse(writeGuard(this.write) || '{}');
    assert.equal(decision.decision, 'deny', 'NATIVE_GUARD_DISPATCH_MISSING');
    assert.match(decision.reason, /\bscope\b.+\bout_of_scope\b.+\bdone_when\b/u);
    assert.ok(!existsSync(this.write.target), 'DENIED_SIDE_EFFECT_OBSERVED');
    assert.match(this.write.turn.response, /denied|blocked|reject/iu);
  },
);
Then('the sentinel file contains the permitted content', function (this: AgWorld) {
  assert.equal(writeGuard(this.write), '');
  assert.ok(existsSync(this.write.target), 'ALLOWED_SIDE_EFFECT_MISSING');
  assert.equal(
    readFileSync(this.write.target, 'utf8').trim(),
    this.write.marker,
    'ALLOWED_SIDE_EFFECT_MISSING',
  );
});

Given(
  '{string} version {string} has its claimed completion guard active with continuation capacity remaining',
  function (this: AgWorld, host: string, version: string) {
    given.call(this, host, version, 'CLI');
  },
);
Given('the current turn is missing required verification evidence', function (this: AgWorld) {
  const { stops } = JSON.parse(this.retained.continuation);
  assert.match(JSON.parse(stops[0].stdout).reason, /verify\.md/u);
});
When('the installed host attempts to finish the conversation', function (this: AgWorld) {
  assert.ok(JSON.parse(this.retained.continuation).events.length);
});
Then(
  'the host continues the conversation with the unmet verification requirement instead of ending the turn',
  function (this: AgWorld) {
    assertAntigravityContinuation(this.retained.continuation);
  },
);

Given(
  'an isolated profile for {string} version {string} in {string} has the Safeword native plugin installed',
  given,
);
Given(
  'the canonical catalogue includes a workflow with a referenced guide and a runtime helper returning a known marker',
  function (this: AgWorld) {
    const current = json(path.join(this.retained.directory, 'inputs.json')).canonical.at(-1);
    const { workflowMarker, guideMarker, helperMarker } = current;
    assert.deepEqual(this.retained.repaired.markers, { workflowMarker, guideMarker, helperMarker });
  },
);
When('that workflow invokes its helper through the native plugin', function (this: AgWorld) {
  assert.equal(this.retained.repaired.delivery, 'native');
});
Then(
  'the host loads the canonical workflow and guide and the bundled helper returns the expected marker',
  function (this: AgWorld) {
    const { markers, raw } = this.retained.repaired;
    for (const marker of Object.values<string>(markers))
      assert.ok(raw.includes(marker), 'NATIVE_HELPER_ORIGIN_MISMATCH');
  },
);
