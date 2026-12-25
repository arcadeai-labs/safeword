import { expect, it } from 'vitest';

import * as settings from '../../scripts/lib/propagation-settings.js';
import {
  type PropagationLane,
  propagationLanes,
  type RetainedPolicyActor,
} from '../../scripts/lib/resource-propagation.js';
import { architecture, design, type Options } from './propagation-retained-fixture.js';

it.each([
  'none',
  'missing',
  'case',
  'actor',
  'foreign',
  'missing-identity',
  'arch-foreign',
  'arch-protocol',
  'protocol',
  'outcome',
] as const)('binds every applicable retained lane and refuses %s observations', async fault => {
  const lanes = propagationLanes();
  const actors = new Map<string, RetainedPolicyActor>();
  const identities = new Map<string, string>();
  const calls = { architecture: [] as string[], design: [] as string[] };
  for (const lane of lanes) {
    identities.set(lane.id, lane.id);
    actors.set(lane.id, makeActor(lane, fault, calls));
  }
  if (fault === 'actor') actors.delete(lanes[0]?.id ?? '');
  await verifySupport(lanes);
  const run = Reflect.get(settings, 'runRetainedSettings');
  expect(run, 'PROPAGATION_SETTINGS_HELPER_MISSING').toBeTypeOf('function');
  const result: Promise<ResultRow[]> = Reflect.apply(run, undefined, [
    lanes,
    actors,
    identities,
    'evidence',
  ]);
  if (fault !== 'none') {
    const reason = {
      missing: 'UNOBSERVED',
      case: 'case observation missing',
      actor: 'settings actor',
      foreign: 'INSTALLATION_REPLACED',
      'missing-identity': 'IDENTITY_UNOBSERVED',
      'arch-foreign': 'INSTALLATION_REPLACED',
      'arch-protocol': 'SETTINGS_PROTOCOL',
      protocol: 'SETTINGS_PROTOCOL',
      outcome: 'MISMATCH',
    }[fault];
    await expect(result).rejects.toThrow(reason);
    const faulted = fault === 'actor' ? lanes[0] : lanes.find(lane => lane.agent === 'claude');
    expect(faulted).toBeDefined();
    await expect(result).rejects.toThrow(faulted?.id);
    return;
  }
  const rows = await result;
  const stopLanes = lanes
    .filter(
      lane => lane.agent !== 'opencode' && (lane.agent !== 'cursor' || lane.runtime === 'IDE'),
    )
    .map(lane => lane.id);
  expect([...new Set(calls.architecture)]).toEqual(stopLanes);
  expect([...new Set(calls.design)]).toEqual(lanes.map(lane => lane.id));
  assertRows(rows, lanes, stopLanes);
});

type ResultRow = {
  lane: string;
  installation: string;
  architecture?: Awaited<ReturnType<typeof settings.runArchitectureSettings>>;
  design: Awaited<ReturnType<typeof settings.runDesignApprovalSettings>>;
};

async function verifySupport(lanes: PropagationLane[]) {
  const lane = lanes.find(row => row.agent === 'claude');
  if (!lane) throw new Error('Claude lane fixture missing');
  const actor = makeActor(lane, 'none', { architecture: [], design: [] });
  const grades = [
    await settings.runArchitectureSettings(actor, 'evidence'),
    await settings.runDesignApprovalSettings(actor),
  ];
  expect(grades.map(grade => grade.exit)).toEqual([0, 0]);
}

function assertRows(rows: ResultRow[], lanes: PropagationLane[], stopLanes: string[]) {
  expect(rows.map(row => row.lane)).toEqual(lanes.map(lane => lane.id));
  const designProtocols: Record<string, string> = {
    antigravity: 'agent-plugins',
    claude: 'pre-tool-json',
    codex: 'codex-pre-tool-json',
    cursor: 'permission-json',
    opencode: 'exit-status',
  };
  for (const row of rows) {
    const lane = lanes.find(candidate => candidate.id === row.lane);
    if (!lane) throw new Error('lane missing');
    expect(row.installation).toBe(row.lane);
    expect(Boolean(row.architecture)).toBe(stopLanes.includes(row.lane));
    expect(row.design.observations[0]?.observation.raw).toBe('synthetic design observation');
    const expected = (count: number, item: object) => Array.from({ length: count }, () => item);
    expect(row.design.observations).toMatchObject(
      expected(6, {
        protocol: designProtocols[lane.agent],
        observation: { installation: row.lane },
      }),
    );
    if (row.architecture)
      expect(row.architecture.observations).toMatchObject(
        expected(6, {
          protocol: lane.agent === 'cursor' ? 'cursor-stop' : 'stop-json',
          observation: { installation: row.lane },
        }),
      );
  }
}

function makeActor(
  lane: PropagationLane,
  fault: string,
  calls: { architecture: string[]; design: string[] },
): RetainedPolicyActor {
  let designTurn = 0;
  const actor: RetainedPolicyActor = {
    fingerprint: () => ({ resources: ['a', 'b', 'c'], policy: 'p' }),
    refreshResources: () => Promise.resolve(),
    observe: () =>
      Promise.resolve({
        installation: lane.id,
        delivery: lane.delivery,
        raw: 'source',
        markers: { workflowMarker: 'a', guideMarker: 'b', helperMarker: 'c' },
      }),
    observeVerification: (_evidence, _setup, setting) => {
      if (!setting) throw new Error('missing setting');
      calls.architecture.push(lane.id);
      const actual = architecture(lane, setting.options);
      if (fault === 'arch-foreign' && lane.agent === 'claude')
        actual.observation.installation = 'foreign';
      if (fault === 'arch-protocol' && lane.agent === 'claude')
        return Promise.resolve(architecture({ ...lane, agent: 'cursor' }, setting.options));
      return Promise.resolve(actual);
    },
    observeDesignApproval: options => {
      calls.design.push(lane.id);
      if (fault === 'case' && lane.agent === 'claude' && ++designTurn === 6)
        throw new Error(`HOST_CONTRACT_PROOF_UNAVAILABLE: case observation missing ${lane.id}`);
      return Promise.resolve(faultDesign(lane, options, fault));
    },
  };
  return actor;
}

function faultDesign(lane: PropagationLane, options: Options, fault: string) {
  const actual = design(lane, options);
  if (lane.agent !== 'claude') return actual;
  switch (fault) {
    case 'missing': {
      actual.observation.raw = '';
      break;
    }
    case 'missing-identity': {
      actual.observation.installation = '';
      break;
    }
    case 'foreign': {
      actual.observation.installation = 'foreign';
      break;
    }
    case 'outcome': {
      actual.observation.effect = 'wrong';
      break;
    }
    case 'protocol': {
      return design({ ...lane, agent: 'cursor' }, options);
    }
    // No default
  }
  return actual;
}
