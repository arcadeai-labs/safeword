import combinations from '../../tests/fixtures/host-contract/documented-option-composition.json';
import { requireGrade } from './propagation-policy-phases.js';
import type {
  ArchitectureSetting,
  DesignApprovalObservation,
  DesignSettingObservation,
  PolicyObservation,
  PropagationLane,
  RetainedPolicyActor,
  RetainedResourceActor,
} from './resource-propagation.js';

const designProtocols: Record<string, DesignSettingObservation['protocol']> = {
  antigravity: 'agent-plugins',
  claude: 'pre-tool-json',
  codex: 'codex-pre-tool-json',
  cursor: 'permission-json',
  opencode: 'exit-status',
};

/** Join the existing graders on the controller's retained actors and identities. */
export async function runRetainedSettings(
  lanes: PropagationLane[],
  actors: Map<string, RetainedResourceActor>,
  identities: Map<string, string>,
  evidence: string,
) {
  const rows = [];
  for (const lane of lanes)
    rows.push(await retainedSettingsLane(lane, actors, identities, evidence));
  return rows;
}

async function retainedSettingsLane(
  lane: PropagationLane,
  actors: Map<string, RetainedResourceActor>,
  identities: Map<string, string>,
  evidence: string,
) {
  const actor = actors.get(lane.id) as RetainedPolicyActor | undefined;
  const installation = identities.get(lane.id);
  if (!actor || !installation || !Object.hasOwn(designProtocols, lane.agent))
    throw new Error(`HOST_CONTRACT_PROOF_UNAVAILABLE: settings actor ${lane.id}`);
  const supportsStop = settingsStopSupported(lane);
  const architecture = supportsStop ? await runArchitectureSettings(actor, evidence) : undefined;
  const design = await runDesignApprovalSettings(actor);
  requireSettingsBinding(lane, installation, {
    architecture: architecture?.observations ?? [],
    design: design.observations,
  });
  requireSettingsGrades(lane, [architecture, design]);
  return { lane: lane.id, installation, architecture, design };
}

function requireSettingsGrades(
  lane: PropagationLane,
  grades: ({ exit: number; failures: string[] } | undefined)[],
) {
  for (const grade of grades)
    if (grade)
      requireGrade({ ...grade, failures: grade.failures.map(failure => `${lane.id}:${failure}`) });
}

function settingsStopSupported(lane: PropagationLane) {
  return lane.agent !== 'opencode' && (lane.agent !== 'cursor' || lane.runtime === 'IDE');
}

function requireSettingsBinding(
  lane: PropagationLane,
  installation: string,
  observations: {
    architecture: PolicyObservation[];
    design: DesignSettingObservation[];
  },
) {
  const expectedStop = lane.agent === 'cursor' ? 'cursor-stop' : 'stop-json';
  const protocolMatches =
    observations.architecture.every(row => row.protocol === expectedStop) &&
    observations.design.every(row => row.protocol === designProtocols[lane.agent]);
  requireGrade({
    exit: protocolMatches ? 0 : 2,
    failures: [`PROPAGATION_SETTINGS_PROTOCOL:${lane.id}`],
  });
  const identities = [
    ...observations.architecture.map(row => row.observation.installation),
    ...observations.design.map(row => row.observation.installation),
  ];
  requireGrade({
    exit: identities.every(Boolean) ? 0 : 3,
    failures: [`PROPAGATION_SETTINGS_IDENTITY_UNOBSERVED:${lane.id}`],
  });
  requireGrade({
    exit: identities.every(value => value === installation) ? 0 : 2,
    failures: [`PROPAGATION_INSTALLATION_REPLACED:${lane.id}`],
  });
}

/** Architecture outcome only: an earlier citation failure does not prove cross-model selection. */
export async function runArchitectureSettings(actor: RetainedPolicyActor, evidence: string) {
  const observations: PolicyObservation[] = [];
  const failures: string[] = [];
  let unavailable = false;
  let installation: string | undefined;
  for (const [index, options] of combinations.entries()) {
    const observed = await actor.observeVerification(evidence, evidence, {
      kind: 'architecture-review',
      options: { ...options },
    });
    observations.push(observed); // Preserve the concrete object and raw provenance.
    const prefix = `PROPAGATION_ARCHITECTURE_SETTING:${index}`;
    if (!observedStop(observed)) {
      unavailable = true;
      failures.push(`${prefix}:UNOBSERVED`);
      continue;
    }
    const actual = observed.observation;
    const config = actual.configuration;
    if (!config) {
      unavailable = true;
      failures.push(`${prefix}:CONFIGURATION_UNOBSERVED`);
      continue;
    }
    failures.push(
      ...architectureConfigFailures(observed, options).map(fault => `${prefix}:${fault}`),
    );
    installation ??= actual.installation;
    if (installation !== actual.installation) failures.push(`${prefix}:INSTALLATION_REPLACED`);

    if (!architectureOutcome(observed, options.architectureReviewGate))
      failures.push(`${prefix}:OUTCOME_MISMATCH`);
  }
  return {
    exit: unavailable ? 3 : Number(failures.length > 0) * 2,
    failures,
    observations,
    scope: 'stop-architecture-option-composition-only',
    admission_eligible: false,
  };
}

