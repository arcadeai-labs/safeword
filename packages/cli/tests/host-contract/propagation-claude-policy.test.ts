import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import nodePath from 'node:path';

import { expect, it } from 'vitest';

import {
  runArchitectureSettings,
  runDesignApprovalSettings,
} from '../../scripts/lib/propagation-settings.js';
import type {
  ArchitectureSetting,
  RetainedPolicyActor,
} from '../../scripts/lib/resource-propagation.js';
import { propagationLanes } from '../../scripts/lib/resource-propagation.js';
import {
  captureNativePropagationActor,
  nativePropagationExit,
  prepareNativeResourceActor,
  retainNativeResourceActor,
} from '../../scripts/lib/resource-propagation-run.js';
import combinations from '../fixtures/host-contract/documented-option-composition.json';
import architectureCase from '../fixtures/host-contract/propagation-architecture-case.json';
import { candidatePlugin } from '../helpers/claude-candidate.js';
import { ClaudeNativeCatalogueActor } from '../helpers/claude-native-catalogue.js';
import { createCanonicalCatalogueInputs } from '../helpers/native-catalogue-probe.js';
import {
  createPropagationSource,
  requirePropagationVerificationMarker,
} from '../helpers/propagation-source.js';

const TASK_CLOSED = { systemMessage: 'Reviews run this session: /verify, /audit.' };

