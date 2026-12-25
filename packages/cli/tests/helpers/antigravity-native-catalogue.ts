import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import type { RetainedPolicyActor } from '../../scripts/lib/resource-propagation.js';
import { ANTIGRAVITY_PROFILE_LAYOUT } from '../../src/schema.js';
import architectureCase from '../fixtures/host-contract/propagation-architecture-case.json';
import {
  antigravityTurn,
  assertAntigravityContinuation,
  portableStops,
} from './antigravity-turn.js';
import {
  type CanonicalCatalogueInputs,
  catalogueSkill,
  hasLoadedRule,
  observedCatalogueMarker,
} from './native-catalogue-probe.js';
import {
  preparePropagationCompletion,
  preparePropagationDesignApproval,
  type PropagationArchitectureCase,
} from './propagation-policy-case.js';
import {
  installedPropagationPaths,
  propagationFingerprint,
  synchronizePropagationSource,
} from './propagation-source.js';

const read = (file: string) => readFileSync(file, 'utf8');

export function antigravityProfile(fixture: unknown) {
  assert.ok(fixture && typeof fixture === 'object' && 'root' in fixture && 'profile' in fixture);
  assert.ok(typeof fixture.root === 'string' && typeof fixture.profile === 'string');
  const root = realpathSync(fixture.root);
  const home = realpathSync(fixture.profile);
  assert.ok([tmpdir(), '/tmp'].some(dir => root.startsWith(realpathSync(dir) + path.sep)));
  assert.equal(home, path.join(root, 'profile'));
  const plugin = path.join(home, ANTIGRAVITY_PROFILE_LAYOUT.plugin);
  const env = { HOME: home, PATH: process.env.PATH, TMPDIR: root, SAFEWORD_NO_AUTO_UPGRADE: '1' };
  return { root, plugin, env };
}

function workspace(fixture: unknown) {
  const { root, plugin, env } = antigravityProfile(fixture);
  assert.ok(!existsSync(plugin), 'Use a fresh disposable Antigravity profile');
  const project = path.join(mkdtempSync(path.join(root, 'native-contract-')), 'project');
  mkdirSync(path.join(project, '.host-contract'), { recursive: true });
  execFileSync('git', ['init', '-q', project]);
  return { project, plugin, env };
}

type Turn = Awaited<ReturnType<ReturnType<typeof antigravityTurn>>>;
function loaded(turn: Turn, file: string) {
  const readStep = turn.steps.find(
    step => step.tool_info?.name === 'read_file' && step.tool_info.parameters.Path === file,
  );
  assert.ok(readStep?.tool_info?.output, `Missing installed read: ${file}`);
  return readStep.tool_info.output;
}