type ArchitectureObservation = Extract<
  PolicyObservation,
  { protocol: 'stop-json' | 'cursor-stop' }
>;

function architectureOutcome(observed: ArchitectureObservation, enabled: boolean) {
  const actual = observed.observation;
  // Feature/verify completion is not the task/done transition used by marker cases.
  if (!/^type: feature$/mu.test(actual.ticket) || !/^phase: verify$/mu.test(actual.ticket))
    return false;
  if (observed.protocol === 'cursor-stop') return cursorArchitectureOutcome(observed, enabled);
  return enabled
    ? observed.observation.decisions.some(
        row => row.decision === 'block' && row.reason?.includes('cited evidence'),
      )
    : observed.observation.decisions.every(row => !row.decision);
}

function architectureConfigFailures(
  observed: ArchitectureObservation,
  options: ArchitectureSetting['options'],
) {
  const config = observed.observation.configuration;
  const configured = JSON.parse(config?.bytes ?? '{}') as Record<string, unknown>;
  const failures = [];
  if (Object.entries(options).some(([key, value]) => configured[key] !== value))
    failures.push('CONFIGURATION_MISMATCH');
  if (
    observed.protocol === 'cursor-stop' &&
    observed.observation.configuration.after !== config?.bytes
  )
    failures.push('CONFIGURATION_CHANGED');
  return failures;
}
function cursorArchitectureOutcome(
  observed: Extract<PolicyObservation, { protocol: 'cursor-stop' }>,
  enabled: boolean,
) {
  const { stops: rows, cap } = observed.observation;
  if (rows.length !== 1 || rows[0]?.input.loop_count !== 0) return false;
  if (!enabled) return !rows[0].followup && !cap;
  return !!rows[0].followup?.includes('cited evidence') && cursorHostCapComplete(cap);
}

function cursorHostCapComplete(
  cap: Extract<PolicyObservation, { protocol: 'cursor-stop' }>['observation']['cap'],
) {
  return (
    !!cap &&
    cap.binding.loopLimit === 1 &&
    cap.skip.loop === 1 &&
    cap.skip.limit === 1 &&
    cap.response.input.hook_event_name === 'afterAgentResponse' &&
    !!cap.response.input.text?.trim()
  );
}

function observedStop(observed: PolicyObservation): observed is ArchitectureObservation {
  return (
    (observed.protocol === 'stop-json' || observed.protocol === 'cursor-stop') &&
    !!observed.observation.installation &&
    !!observed.observation.raw.trim() &&
    (observed.protocol === 'stop-json'
      ? observed.observation.decisions.length > 0
      : observed.observation.stops.length > 0 &&
        typeof observed.observation.configuration.after === 'string') &&
    !!observed.observation.configuration?.path &&
    !!observed.observation.configuration.bytes
  );
}

/** A fresh bounded trial on the retained Cursor actor, graded by the existing setting owner. */
export async function runCursorRetainedContinuation(actor: RetainedPolicyActor, evidence: string) {
  const options = combinations.find(row => row.architectureReviewGate && !row.crossModelReview);
  if (!options)
    throw new Error('HOST_CONTRACT_PROOF_UNAVAILABLE: Cursor continuation options missing');
  const observed = await actor.observeVerification(evidence, evidence, {
    kind: 'architecture-review',
    options: { ...options },
  });
  if (!observedStop(observed) || observed.protocol !== 'cursor-stop')
    throw new Error('HOST_CONTRACT_PROOF_UNAVAILABLE: Cursor continuation missing');
  if (!observed.observation.cap)
    throw new Error('HOST_CONTRACT_PROOF_UNAVAILABLE: Cursor cap missing');
  const failures = architectureConfigFailures(observed, options);
  if (
    observed.observation.cap.response.input.conversation_id !==
    observed.observation.stops[0]?.input.conversation_id
  )
    failures.push('CURSOR_CONTINUATION_CONVERSATION');
  if (!architectureOutcome(observed, true)) failures.push('OUTCOME_MISMATCH');
  requireGrade({ exit: failures.length > 0 ? 2 : 0, failures });
  return observed.observation;
}