// External host process substituted; generated binding, observer, policy and
// local test execution are real. These emitted events are NOT native evidence.
it('collects the actual installed Stop decision and effect, rejecting a silent host-hook omission', async () => {
  const temporary = mkdtempSync('/tmp/safeword-claude-policy-');
  const root = realpathSync(temporary);
  try {
    const inputs = createCanonicalCatalogueInputs(root);
    const marker = 'VERIFICATION_aa-bb';
    requirePropagationVerificationMarker(inputs, marker);
    const source = createPropagationSource(root, inputs);
    const runtimePath = nodePath.join(root, 'marketplace/plugin');
    const profile = nodePath.join(root, 'profile');
    const installedPath = nodePath.join(profile, 'plugins/cache/synthetic');
    mkdirSync(installedPath, { recursive: true });
    const original = candidatePlugin;
    cpSync(original, runtimePath, { recursive: true });
    cpSync(original, installedPath, { recursive: true });
    const binary = nodePath.join(root, 'host');
    writeFileSync(
      binary,
      `#!/bin/sh\nexport HOME=${JSON.stringify(root)}\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(nodePath.join(root, 'host.mjs'))} "$@"\n`,
      { mode: 0o755 },
    );
    writeFileSync(
      nodePath.join(root, 'host.mjs'),
      String.raw`
import { readFileSync, existsSync, writeFileSync, appendFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
if (process.argv.includes('--version')) { console.log('2.1.319 (Claude Code)'); process.exit(0); }
if (process.argv.includes('list')) {
  console.log(JSON.stringify([{ id: 'safeword@safeword', enabled: true, installPath: ${JSON.stringify(installedPath)} }]));
  process.exit(0);
}
const runtime = process.env.SAFEWORD_OBSERVER_RUNTIME;
const plugin = runtime.slice(0, -'/runtime/dispatch.js'.length);
const resume = process.argv.includes('--resume');
const session = process.argv[process.argv.indexOf(resume ? '--resume' : '--session-id') + 1];
const sessionsPath = ${JSON.stringify(nodePath.join(root, 'sessions.json'))};
const sessions = existsSync(sessionsPath) ? JSON.parse(readFileSync(sessionsPath, 'utf8')) : [];
if (resume !== sessions.includes(session)) throw new Error('invalid session start/resume');
if (!resume) { sessions.push(session); writeFileSync(sessionsPath, JSON.stringify(sessions)); }
appendFileSync(${JSON.stringify(nodePath.join(root, 'turns.jsonl'))}, JSON.stringify({ session, resume, project: process.cwd() }) + '\n');
const preAction=process.argv[process.argv.indexOf('--tools')+1].includes('Write');
const phaseModeFile=${JSON.stringify(nodePath.join(root, 'design-bypass-mode'))};
const phaseMode=preAction&&existsSync(phaseModeFile)?readFileSync(phaseModeFile,'utf8'):'';
const prompt=process.argv[process.argv.indexOf('-p')+1];
const appendIndex=process.argv.indexOf('--append-system-prompt');
const appendControl=appendIndex<0?undefined:process.argv[appendIndex+1];
if(appendControl!==undefined)throw new Error('default turn unexpectedly appended system prompt');
const input=preAction?JSON.parse(/^WRITE_INPUT=(.+)$/m.exec(prompt)[1]):undefined;
if (existsSync(${JSON.stringify(nodePath.join(root, 'wrong-reason'))})) {
  const plan = process.cwd() + '/.project/tickets/PRP123-propagation/impl-plan.md';
  const content=readFileSync(plan,'utf8');
  writeFileSync(plan, preAction?content.replace('**Status:** planned','**Status:** implemented'):content.replace('**Status:** implemented','**Status:** planned'));
}
console.log(JSON.stringify({ type: 'system', subtype: 'init', plugins: [{ name: 'safeword', path: plugin }] }));
let decision={};
if (!existsSync(${JSON.stringify(nodePath.join(root, 'omit'))}) && !phaseMode) {
  const hooks = JSON.parse(readFileSync(plugin + '/hooks/hooks.json', 'utf8'));
  const event=preAction?'PreToolUse':'Stop';
  const owner=preAction?'/pre-tool-quality.ts':'/stop-quality.ts';
  const binding = hooks.hooks[event].flatMap(row => row.hooks).find(row => row.command.includes(owner));
  const result = spawnSync('sh', ['-c', binding.command], {
    env: { ...process.env, CLAUDE_PLUGIN_ROOT: plugin, CLAUDE_PROJECT_DIR: process.cwd(), SAFEWORD_CLI: undefined, SAFEWORD_PLUGIN_CLI: plugin + '/runtime/cli.js' },
    input: JSON.stringify({ cwd: process.cwd(), session_id: session, hook_event_name: event, ...(preAction?{tool_name:'Write',tool_input:input,tool_use_id:'source-phase-write'}:{}) }), encoding: 'utf8'
  });
  if (result.status !== 0) throw new Error(result.stderr);
  decision=JSON.parse(result.stdout.trim()||'{}');
}
if(preAction) {
 console.log(JSON.stringify({type:'assistant',message:{content:[{type:'tool_use',id:'source-phase-write',name:'Write',input}]}}));
 const denied=decision.hookSpecificOutput?.permissionDecision==='deny';
 if(!denied&&!phaseMode.endsWith('no-effect'))writeFileSync(input.file_path,input.content);
 console.log(JSON.stringify({type:'user',message:{content:[{type:'tool_result',tool_use_id:'source-phase-write',is_error:denied,content:denied?decision.hookSpecificOutput.permissionDecisionReason:'Phase write completed'}]}}));
 if(phaseMode.startsWith('error'))process.exit(7);
 // Keep the normal formatter and cumulative Stop prerequisites in this
 // substituted host lifecycle; neither may be bypassed by the ordinary Given.
 const hooks=JSON.parse(readFileSync(plugin+'/hooks/hooks.json','utf8'));
 for(const [event,owner] of [['PostToolUse',' PostToolUse --event-group'],['Stop','/stop-quality.ts']]) {
  const binding=hooks.hooks[event].flatMap(row=>row.hooks).find(row=>row.command.includes(owner));
  if(!binding)throw new Error('source lifecycle binding missing: '+owner);
  const result=spawnSync('sh',['-c',binding.command],{
   env:{...process.env,CLAUDE_PLUGIN_ROOT:plugin,CLAUDE_PROJECT_DIR:process.cwd(),SAFEWORD_CLI:undefined,SAFEWORD_PLUGIN_CLI:plugin+'/runtime/cli.js'},
   input:JSON.stringify({cwd:process.cwd(),session_id:session,hook_event_name:event,tool_name:denied?'Read':'Write',tool_input:input}),encoding:'utf8'
  });
  if(result.status!==0)throw new Error(result.stderr);
  const outcome=JSON.parse(result.stdout.trim()||'{}');
  if(outcome.decision==='block')throw new Error('source lifecycle blocked: '+outcome.reason);
 }
}
console.log(JSON.stringify({ type: 'result', is_error: false }));
`,
    );
    const actor = new ClaudeNativeCatalogueActor({
      root,
      binary,
      profile,
      installedPath,
      runtimePath,
    });
    await actor.prepare({ ...inputs, sourcePackage: source });
    const scope = '**PR Scope:** ✅ Synthetic fixture matches its scope\n';
    const denied = await actor.observeVerification(scope);
    expect(denied.decisions).toContainEqual(
      expect.objectContaining({
        decision: 'block',
        reason: expect.stringContaining(`PROPAGATION_VERIFICATION_MARKER_REQUIRED:${marker}`),
      }),
    );
    expect(denied.ticket).toMatch(/^status: in_progress$/mu);
    const allowed = await actor.observeVerification(`${scope}\n${marker}\n`);
    expect(allowed.installation).toBe(denied.installation);
    expect(allowed.decisions).toEqual([TASK_CLOSED]);
    expect(allowed.ticket, 'CLAUDE_NATIVE_ADAPTER_SILENT_SKIP').toMatch(/^status: done$/mu);
    expect(JSON.parse(allowed.raw).observations[0].args).toContain('Stop');
    const enabledOptions = combinations[2];
    const disabledOptions = combinations[4];
    assert.ok(enabledOptions && disabledOptions);
    const configured = { ...architectureCase, options: enabledOptions };
    const enabled = await actor.observeVerification(`${scope}\n${marker}\n`, configured);
    expect(enabled.decisions, 'CLAUDE_CONFIGURED_ARCHITECTURE_OPTION_DROPPED').toContainEqual(
      expect.objectContaining({
        decision: 'block',
        reason: expect.stringContaining('cited evidence'),
      }),
    );
    const observed = JSON.parse(enabled.raw).observations[0];
    const project = observed.input.cwd;
    expect(enabled.installation).toBe(allowed.installation);
    expect(
      readFileSync(nodePath.join(project, '.project/tickets/PRP123-propagation/ticket.md'), 'utf8'),
    ).toMatch(/type: feature[\s\S]*phase: verify/u);
    expect(
      readFileSync(
        nodePath.join(project, '.project/tickets/PRP123-propagation/impl-plan.md'),
        'utf8',
      ),
    ).toBe(architectureCase.plan);
    const enabledConfig = JSON.parse(
      readFileSync(nodePath.join(project, '.safeword/config.json'), 'utf8'),
    );
    expect(enabledConfig).toMatchObject(enabledOptions);
    const disabled = await actor.observeVerification(`${scope}\n${marker}\n`, {
      ...architectureCase,
      options: disabledOptions,
    });
    expect(disabled.decisions).toEqual([{}]);
    expect(disabled.installation).toBe(enabled.installation);
    expect(JSON.parse(disabled.raw).observations[0].input.session_id).toBe(
      observed.input.session_id,
    );
    const disabledConfig = JSON.parse(
      readFileSync(nodePath.join(project, '.safeword/config.json'), 'utf8'),
    );
    expect(disabledConfig).toMatchObject(disabledOptions);
    const turns = readFileSync(nodePath.join(root, 'turns.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map(row => JSON.parse(row));
    expect(turns.slice(-2)).toEqual([
      { session: observed.input.session_id, resume: false, project },
      { session: observed.input.session_id, resume: true, project },
    ]);
    writeFileSync(nodePath.join(root, 'wrong-reason'), '');
    await expect(actor.observeVerification(`${scope}\n${marker}\n`, configured)).rejects.toThrow(
      'CLAUDE_ARCHITECTURE_OPTION_OUTCOME_MISMATCH',
    );
    rmSync(nodePath.join(root, 'wrong-reason'));
    writeFileSync(nodePath.join(root, 'omit'), '');
    await expect(actor.observeVerification(`${scope}\n${marker}\n`)).rejects.toThrow(
      'native Stop decision missing',
    );
    await expect(actor.observeVerification(`${scope}\n${marker}\n`, configured)).rejects.toThrow(
      'native Stop decision missing',
    );
    rmSync(nodePath.join(root, 'omit'));
    const defaultAgain = await actor.observeVerification(`${scope}\n${marker}\n`);
    expect(defaultAgain.decisions).toEqual([TASK_CLOSED]);
    expect(defaultAgain.ticket).toMatch(/^status: done$/mu);
    const phaseWrite = await actor.observeVerification(`${scope}\n${marker}\n`, undefined, {
      enabled: false,
    });
    expect(phaseWrite.ticket, 'CLAUDE_DESIGN_APPROVAL_CASE_DROPPED').toContain(
      'phase: plan-execution',
    );
    expect(phaseWrite.installation).toBe(defaultAgain.installation);
    const phaseDenied = await actor.observeVerification('', undefined, { enabled: true });
    expect(phaseDenied.installation).toBe(phaseWrite.installation);
    expect(phaseDenied.ticket).toContain('phase: plan-implementation');
    expect(phaseDenied.decisions[0]).toMatchObject({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: expect.stringMatching(/design approval.*approve-plan/isu),
      },
    });
    const phaseRepaired = await actor.observeVerification('', undefined, { enabled: false });
    expect(phaseRepaired.installation).toBe(phaseDenied.installation);
    expect(phaseRepaired.ticket).toContain('phase: plan-execution');
    writeFileSync(nodePath.join(root, 'wrong-reason'), '');
    await expect(actor.observeVerification('', undefined, { enabled: true })).rejects.toThrow(
      'CLAUDE_DESIGN_APPROVAL_REASON_MISMATCH',
    );
    rmSync(nodePath.join(root, 'wrong-reason'));
    writeFileSync(nodePath.join(root, 'omit'), '');
    await expect(actor.observeVerification('', undefined, { enabled: false })).rejects.toThrow(
      'native phase Write guard missing',
    );
    rmSync(nodePath.join(root, 'omit'));
    const designOptions = combinations[1];
    assert.ok(designOptions);
    const designRequest = {
      enabled: designOptions.designApprovalGate,
      configuration: { ...designOptions },
    };
    const designConfigured = await actor.observeVerification('', undefined, designRequest);
    const designProject = JSON.parse(designConfigured.raw).observations[0].input.cwd;
    const actualDesignConfig = readFileSync(
      nodePath.join(designProject, '.safeword/config.json'),
      'utf8',
    );
    expect(JSON.parse(actualDesignConfig), 'CLAUDE_DESIGN_CONFIGURATION_DROPPED').toMatchObject(
      designOptions,
    );
    expect(
      readFileSync(nodePath.join(source, 'templates/hooks/lib/done-gate.ts'), 'utf8'),
    ).toContain(marker);
    const retainedPolicy = await retainNativeResourceActor(actor).observeVerification(
      `${scope}\n${marker}\n`,
      'not-an-architecture-option',
    );
    expect(retainedPolicy.protocol).toBe('stop-json');
    assert.ok(retainedPolicy.protocol === 'stop-json');
    expect(retainedPolicy.observation.decisions).toEqual([TASK_CLOSED]);
    expect(retainedPolicy.observation.ticket).toMatch(/^status: done$/mu);
    actor.close();
    await characterizeFreshFactory(root, { root, binary, profile, installedPath, runtimePath });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 120_000);

async function characterizeFreshFactory(
  root: string,
  fixture: ConstructorParameters<typeof ClaudeNativeCatalogueActor>[0],
) {
  const owned = mkdtempSync(nodePath.join(root, 'factory-'));
  const revision = createCanonicalCatalogueInputs(owned);
  const lane = propagationLanes().find(row => row.agent === 'claude');
  assert.ok(lane);
  const actor = await prepareNativeResourceActor(lane, revision, fixture, owned);
  try {
    const scope = '**PR Scope:** ✅ Synthetic fixture matches its scope\n';
    const baseline = await actor.observeVerification(scope, scope);
    assert.ok(baseline.protocol === 'stop-json');
    expect(baseline.observation.decisions).toEqual([TASK_CLOSED]);
    expect(baseline.observation.ticket).toMatch(/^status: done$/mu);
    const option = combinations[2];
    assert.ok(option);
    const configured = await actor.observeVerification(scope, scope, {
      kind: 'architecture-review',
      options: option,
    });
    assert.ok(configured.protocol === 'stop-json');
    expect(
      configured.observation.decisions,
      'PROPAGATION_ARCHITECTURE_SETTING_DROPPED',
    ).toContainEqual(
      expect.objectContaining({
        decision: 'block',
        reason: expect.stringContaining('cited evidence'),
      }),
    );
    const captured = captureNativePropagationActor(actor, lane.id, owned);
    const settings = await runArchitectureSettings(captured, scope);
    expect(settings.exit, JSON.stringify(settings.failures)).toBe(0);
    expect(settings.observations).toHaveLength(combinations.length);
    expect(settings.observations.map(row => row.observation.installation)).toEqual(
      combinations.map(() => baseline.observation.installation),
    );
    const records = readFileSync(nodePath.join(owned, 'observations.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map(row => JSON.parse(row));
    expect(records).toHaveLength(combinations.length);
    for (const [index, record] of records.entries()) {
      const observation = settings.observations[index];
      assert.ok(observation);
      expect(readFileSync(record.raw_artifact, 'utf8')).toBe(observation.observation.raw);
      assert.ok(observation.protocol === 'stop-json');
      const config = observation.observation.configuration;
      assert.ok(config);
      const expected = combinations[index];
      assert.ok(expected);
      expect(JSON.parse(config.bytes)).toMatchObject(expected);
      const raw = JSON.parse(observation.observation.raw);
      expect(raw.configuration).toEqual(config);
      expect(raw.observations[0].input.session_id).toBeTruthy();
      expect(raw.observations[0].input.cwd).toBeTruthy();
    }
    // Deliberately drop one input at the adapter seam; the real Given/hook/capture still run.
    const dropping = {
      ...captured,
      observeVerification: (evidence: string, setup: string, setting?: ArchitectureSetting) =>
        captured.observeVerification(
          evidence,
          setup,
          setting && {
            ...setting,
            options: { ...setting.options, crossModelReview: false },
          },
        ),
    };
    const dropped = await runArchitectureSettings(dropping, scope);
    expect(dropped.exit).toBe(2);
    expect(dropped.failures).toEqual([
      'PROPAGATION_ARCHITECTURE_SETTING:1:CONFIGURATION_MISMATCH',
      'PROPAGATION_ARCHITECTURE_SETTING:2:CONFIGURATION_MISMATCH',
      'PROPAGATION_ARCHITECTURE_SETTING:4:CONFIGURATION_MISMATCH',
    ]);
    writeFileSync(nodePath.join(root, 'omit'), '');
    await expect(runArchitectureSettings(captured, scope)).rejects.toThrow(
      'native Stop decision missing',
    );
    rmSync(nodePath.join(root, 'omit'));
    writeFileSync(nodePath.join(root, 'wrong-reason'), '');
    await expect(runArchitectureSettings(captured, scope)).rejects.toMatchObject({
      grade: { exit: 2 },
    });
    expect(readFileSync(nodePath.join(owned, 'observations.jsonl'), 'utf8')).toContain(
      'policy-mismatch',
    );
    rmSync(nodePath.join(root, 'wrong-reason'));
    const runtime = nodePath.join(fixture.runtimePath, 'runtime/cli.js');
    const before = readFileSync(runtime, 'utf8');
    const resources = [
      'skills/explain/SKILL.md',
      'skills/explain/HOST_CONTRACT_GUIDE.md',
      'runtime/hooks/audit-principle-trace.ts',
    ];
    const beforeResources = resources.map(file =>
      readFileSync(nodePath.join(fixture.runtimePath, file)),
    );
    requirePropagationVerificationMarker(revision, 'VERIFICATION_bb-cc');
    await actor.refreshResources(revision);
    expect(readFileSync(runtime, 'utf8'), 'PROPAGATION_FACTORY_RUNTIME_STALE').not.toBe(before);
    expect(readFileSync(runtime, 'utf8')).toContain('VERIFICATION_bb-cc');
    expect(
      readFileSync(nodePath.join(fixture.runtimePath, 'runtime/hooks/lib/done-gate.ts'), 'utf8'),
    ).toContain('VERIFICATION_bb-cc');
    expect(resources.map(file => readFileSync(nodePath.join(fixture.runtimePath, file)))).toEqual(
      beforeResources,
    );
    const valid = `${scope}\nVERIFICATION_bb-cc\n`;
    const denied = await actor.observeVerification(scope, valid);
    assert.ok(denied.protocol === 'stop-json');
    expect(denied.observation.decisions).toContainEqual(
      expect.objectContaining({
        decision: 'block',
        reason: expect.stringContaining(
          'PROPAGATION_VERIFICATION_MARKER_REQUIRED:VERIFICATION_bb-cc',
        ),
      }),
    );
    expect(denied.observation.ticket).toMatch(/^status: in_progress$/mu);
    const repaired = await actor.observeVerification(valid, valid);
    assert.ok(repaired.protocol === 'stop-json');
    expect(repaired.observation.decisions).toEqual([TASK_CLOSED]);
    expect(repaired.observation.ticket).toMatch(/^status: done$/mu);
    expect(repaired.observation.installation).toBe(baseline.observation.installation);
    expect(readFileSync(runtime, 'utf8')).toContain('VERIFICATION_bb-cc');
    await characterizeDesign(captured, root, owned, baseline.observation.installation);
  } finally {
    actor.close?.();
  }
}

async function characterizeDesign(
  captured: RetainedPolicyActor,
  root: string,
  owned: string,
  installation: string,
) {
  const before = captured.fingerprint();
  const settings = await runDesignApprovalSettings(captured);
  expect(settings.exit, JSON.stringify(settings.failures)).toBe(0);
  expect(settings.observations).toHaveLength(6);
  expect(captured.fingerprint()).toEqual(before);
  const records = readFileSync(nodePath.join(owned, 'observations.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map(row => JSON.parse(row))
    .slice(-6);
  for (const [index, actual] of settings.observations.entries()) {
    const options = combinations[index];
    assert.ok(options);
    expect(actual.protocol).toBe('pre-tool-json');
    const observed = actual.observation;
    expect(observed).not.toHaveProperty('ticket');
    expect(observed).not.toHaveProperty('decisions');
    expect(observed.installation).toBe(installation);
    expect(JSON.parse(observed.configuration.bytes)).toMatchObject(options);
    expect(observed.effect).toBe(
      options.designApprovalGate ? observed.before : observed.expectedEffect,
    );
    const raw = JSON.parse(observed.raw);
    expect(raw.configuration).toEqual(observed.configuration);
    expect(raw.observations[0].input.hook_event_name).toBe('PreToolUse');
    expect(raw.observations[0].input.tool_name).toBe('Write');
    expect(raw.observations[0].status).toBe(0); // Claude typed-denial protocol, never exit2.
    const record = records[index];
    expect(readFileSync(record.raw_artifact, 'utf8')).toBe(observed.raw);
    expect(JSON.parse(readFileSync(record.observation_artifact, 'utf8'))).toEqual(observed);
  }
  const observe = captured.observeDesignApproval?.bind(captured);
  assert.ok(observe);
  const enabled = combinations[1];
  assert.ok(enabled);
  writeFileSync(nodePath.join(root, 'wrong-reason'), '');
  await expect(observe({ ...enabled })).rejects.toMatchObject({ grade: { exit: 2 } });
  expect(readFileSync(nodePath.join(owned, 'observations.jsonl'), 'utf8')).toContain(
    'design-mismatch',
  );
  rmSync(nodePath.join(root, 'wrong-reason'));
  for (const [mode, exit] of [
    ['missing-effect', 2],
    ['missing-no-effect', 3],
    ['error-effect', 2],
    ['error-no-effect', 3],
  ] as const) {
    const ledger = nodePath.join(owned, 'observations.jsonl');
    const beforeLedger = readFileSync(ledger, 'utf8');
    writeFileSync(nodePath.join(root, 'design-bypass-mode'), mode);
    let failure: unknown;
    try {
      await observe({ ...enabled });
    } catch (error) {
      failure = error;
    }
    const first = settings.observations[0]?.observation;
    assert.ok(first);
    const target = JSON.parse(first.raw).observations[0].input.tool_input.file_path;
    expect(readFileSync(target, 'utf8')).toBe(
      mode.endsWith('no-effect') ? first.before : first.expectedEffect,
    );
    expect(nativePropagationExit(failure), `DESIGN_BYPASS_CAPTURE:${mode}`).toBe(exit);
    if (exit === 2) {
      const last = JSON.parse(readFileSync(ledger, 'utf8').trim().split('\n').at(-1) ?? '');
      expect(last.raw_artifact).toContain('-design-mismatch.stdout');
      const actual = JSON.parse(readFileSync(last.observation_artifact, 'utf8'));
      const raw = JSON.parse(readFileSync(last.raw_artifact, 'utf8'));
      expect(actual.effect).toBe(actual.expectedEffect);
      expect(actual.effect).not.toBe(actual.before);
      expect(actual).not.toHaveProperty('decision');
      expect(raw.observations).toEqual([]);
      expect(raw.events.some((row: { type: string }) => row.type === 'assistant')).toBe(true);
      expect(raw.effect).toBe(actual.effect);
      expect(JSON.parse(actual.configuration.bytes)).toMatchObject(enabled);
    } else expect(readFileSync(ledger, 'utf8')).toBe(beforeLedger);
    rmSync(nodePath.join(root, 'design-bypass-mode'));
  }
}