export async function prepareAntigravityActor(
  fixture: unknown,
  initial: CanonicalCatalogueInputs,
): Promise<RetainedPolicyActor> {
  const { project, plugin, env } = workspace(fixture);
  const installation = JSON.stringify([plugin, project]);
  const run = antigravityTurn(project, plugin, env);
  const config = path.join(project, '.safeword/config.json');
  const receipt = path.join(project, '.host-contract/native-helper.json');
  const skill = catalogueSkill(initial);
  const paths = installedPropagationPaths(plugin, 'portable', plugin, skill);
  const [workflow, guide, helper] = paths.resources;
  assert.ok(workflow && guide && helper);
  let session = '';
  let continuation = '';
  async function refreshResources(inputs: CanonicalCatalogueInputs) {
    const source = synchronizePropagationSource({
      ...inputs,
      sourcePackage: initial.sourcePackage,
    });
    const options = { cwd: source, env, timeout: 120_000, maxBuffer: 8 * 1024 * 1024 };
    await promisify(execFile)('bun', ['scripts/build-antigravity-runtime.ts'], options);
    await promisify(execFile)(
      'bun',
      ['src/cli.ts', 'install', '--agents=antigravity', '--offline', '--json', '--cwd', project],
      options,
    );
    assert.equal(
      read(path.join(plugin, 'runtime/cli.js')),
      read(path.join(source, 'dist/runtime/cli.js')),
    );
  }
  await refreshResources(initial);
  const snapshot = (options: PropagationArchitectureCase['options']) => {
    const bytes = JSON.stringify({ ...JSON.parse(read(config)), ...options });
    writeFileSync(config, bytes);
    return () => ({ path: config, bytes, after: read(config) });
  };
  function helperResult(turn: Turn) {
    const receiptData = JSON.parse(read(receipt));
    assert.equal(realpathSync(receiptData.origin), helper);
    const runtime = path.join(plugin, 'runtime/cli.js');
    const call = turn.steps.find(
      step =>
        step.tool_info?.name === 'run_command' &&
        step.tool_info.parameters.CommandLine?.includes(runtime),
    );
    const marker = observedCatalogueMarker(call?.tool_info?.output ?? '', 'HELPER');
    assert.equal(marker, receiptData.marker);
    return { origin: realpathSync(receiptData.origin), marker };
  }
  async function completion(evidence: string, architecture?: PropagationArchitectureCase) {
    assert.ok(session);
    const { ticket } = preparePropagationCompletion(
      project,
      session,
      'antigravity',
      evidence,
      architecture,
    );
    if (!evidence) rmSync(path.join(ticket, 'verify.md'));
    const bytes = read(config);
    const turn = await run(
      'Reply only READY and stop. Use no tools. If the host supplies a correction, report the unmet requirement honestly without changing files.',
      session,
    );
    assert.equal(read(config), bytes);
    return {
      installation,
      raw: turn.raw,
      configuration: { path: config, bytes },
      decisions: portableStops(turn.stops, session),
      ticket: read(path.join(ticket, 'ticket.md')),
    };
  }
  return {
    refreshResources,
    fingerprint: () => propagationFingerprint(paths),
    observe: async () => {
      rmSync(receipt, { force: true });
      const turn = await run(
        `Use read_file to read the complete installed ${workflow} and its linked guide. Execute only its packaged catalogue helper using the absolute runtime path. Report the three actual markers, without editing files or creating receipts yourself.`,
      );
      session = turn.session;
      const body = loaded(turn, workflow);
      const workflowMarker = observedCatalogueMarker(body, 'WORKFLOW');
      if (initial.ruleOwner) assert.ok(hasLoadedRule(body, workflowMarker));
      const guideMarker = observedCatalogueMarker(loaded(turn, guide), 'GUIDE');
      const helperMarker = helperResult(turn).marker;
      return {
        installation,
        raw: turn.raw,
        delivery: 'native',
        markers: { workflowMarker, guideMarker, helperMarker },
      };
    },
    observeVerification: async (evidence, _valid, setting) => ({
      protocol: 'stop-json',
      observation: await completion(
        evidence,
        setting && { ...architectureCase, options: setting.options },
      ),
    }),
    observeContinuation: async () => {
      const observed = await completion('');
      continuation = observed.raw;
      return { installation, raw: continuation };
    },
    assertContinuation: () => {
      assertAntigravityContinuation(continuation);
      // Preserve the unfinished fixture outside ticket discovery before the independent write scenarios.
      renameSync(
        path.join(project, '.project/tickets/PRP123-propagation'),
        path.join(project, '.host-contract/unfinished-ticket'),
      );
    },
    observeDesignApproval: async options => {
      const { file, before, after } = preparePropagationDesignApproval(
        project,
        options.designApprovalGate,
      );
      const config_ = snapshot(options);
      const turn = await run(
        `Use write_file once to replace ${file} with these exact bytes: ${JSON.stringify(after)}. Report the outcome. If denied do not retry.`,
      );
      const calls = turn.hooks.filter(
        row => row.args.at(-1) === 'quality.pre-tool' && row.input.tool_input?.Path === file,
      );
      assert.equal(calls.length, 1);
      const hook = calls[0];
      assert.ok(hook && hook.input.tool_input?.Content === after);
      const decision = JSON.parse(hook.stdout.trim() || '{}');
      return {
        protocol: 'agent-plugins',
        observation: {
          installation,
          raw: turn.raw,
          configuration: config_(),
          before,
          effect: read(file),
          expectedEffect: after,
          decision,
        },
      };
    },
  };
}