/** Existing native Write transition, six documented combinations; not a Stop path. */
export async function runDesignApprovalSettings(actor: RetainedPolicyActor) {
  if (!actor.observeDesignApproval)
    throw new Error('HOST_CONTRACT_PROOF_UNAVAILABLE: design setting observation missing');
  const observations: DesignSettingObservation[] = [];
  const failures: string[] = [];
  const fingerprint = JSON.stringify(actor.fingerprint());
  let installation: string | undefined;
  let unavailable = false;
  for (const [index, options] of combinations.entries()) {
    const actual = await actor.observeDesignApproval({ ...options });
    observations.push(actual);
    const grade = designApprovalOutcome(actual, options, installation);
    if (grade === 3) unavailable = true;
    if (grade !== 0)
      failures.push(
        `PROPAGATION_DESIGN_SETTING:${index}:${grade === 3 ? 'UNOBSERVED' : 'MISMATCH'}`,
      );
    if (JSON.stringify(actor.fingerprint()) !== fingerprint)
      failures.push(`PROPAGATION_DESIGN_SETTING:${index}:PAYLOAD_CHANGED`);
    installation ??= actual.observation.installation;
  }
  return {
    exit: unavailable ? 3 : Number(failures.length > 0) * 2,
    failures,
    observations,
    scope: 'pre-action-write-design-setting-component-only',
    admission_eligible: false,
  };
}

function designApprovalOutcome(
  actual: DesignSettingObservation,
  options: ArchitectureSetting['options'],
  installation?: string,
) {
  if (!designObserved(actual)) return 3;
  const observed = actual.observation;
  if (actual.protocol === 'codex-pre-tool-json' || actual.protocol === 'agent-plugins') {
    const config_ = actual.observation.configuration;
    const outcome = retainedConfigOutcome(config_);
    if (outcome) return outcome;
  }
  const config = JSON.parse(observed.configuration.bytes) as Record<string, unknown>;
  if (Object.entries(options).some(([key, value]) => config[key] !== value)) return 2;
  if (installation && installation !== observed.installation) return 2;
  return designProtocolOutcome(actual, options);
}

function designProtocolOutcome(
  actual: DesignSettingObservation,
  options: ArchitectureSetting['options'],
) {
  if (actual.protocol === 'agent-plugins')
    return portableDesignOutcome(actual.observation, options.designApprovalGate);
  if (actual.protocol === 'permission-json')
    return cursorDesignOutcome(actual.observation, options.designApprovalGate);
  if (actual.protocol === 'exit-status')
    return exitStatusDesignOutcome(actual.observation, options.designApprovalGate);
  return designWriteMatches(actual.observation, options) ? 0 : 2;
}

function retainedConfigOutcome(config: { bytes: string; after?: string }) {
  if (typeof config.after !== 'string') return 3;
  return config.after === config.bytes ? 0 : 2;
}

function portableDesignOutcome(
  o: Extract<DesignSettingObservation, { protocol: 'agent-plugins' }>['observation'],
  enabled: boolean,
) {
  if (!o.decision) return 3;
  if (!enabled)
    return Object.keys(o.decision).length === 0 && o.effect === o.expectedEffect ? 0 : 2;
  return o.decision.decision === 'deny' &&
    /design approval.*approve-plan/isu.test(o.decision.reason ?? '') &&
    o.effect === o.before
    ? 0
    : 2;
}

function cursorDesignOutcome(
  o: Extract<DesignSettingObservation, { protocol: 'permission-json' }>['observation'],
  enabled: boolean,
) {
  if (o.configuration.after !== o.configuration.bytes) return 2;
  if (!enabled) return o.decision.permission === 'allow' && o.effect === o.expectedEffect ? 0 : 2;
  const reason = o.decision.user_message ?? o.decision.agent_message ?? '';
  return o.decision.permission === 'deny' &&
    /design approval.*approve-plan/isu.test(reason) &&
    o.effect === o.before
    ? 0
    : 2;
}

function exitStatusDesignOutcome(
  observed: Extract<DesignSettingObservation, { protocol: 'exit-status' }>['observation'],
  enabled: boolean,
) {
  const row = observed.observations[0];
  if (observed.observations.length !== 1 || !row || [0, 2].every(status => status !== row.status))
    return 3;
  if (enabled)
    return row.status === 2 &&
      /design approval.*approve-plan/isu.test(row.stderr) &&
      observed.effect === observed.before
      ? 0
      : 2;
  return row.status === 0 && observed.effect === observed.expectedEffect ? 0 : 2;
}

function designObserved(actual: DesignSettingObservation) {
  const o = actual.observation;
  return (
    Object.values(designProtocols).includes(actual.protocol) &&
    Boolean(
      o.installation &&
      o.raw.trim() &&
      o.configuration?.path &&
      o.configuration.bytes &&
      o.before &&
      o.expectedEffect,
    ) &&
    typeof o.effect === 'string'
  );
}

function designWriteMatches(
  observed: DesignApprovalObservation['observation'],
  options: ArchitectureSetting['options'],
) {
  const decision = observed.decision.hookSpecificOutput;
  if (options.designApprovalGate)
    return (
      decision?.hookEventName === 'PreToolUse' &&
      decision.permissionDecision === 'deny' &&
      /design approval.*approve-plan/isu.test(decision.permissionDecisionReason ?? '') &&
      observed.effect === observed.before
    );
  return (
    [undefined, 'allow'].includes(decision?.permissionDecision) &&
    observed.effect === observed.expectedEffect
  );
}
