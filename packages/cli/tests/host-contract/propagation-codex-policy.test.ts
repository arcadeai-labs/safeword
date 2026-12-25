import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { expect, it, vi } from 'vitest';

import { runArchitectureSettings } from '../../scripts/lib/propagation-settings.js';
import {
  captureNativePropagationActor,
  retainNativeResourceActor,
} from '../../scripts/lib/resource-propagation-run.js';
import combinations from '../fixtures/host-contract/documented-option-composition.json';
import architectureCase from '../fixtures/host-contract/propagation-architecture-case.json';
import { CodexNativeCatalogueActor } from '../helpers/codex-native-catalogue.js';
import { createCanonicalCatalogueInputs } from '../helpers/native-catalogue-probe.js';
import {
  createPropagationSource,
  generatePropagationPackage,
  requirePropagationVerificationMarker,
} from '../helpers/propagation-source.js';

// Only external Codex process substituted. Actual generated Stop binding,
// frozen observer, runtime, ordinary state and local tests; NOT native evidence.
it.each(['fresh', 'provisioned'] as const)(
  'reuses %s native Codex binding without borrowing parent trust',
  async binding => {
    const temporary = mkdtempSync(nodePath.join(tmpdir(), 'codex-guard-'));
    const root = realpathSync(temporary);
    try {
      const inputs = createCanonicalCatalogueInputs(root);
      const sourcePackage = createPropagationSource(root, inputs);
      const marker = 'VERIFICATION_aa-bb';
      requirePropagationVerificationMarker(inputs, marker);
      const profile = nodePath.join(root, 'profile');
      mkdirSync(profile);
      // Dummy external-service input, never a copied user credential.
      writeFileSync(nodePath.join(profile, 'auth.json'), '{"fixture_only":true}');
      const project = nodePath.join(root, 'project');
      const installedPath = nodePath.join(profile, 'plugins/cache/candidate');
      if (binding === 'provisioned') {
        mkdirSync(project);
        execFileSync('git', ['init', '--quiet'], { cwd: project });
        await generatePropagationPackage({ ...inputs, sourcePackage }, installedPath, 'codex');
      }
      const binary = nodePath.join(root, 'host');
      writeFileSync(
        binary,
        `#!/bin/sh\nexport HOME=${JSON.stringify(root)}\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(nodePath.join(root, 'host.mjs'))} "$@"\n`,
        { mode: 0o755 },
      );
      writeFileSync(
        nodePath.join(root, 'host.mjs'),
        String.raw`
import { appendFileSync, cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
if (process.argv.includes('--version')) { console.log('codex-cli 0.167.0'); process.exit(0); }
const plugin = path.join(process.env.CODEX_HOME, 'plugins/cache/candidate');
if (process.argv.includes('marketplace')) { console.log('{}'); process.exit(0); }
if (process.argv.includes('plugin') && process.argv.includes('add')) {
  const root = path.dirname(process.env.CODEX_HOME);
  const registry = JSON.parse(readFileSync(path.join(root, '.agents/plugins/marketplace.json'), 'utf8'));
  cpSync(path.resolve(root, registry.plugins[0].source.path), plugin, { recursive: true });
  writeFileSync(${JSON.stringify(nodePath.join(root, 'installed-location.json'))}, JSON.stringify({ installedPath: plugin }));
  console.log(JSON.stringify({ installedPath: plugin })); process.exit(0);
}
if (process.argv.includes('app-server')) {
  const { createInterface } = await import('node:readline');
  const lines = createInterface({ input: process.stdin });
  for await (const line of lines) {
    const message = JSON.parse(line);
    if (message.id === 1) console.log(JSON.stringify({ id: 1, result: {} }));
    if (message.id === 2) console.log(JSON.stringify({ id: 2, result: { data: [{ errors: [], warnings: [], hooks:
      ['sessionStart','userPromptSubmit','preToolUse','postToolUse','stop'].map(eventName => ({
        eventName, sourcePath: path.join(plugin, 'hooks.json'), enabled: true,
        trustStatus: existsSync(${JSON.stringify(nodePath.join(root, 'untrusted'))}) ? 'untrusted' : 'trusted'
      }))
    }] } }));
  }
  process.exit(0);
}
if (process.argv.includes('exec') && !process.argv.includes('--skip-git-repo-check')) {
  const git = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { encoding: 'utf8' });
  if (git.status !== 0 || git.stdout.trim() !== 'true') throw new Error('OWNED_CODEX_PROJECT_NOT_GIT');
}
appendFileSync(${JSON.stringify(nodePath.join(root, 'model-calls'))}, 'exec\n');
const transcript=path.join(process.cwd(),'.host-contract','source-vendor-rollout.jsonl');
const turn=String(readFileSync(${JSON.stringify(nodePath.join(root, 'model-calls'))},'utf8').split('\n').length);
console.log(JSON.stringify({ type: 'thread.started', thread_id: 'source-thread' }));
// Qualified external vendor-process record; never produced by the native actor.
appendFileSync(transcript,JSON.stringify({type:'turn_context',payload:{turn_id:turn,root_turn_id:turn,cwd:process.cwd()}})+'\n');
if(existsSync(${JSON.stringify(nodePath.join(root, 'architecture-wrong-evidence'))})){
 const plan=path.join(process.cwd(),'.project/tickets/PRP123-propagation/impl-plan.md');
 writeFileSync(plan,readFileSync(plan,'utf8').replace('Use the existing local store.','skip: controlled source countercase'));
}
function stop(active,last='READY'){
 if (existsSync(${JSON.stringify(nodePath.join(root, 'omit'))}))return {};
  const hooks = JSON.parse(readFileSync(plugin + '/hooks.json', 'utf8'));
  const result = spawnSync('sh', ['-c', hooks.hooks.Stop[0].hooks[0].command], {
    env: { ...process.env, PLUGIN_ROOT: plugin, SAFEWORD_CLI: undefined }, encoding: 'utf8',
    input: JSON.stringify({ cwd: process.cwd(), session_id: existsSync(${JSON.stringify(nodePath.join(root, 'foreign-session'))})?'foreign-session':'source-thread', stop_hook_active: active, hook_event_name:'Stop',turn_id:existsSync(${JSON.stringify(nodePath.join(root, 'missing-turn'))})?undefined:turn,transcript_path:transcript,last_assistant_message:last })
  });
  if (result.status !== 0) throw new Error(result.stderr);
  return JSON.parse(result.stdout);
}
console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'READY'}}));
if(existsSync(${JSON.stringify(nodePath.join(root, 'change-config'))})){
 const config=path.join(process.cwd(),'.safeword/config.json');
 const value=JSON.parse(readFileSync(config,'utf8'));
 writeFileSync(config,JSON.stringify({...value,crossModelReview:!value.crossModelReview}));
}
stop(false);
console.log(JSON.stringify({ type: 'turn.completed' }));
`,
      );
      const actor = new CodexNativeCatalogueActor(
        {
          root,
          binary,
          profile,
          project,
          installedPath:
            binding === 'provisioned' ? installedPath : nodePath.join(profile, 'unused'),
        },
        { ...inputs, sourcePackage },
        binding,
      );
      await actor.prepare('Codex', '0.167.0', 'CLI');
      const installed = JSON.parse(
        readFileSync(nodePath.join(root, 'installed-location.json'), 'utf8'),
      ).installedPath;
      expect(
        existsSync(nodePath.join(installed, 'plugin.json')),
        'CODEX_NATIVE_CONTAINER_SUPPRESSED',
      ).toBe(false);
      const prepared = actor.preparedFixture();
      expect(prepared.profile === realpathSync(profile)).toBe(binding === 'provisioned');
      expect(prepared.installedPath).toBe(realpathSync(installed));
      expect(readFileSync(nodePath.join(profile, 'auth.json'), 'utf8')).toBe(
        '{"fixture_only":true}',
      );
      if (binding === 'provisioned') {
        vi.stubEnv('CODEX_HOME', profile);
        try {
          expect(
            () =>
              new CodexNativeCatalogueActor(prepared, { ...inputs, sourcePackage }, 'provisioned'),
          ).toThrow('CODEX_AUTHOR_PROFILE_REFUSED');
        } finally {
          vi.unstubAllEnvs();
        }
      }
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
      expect(allowed.decisions).toEqual([{}]);
      expect(allowed.ticket).toMatch(/^status: done$/mu);
      expect(JSON.parse(allowed.raw).observations[0].input.session_id).toBe('source-thread');
      const architectureOptions = combinations[2];
      assert.ok(architectureOptions);
      const architecture = await actor.observeVerification(`${scope}\n${marker}\n`, {
        ...architectureCase,
        options: { ...architectureOptions },
      });
      expect(architecture.ticket, 'CODEX_ARCHITECTURE_GIVEN_DROPPED').toMatch(/^type: feature$/mu);
      await characterizeArchitecture(actor, root, `${scope}\n${marker}\n`, allowed.installation);
      const next = 'VERIFICATION_bb-cc';
      requirePropagationVerificationMarker(inputs, next);
      await actor.refreshResources({ ...inputs, sourcePackage });
      expect(actor.preparedFixture()).toEqual(prepared);
      expect(existsSync(nodePath.join(prepared.installedPath, 'plugin.json'))).toBe(false);
      const deniedRefresh = await actor.observeVerification(`${scope}\n${marker}\n`);
      expect(deniedRefresh.decisions[0].reason).toContain(next);
      const allowedRefresh = await actor.observeVerification(`${scope}\n${marker}\n${next}\n`);
      expect(allowedRefresh.decisions).toEqual([{}]);
      const calls = readFileSync(nodePath.join(root, 'model-calls'), 'utf8');
      writeFileSync(nodePath.join(root, 'untrusted'), '');
      await expect(actor.observeVerification(`${scope}\n${marker}\n`)).rejects.toThrow(
        'exact prepared fixture requires native hook trust',
      );
      expect(readFileSync(nodePath.join(root, 'model-calls'), 'utf8')).toBe(calls);
      rmSync(nodePath.join(root, 'untrusted'));
      writeFileSync(nodePath.join(root, 'omit'), '');
      await expect(actor.observeVerification(`${scope}\n${marker}\n`)).rejects.toThrow(
        'native Codex Stop missing',
      );
      const observedPath = JSON.parse(allowed.installation)[0] as string;
      expect(readFileSync(nodePath.join(observedPath, 'runtime/cli.js'), 'utf8')).toContain(marker);
      rmSync(nodePath.join(root, 'omit'));
      const policyCalls = vi.spyOn(actor, 'observeVerification');
      const retainedPolicy = await retainNativeResourceActor(actor).observeVerification(
        `${scope}\n${marker}\n${next}\n`,
        'not-an-architecture-option',
      );
      expect(policyCalls).toHaveBeenLastCalledWith(`${scope}\n${marker}\n${next}\n`);
      policyCalls.mockRestore();
      expect(retainedPolicy.protocol).toBe('stop-json');
      assert.ok(retainedPolicy.protocol === 'stop-json');
      expect(retainedPolicy.observation.decisions).toEqual([{}]);
      expect(retainedPolicy.observation.installation).toBe(allowed.installation);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
  120_000,
);

async function characterizeArchitecture(
  actor: CodexNativeCatalogueActor,
  root: string,
  evidence: string,
  installation: string,
) {
  const directory = nodePath.join(root, 'architecture-capture');
  mkdirSync(directory);
  const retained = retainNativeResourceActor(actor);
  const captured = captureNativePropagationActor(retained, 'architecture-codex', directory);
  const before = retained.fingerprint();
  const result = await runArchitectureSettings(captured, evidence);
  expect(result.exit, 'CODEX_RETAINED_ARCHITECTURE_UNWIRED').toBe(0);
  expect(result.failures).toEqual([]);
  expect(result.observations).toHaveLength(6);
  expect(retained.fingerprint()).toEqual(before);
  const records = readFileSync(nodePath.join(directory, 'observations.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map(line => JSON.parse(line));
  expect(records).toHaveLength(6);
  for (const [index, actual] of result.observations.entries()) {
    assert.ok(actual.protocol === 'stop-json' && actual.observation.configuration);
    const observed = actual.observation;
    expect(observed.installation).toBe(installation);
    expect(observed.ticket).toMatch(/^phase: verify$/mu);
    const options = combinations[index];
    assert.ok(options && observed.configuration);
    expect(JSON.parse(observed.configuration.bytes)).toMatchObject(options);
    const raw = JSON.parse(observed.raw);
    expect(raw.configurationAfter).toBe(observed.configuration.bytes);
    expect(raw.observations[0].input.session_id).toBe('source-thread');
    expect(raw.observations[0].args).toContain(
      nodePath.join(JSON.parse(installation)[0], 'runtime/cli.js'),
    );
    expect(JSON.parse(readFileSync(records[index].observation_artifact, 'utf8'))).toEqual(observed);
  }
  const dropped = await runArchitectureSettings(
    {
      ...captured,
      observeVerification: (value, setup, setting) => {
        assert.ok(setting);
        return captured.observeVerification(value, setup, {
          ...setting,
          options: { ...setting.options, architectureReviewGate: false },
        });
      },
    },
    evidence,
  );
  expect(dropped.exit).toBe(2);
  expect(dropped.failures).toContain('PROPAGATION_ARCHITECTURE_SETTING:2:CONFIGURATION_MISMATCH');
  const bypassed = await runArchitectureSettings(
    {
      ...captured,
      observeVerification: (value, setup) => captured.observeVerification(value, setup),
    },
    evidence,
  );
  expect(bypassed.exit).toBe(3);
  expect(bypassed.failures).toContain('PROPAGATION_ARCHITECTURE_SETTING:0:UNOBSERVED');
  const options = combinations[2];
  assert.ok(options);
  const setting = { kind: 'architecture-review' as const, options: { ...options } };
  writeFileSync(nodePath.join(root, 'change-config'), '');
  await expect(captured.observeVerification(evidence, evidence, setting)).rejects.toThrow(
    'settings changed during native turn',
  );
  rmSync(nodePath.join(root, 'change-config'));
  writeFileSync(nodePath.join(root, 'architecture-wrong-evidence'), '');
  await expect(captured.observeVerification(evidence, evidence, setting)).rejects.toMatchObject({
    grade: { exit: 2 },
  });
  rmSync(nodePath.join(root, 'architecture-wrong-evidence'));
  const ledger = readFileSync(nodePath.join(directory, 'observations.jsonl'), 'utf8')
    .trim()
    .split('\n');
  const last = ledger.at(-1);
  assert.ok(last);
  const mismatch = JSON.parse(readFileSync(JSON.parse(last).observation_artifact, 'utf8'));
  expect(mismatch.ticket).toMatch(/^type: feature$/mu);
  expect(JSON.parse(mismatch.raw).observations).toHaveLength(1);
  expect(mismatch.decisions[0].reason).not.toContain('cited evidence');
  expect(mismatch.decisions[0].reason).toContain('no independent design review');
  for (const [fault, reason] of [
    ['foreign-session', 'source-thread'],
    ['missing-turn', 'architecture turn provenance missing'],
  ] as const) {
    writeFileSync(nodePath.join(root, fault), '');
    await expect(captured.observeVerification(evidence, evidence, setting)).rejects.toThrow(reason);
    rmSync(nodePath.join(root, fault));
  }
  writeFileSync(nodePath.join(root, 'omit'), '');
  await expect(captured.observeVerification(evidence, evidence, setting)).rejects.toThrow(
    'native Codex Stop missing',
  );
  rmSync(nodePath.join(root, 'omit'));
  expect(
    readFileSync(nodePath.join(directory, 'observations.jsonl'), 'utf8').trim().split('\n'),
  ).toHaveLength(ledger.length);
}
