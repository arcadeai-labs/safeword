import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { afterEach, expect, it } from 'vitest';
import { parse } from 'yaml';

import { dispatchPortableHook } from '../../src/antigravity/hooks.js';
import { observeAntigravityEnrollmentHint } from '../../src/antigravity/profile.js';
import { parseAgentSelection } from '../../src/cli-protocol/agent-selection.js';
import { createResult } from '../../src/cli-protocol/result.js';
import { reviewResultLines } from '../../src/cli-protocol/review-presentation.js';
import releases from '../../src/lifecycle/host-releases.json' with { type: 'json' };
import { PRODUCTION_INTEGRATIONS } from '../../src/lifecycle/integrations.js';
import { observeStatus } from '../../src/lifecycle/status.js';
import { testingCoreBlock } from '../../src/testing/shared-core.js';

const homes: string[] = [];
afterEach(() => {
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

function fixture() {
  const home = mkdtempSync(nodePath.join(tmpdir(), 'safeword-antigravity-'));
  homes.push(home);
  const cwd = nodePath.join(home, 'customer');
  const plugin = nodePath.join(home, '.gemini/config/plugins/safeword');
  mkdirSync(nodePath.join(cwd, '.safeword'), { recursive: true });
  writeFileSync(nodePath.join(cwd, '.safeword/enrolled'), '');
  writeFileSync(
    nodePath.join(cwd, '.safeword/config.json'),
    JSON.stringify({ installAgents: 'antigravity' }),
  );
  const context = {
    cwd,
    agents: ['antigravity'],
    operation: 'install',
    scope: 'user',
    environment: { ...process.env, HOME: home },
  } as const;
  const adapter = PRODUCTION_INTEGRATIONS.find(row => row.id === 'antigravity');
  if (!adapter) throw new Error('No Antigravity integration');
  const uninstallProfile = async (project = context) => {
    if (!adapter.profile.available) throw new Error('No Antigravity profile');
    const removal = { ...project, operation: 'uninstall' } as const;
    const observation = await adapter.profile.observePrecondition(removal);
    return adapter.uninstall({ ...removal, observation });
  };
  return { home, cwd, plugin, context, adapter, uninstallProfile };
}

it('installs an opt-in profile plugin with public workflows, internal helpers and explicit invocation', async () => {
  const { cwd, plugin, context, adapter, uninstallProfile } = fixture();
  expect(parseAgentSelection('antigravity')).toEqual({
    ok: true,
    selection: { agents: ['antigravity'] },
  });
  expect(parseAgentSelection(undefined)).toEqual({
    ok: true,
    selection: { agents: ['claude', 'codex'] },
  });
  const first = await adapter.install(context);
  expect(first.state).toBe('changed');
  const second = await adapter.install(context);
  expect(second.changed).toBe(false);
  expect(existsSync(nodePath.join(cwd, '.agents/plugins'))).toBe(false);
  const read = (path: string) => readFileSync(nodePath.join(plugin, path), 'utf8');
  const manifestMeta = JSON.parse(read('plugin.json'));
  expect(manifestMeta.$schema).toBe('https://agent-plugins.org/schemas/1.1.0/plugin.schema.json');
  expect(manifestMeta.description).toContain('AI coding agent workflows');
  expect(manifestMeta.keywords).toContain('safeword');
  expect(manifestMeta.keywords).not.toContain('claude-code');
  const manifest = JSON.parse(read('hooks.json'));
  expect(Object.keys(manifest.hooks).toSorted((a, b) => a.localeCompare(b))).toEqual([
    'PostToolUse',
    'PreToolUse',
    'SessionStart',
    'Stop',
    'UserPromptSubmit',
  ]);
  const cacheHome = nodePath.join(context.environment.HOME, 'cache');
  mkdirSync(nodePath.join(cacheHome, 'safeword'), { recursive: true });
  writeFileSync(
    nodePath.join(cacheHome, 'safeword/update.json'),
    JSON.stringify({ latestVersion: '99.0.0', checkedAt: Date.now() }),
  );
  writeFileSync(nodePath.join(cwd, '.safeword/version'), '1.0.0');
  const contexts = manifest.hooks.SessionStart.map((hook: { command: string; args: string[] }) => {
    const startup = spawnSync(hook.command, hook.args, {
      cwd: plugin,
      env: {
        ...context.environment,
        CI: '',
        SAFEWORD_NO_AUTO_UPGRADE: '',
        XDG_CACHE_HOME: cacheHome,
      },
      encoding: 'utf8',
      input: JSON.stringify({ hook_event_name: 'SessionStart', cwd, session_id: 'startup' }),
    });
    expect(startup.status, startup.stderr).toBe(0);
    return startup.stdout;
  }).join(' ');
  expect(contexts).toContain('SAFEWORD.md');
  expect(contexts).not.toContain('99.0.0');
  expect(readdirSync(nodePath.join(cacheHome, 'safeword'))).toEqual(['update.json']);
  const entries = JSON.parse(read('catalogue.json'));
  const expected = { skills: [] as string[], internal: [] as string[] };
  const canonical = nodePath.resolve(import.meta.dirname, '../../templates/skills');
  for (const name of readdirSync(canonical)) {
    const source = nodePath.join(canonical, name, 'SKILL.md');
    if (!existsSync(source)) continue;
    const metadata = parse(readFileSync(source, 'utf8').split('---', 2)[1] ?? '');
    const directory = metadata['user-invocable'] === false ? 'internal' : 'skills';
    expected[directory].push(name);
    const delivered = parse(read(`${directory}/${name}/SKILL.md`).split('---', 2)[1] ?? '');
    expect(delivered.name).toBe(metadata.name);
    expect(delivered['disable-model-invocation']).toBe(metadata['disable-model-invocation']);
    expect(delivered['user-invocable']).toBe(metadata['user-invocable']);
  }
  for (const file of [
    'internal/testing/SKILL.md',
    'skills/bdd/references/TDD.md',
    'templates/guides/testing-guide.md',
  ])
    expect(read(file)).toContain(testingCoreBlock());
  for (const name of ['explain', 'spike'])
    expect(
      parse(read(`skills/${name}/SKILL.md`).split('---', 2)[1] ?? '')['disable-model-invocation'],
    ).toBe(true);
  expect(entries.some((entry: { name: string }) => entry.name === 'finish-review')).toBe(false);
  expect(read('internal/finish-review/SKILL.md')).toContain('runtime/cli.js');
  expect(read('skills/bdd/references/PLAN_EXECUTION.md')).toContain(
    'internal/finish-review/SKILL.md',
  );
  expect(read('runtime/cli.js').length).toBeGreaterThan(0);
  const [guard] = manifest.hooks.PreToolUse;
  const checked = spawnSync(guard.command, guard.args, {
    cwd: plugin,
    env: context.environment,
    encoding: 'utf8',
    input: JSON.stringify({
      hook_event_name: 'PreToolUse',
      cwd,
      session_id: 'sentinel',
      tool_name: 'run_command',
      tool_input: { CommandLine: 'killall node' },
    }),
  });
  expect(checked.status, checked.stderr).toBe(0);
  expect(JSON.parse(checked.stdout)).toMatchObject({
    decision: 'deny',
    reason: expect.stringContaining('Broad process kill blocked'),
  });
  const byName = (left: string, right: string) => left.localeCompare(right);
  expect(entries.map((entry: { name: string }) => entry.name).toSorted(byName)).toEqual(
    expected.skills.toSorted(byName),
  );
  expect(readdirSync(nodePath.join(plugin, 'internal')).toSorted(byName)).toEqual(
    expected.internal.toSorted(byName),
  );
  expect(existsSync(nodePath.join(plugin, 'mcp.json'))).toBe(false);
  const observed = await adapter.observe({
    ...context,
    environment: { ...context.environment, PATH: '' },
  });
  expect(observed.state).toBe('action_required');
  expect(observed.data).toMatchObject({ protection: 'unverified' });
  writeFileSync(nodePath.join(plugin, 'hooks.json'), '{}');
  const drift = await adapter.observe(context);
  expect(drift.findings[0]?.code).toBe('ANTIGRAVITY_PLUGIN_DRIFT');
  expect(drift.nextActions).toContainEqual(
    expect.objectContaining({ command: 'safeword install --profile --agents=antigravity' }),
  );
  const repaired = await adapter.install(context);
  expect(repaired.state).toBe('changed');
  expect(read('hooks.json')).toContain('PreToolUse');
  const removed = await uninstallProfile();
  expect(removed.state).toBe('changed');
  expect(existsSync(plugin)).toBe(false);
});

it('preserves an unrelated plugin at the destination', async () => {
  const { plugin, context, adapter, uninstallProfile } = fixture();
  mkdirSync(plugin, { recursive: true });
  const file = nodePath.join(plugin, 'user.txt');
  writeFileSync(file, 'mine');
  const blocked = await adapter.install(context);
  expect(blocked.state).toBe('action_required');
  const preserved = await uninstallProfile();
  expect(preserved.changed).toBe(false);
  expect(readFileSync(file, 'utf8')).toBe('mine');
});

it('uses the shared denial for native and portable shell calls and leaves unselected projects alone', () => {
  const { cwd } = fixture();
  const event = {
    cwd,
    session_id: 'test',
    hook_event_name: 'PreToolUse',
    tool_name: 'run_command',
  };
  const run = (command: string) =>
    dispatchPortableHook(
      'quality.pre-tool',
      { ...event, tool_input: { CommandLine: command } },
      nodePath.resolve(import.meta.dirname, '../..'),
    );
  expect(run('echo ok')).toBeUndefined();
  const denied = run('killall node');
  expect(denied).toMatchObject({
    decision: 'deny',
    reason: expect.stringContaining('Broad process kill blocked'),
  });
  expect(
    dispatchPortableHook(
      'quality.pre-tool',
      { ...event, tool_profile: { name: 'shell', input: { command: 'killall node' } } },
      nodePath.resolve(import.meta.dirname, '../..'),
    ),
  ).toEqual(denied);
  writeFileSync(
    nodePath.join(cwd, '.safeword/config.json'),
    JSON.stringify({ installAgents: 'codex' }),
  );
  expect(run('killall node')).toBeUndefined();
});

it('reconstructs multi-block edit_file Edits payloads for pre-tool ticket gates', () => {
  const { cwd } = fixture();
  const ticket = nodePath.join(cwd, '.project/tickets/ABC123-example');
  mkdirSync(ticket, { recursive: true });
  const ticketFile = nodePath.join(ticket, 'ticket.md');
  writeFileSync(
    ticketFile,
    '---\nid: ABC123\ntype: feature\nphase: intake\nstatus: in_progress\n---\n',
  );
  const denied = dispatchPortableHook(
    'quality.pre-tool',
    {
      cwd,
      session_id: 'test-multi-edit',
      hook_event_name: 'PreToolUse',
      tool_name: 'edit_file',
      tool_input: {
        Path: ticketFile,
        Edits: [
          { Target: 'phase: intake', Replacement: 'phase: implement' },
          { Target: 'status: in_progress', Replacement: 'status: in_progress' },
        ],
      },
    },
    nodePath.resolve(import.meta.dirname, '../..'),
  );
  expect(denied).toMatchObject({ decision: 'deny' });
});

it('permits scenario-gate to plan-implementation once stamped without Claude scenario-handoff hooks', () => {
  const { cwd, home } = fixture();
  const fakeRoot = nodePath.join(home, 'fake-plugin');
  mkdirSync(nodePath.join(fakeRoot, 'runtime'), { recursive: true });
  symlinkSync(
    nodePath.resolve(import.meta.dirname, '../../templates'),
    nodePath.join(fakeRoot, 'templates'),
  );
  const reviewId = '00000000-0000-0000-0000-000000000001';
  writeFileSync(
    nodePath.join(fakeRoot, 'runtime/cli.js'),
    `console.log(JSON.stringify({ data: { review_id: ${JSON.stringify(reviewId)}, status: 'approved', review_kind: 'scenario-gate', review_targets: ['features/example.feature', '.project/tickets/ABC123-example/test-definitions.md'], author_agent: 'antigravity', actual_reviewer: 'claude', independence: 'cross-agent' } }));\n`,
  );
  const ticketDirectory = nodePath.join(cwd, '.project/tickets/ABC123-example');
  mkdirSync(ticketDirectory, { recursive: true });
  mkdirSync(nodePath.join(cwd, 'features'), { recursive: true });
  const ticketFile = nodePath.join(ticketDirectory, 'ticket.md');
  writeFileSync(
    ticketFile,
    [
      '---',
      'id: ABC123',
      'slug: example',
      'type: feature',
      'phase: scenario-gate',
      'status: in_progress',
      'scope: example scope',
      'out_of_scope: none',
      'done_when: example passes',
      '---',
      '# Example',
      '',
    ].join('\n'),
  );
  writeFileSync(nodePath.join(ticketDirectory, 'spec.md'), '# Spec\n');
  writeFileSync(
    nodePath.join(ticketDirectory, 'test-definitions.md'),
    '# Test Definitions\n\nFeature: features/example.feature\n',
  );
  writeFileSync(
    nodePath.join(cwd, 'features/example.feature'),
    'Feature: Example\n  Scenario: Works\n    Given x\n    When y\n    Then z\n',
  );
  writeFileSync(
    nodePath.join(cwd, '.project/skill-invocations.log'),
    `2026-12-27T00:00:00.000Z sess-1 review:ABC123-example:phase@scenario-gate author:antigravity reviewer:claude independence:cross-agent review-id:${reviewId}\n`,
  );
  const allowed = dispatchPortableHook(
    'quality.pre-tool',
    {
      cwd,
      session_id: 'sess-1',
      hook_event_name: 'PreToolUse',
      tool_name: 'edit_file',
      tool_input: {
        Path: ticketFile,
        Target: 'phase: scenario-gate',
        Replacement: 'phase: plan-implementation',
      },
    },
    fakeRoot,
  );
  expect(allowed).toBeUndefined();
});

it('keeps the profile after the last project leaves and refuses to remove user additions', async () => {
  const { home, adapter, context, plugin, uninstallProfile } = fixture();
  const other = { ...context, cwd: nodePath.join(home, 'other') };
  mkdirSync(other.cwd);
  await adapter.install(context);
  await adapter.install(other);
  for (const project of [context, other])
    await adapter.uninstall({ ...project, scope: 'project', operation: 'uninstall' });
  expect(existsSync(nodePath.join(plugin, 'hooks.json'))).toBe(true);
  const mine = nodePath.join(plugin, 'personal.md');
  writeFileSync(mine, 'mine');
  const blocked = await uninstallProfile(other);
  expect(blocked.state).toBe('action_required');
  expect(readFileSync(mine, 'utf8')).toBe('mine');
  rmSync(mine);
  await uninstallProfile(other);
  expect(existsSync(plugin)).toBe(false);
});

it('requires a verification report but no chat test count when a task has no test command', async () => {
  const { cwd, plugin, context, adapter } = fixture();
  await adapter.install(context);
  const ticket = nodePath.join(cwd, '.project/tickets/ABC123-example');
  mkdirSync(ticket, { recursive: true });
  writeFileSync(
    nodePath.join(ticket, 'ticket.md'),
    '---\nid: ABC123\ntype: task\nphase: done\nstatus: in_progress\n---\n',
  );
  writeFileSync(
    nodePath.join(cwd, '.project/quality-state-antigravity-example.json'),
    JSON.stringify({ activeTicket: 'ABC123' }),
  );
  const stop = () =>
    dispatchPortableHook(
      'quality.stop-continuation',
      { cwd, session_id: 'example', hook_event_name: 'Stop', continuation_active: false },
      plugin,
    );
  expect(stop()).toMatchObject({
    decision: 'continue',
    reason: expect.stringContaining('verify.md'),
  });
  writeFileSync(
    nodePath.join(ticket, 'verify.md'),
    '**Test Suite:** ⏭️ Skipped — no test suite\n**PR Scope:** ✅ Diff matches ticket scope\n',
  );
  expect(stop()).toBeUndefined();
  expect(readFileSync(nodePath.join(ticket, 'ticket.md'), 'utf8')).toMatch(/^status: done$/m);
});

it('rejects an incomplete file operation and bounds Stop follow-up in an enrolled project', () => {
  const { cwd } = fixture();
  const root = nodePath.resolve(import.meta.dirname, '../..');
  const event = { cwd, session_id: 'test', hook_event_name: 'PreToolUse' };
  const response = dispatchPortableHook(
    'quality.pre-tool',
    {
      ...event,
      tool_profile: {
        name: 'file.modify',
        input: { operations: [{ kind: 'move', from: 'source' }] },
      },
    },
    root,
  );
  expect(response).toMatchObject({ decision: 'deny', reason: 'Missing file target' });
  expect(
    dispatchPortableHook(
      'quality.stop-continuation',
      { ...event, hook_event_name: 'Stop', continuation_active: true },
      root,
    ),
  ).toBeUndefined();
});

it('distinguishes disabled, incomplete and discoverable plugins without claiming enforcement', async () => {
  const { adapter, home, context, plugin } = fixture();
  await adapter.install(context);
  const installed = {
    name: 'safeword',
    version: JSON.parse(readFileSync(nodePath.join(plugin, 'plugin.json'), 'utf8')).version,
    path: plugin,
    skills: readdirSync(nodePath.join(plugin, 'skills')),
    hooks: ['PreToolUse', 'PostToolUse', 'Stop', 'SessionStart', 'UserPromptSubmit'],
  };
  const executable = nodePath.join(home, 'agy');
  writeFileSync(
    executable,
    `#!/bin/sh\nif [ "$1" = "--version" ]; then echo ${
      releases.antigravity.version
    }; else echo "$INVENTORY"; fi\n`,
    { mode: 0o755 },
  );
  const check = async (row: object) => {
    const result = await adapter.observe({
      ...context,
      environment: { HOME: home, PATH: home, INVENTORY: JSON.stringify([row]) },
    });
    expect(result.data).toMatchObject({ protection: 'unverified' });
    return result.findings[0]?.code;
  };
  expect(await check({ ...installed, enabled: false })).toBe('ANTIGRAVITY_DISABLED');
  expect(await check({ ...installed, enabled: true, hooks: ['Stop'] })).toBe(
    'ANTIGRAVITY_INCOMPLETE',
  );
  expect(await check({ ...installed, enabled: true })).toBe('ANTIGRAVITY_UNVERIFIED');
});

it('installs into a fresh profile directly from a packaged Antigravity plugin bundle', async () => {
  const { adapter, context, plugin } = fixture();
  await adapter.install(context);
  const targetHome = mkdtempSync(nodePath.join(tmpdir(), 'safeword-antigravity-target-'));
  homes.push(targetHome);
  const targetProject = nodePath.join(targetHome, 'app');
  mkdirSync(targetProject, { recursive: true });
  writeFileSync(
    nodePath.join(targetProject, 'package.json'),
    JSON.stringify({ name: 'harbor-app', private: true }),
  );
  spawnSync('git', ['init', '-q', targetProject], { encoding: 'utf8' });
  const installed = spawnSync(
    'bun',
    [
      '--no-env-file',
      nodePath.join(plugin, 'runtime/cli.js'),
      'install',
      '--agents=antigravity',
      '--no-input',
      '--offline',
      '--json',
    ],
    {
      cwd: targetProject,
      encoding: 'utf8',
      env: { ...process.env, HOME: targetHome, SAFEWORD_NO_AUTO_UPGRADE: '1' },
    },
  );
  expect(installed.status, installed.stderr || installed.stdout).toBe(0);
  const targetPlugin = nodePath.join(targetHome, '.gemini/config/plugins/safeword');
  expect(existsSync(nodePath.join(targetPlugin, 'plugin.json'))).toBe(true);
  expect(existsSync(nodePath.join(targetPlugin, 'runtime/cli.js'))).toBe(true);
  const configText = readFileSync(nodePath.join(targetProject, '.safeword/config.json'), 'utf8');
  expect(JSON.parse(configText)).toMatchObject({ installAgents: 'antigravity' });
});

it('checks each delivered planning reference and refuses a changed copy', async () => {
  const { adapter, context, cwd, plugin } = fixture();
  await adapter.install(context);
  const ticket = nodePath.join(cwd, '.project/tickets/fixture');
  mkdirSync(ticket, { recursive: true });
  writeFileSync(nodePath.join(ticket, 'ticket.md'), '# Fixture');
  const check = (phase: string) => {
    const result = spawnSync(
      'bun',
      [
        '--no-env-file',
        nodePath.join(plugin, 'runtime/cli.js'),
        'ticket',
        'planning-contract-check',
        'fixture',
        phase,
        '--json',
      ],
      {
        cwd,
        encoding: 'utf8',
        env: { ...context.environment, SAFEWORD_AGENT_RUNTIME: 'antigravity' },
      },
    );
    return JSON.parse(result.stdout);
  };
  for (const phase of ['product-plan', 'plan-implementation', 'plan-execution'])
    expect(check(phase)).toMatchObject({ state: 'healthy', data: { planning_phase: phase } });
  const reference = nodePath.join(plugin, 'skills/bdd/references/PLAN_EXECUTION.md');
  writeFileSync(reference, `${readFileSync(reference, 'utf8')}\nchanged\n`);
  expect(check('plan-execution')).toMatchObject({
    state: 'action_required',
    findings: [expect.objectContaining({ code: 'canonical_contract_copy_mismatch' })],
  });
});

it('accepts patch and minor Antigravity CLI updates at or above the minimum version', async () => {
  const { adapter, home, context, plugin } = fixture();
  await adapter.install(context);
  const installed = {
    name: 'safeword',
    version: JSON.parse(readFileSync(nodePath.join(plugin, 'plugin.json'), 'utf8')).version,
    path: plugin,
    skills: readdirSync(nodePath.join(plugin, 'skills')),
    hooks: ['PreToolUse', 'PostToolUse', 'Stop', 'SessionStart', 'UserPromptSubmit'],
    enabled: true,
  };
  const executable = nodePath.join(home, 'agy');
  writeFileSync(
    executable,
    '#!/bin/sh\nif [ "$1" = "--version" ]; then echo "$AGY_VERSION"; else echo "$INVENTORY"; fi\n',
    { mode: 0o755 },
  );
  const checkVersion = async (observed: string) => {
    const result = await adapter.observe({
      ...context,
      environment: {
        HOME: home,
        PATH: home,
        AGY_VERSION: observed,
        INVENTORY: JSON.stringify([installed]),
      },
    });
    return result.findings[0]?.code;
  };
  expect(await checkVersion(releases.antigravity.version)).toBe('ANTIGRAVITY_UNVERIFIED');
  expect(await checkVersion('1.6.4')).toBe('ANTIGRAVITY_UNVERIFIED');
  expect(await checkVersion('v1.6.4')).toBe('ANTIGRAVITY_UNVERIFIED');
  expect(await checkVersion('agy 1.7.0')).toBe('ANTIGRAVITY_UNVERIFIED');
  expect(await checkVersion('Antigravity 1.7.0 (darwin-arm64)')).toBe('ANTIGRAVITY_UNVERIFIED');
  expect(await checkVersion('1.6.0')).toBe('ANTIGRAVITY_VERSION');
  expect(await checkVersion('1.6.1-beta.1')).toBe('ANTIGRAVITY_VERSION');
  expect(await checkVersion('1.6.4 extra')).toBe('ANTIGRAVITY_VERSION');
});

it('surfaces an enrollment hint inside Antigravity without nagging unrelated repos', async () => {
  const { adapter, context, cwd, plugin } = fixture();
  const antigravityEnvironment = { ...context.environment, SAFEWORD_AGENT_RUNTIME: 'antigravity' };
  const outsideEnvironment = { ...context.environment, SAFEWORD_AGENT_RUNTIME: '' };
  const notInstalled = await adapter.observe(context);
  expect(notInstalled.findings[0]?.code).toBe('ANTIGRAVITY_NOT_INSTALLED');
  expect(observeAntigravityEnrollmentHint(cwd, antigravityEnvironment)).toBeUndefined();

  await adapter.install(context);
  writeFileSync(
    nodePath.join(cwd, '.safeword/config.json'),
    JSON.stringify({ installAgents: 'claude,codex' }),
  );
  const explicit = await adapter.observe(context);
  expect(explicit.state).toBe('action_required');
  expect(explicit.findings[0]?.code).toBe('ANTIGRAVITY_PROJECT_NOT_SELECTED');
  expect(explicit.nextActions).toContainEqual(
    expect.objectContaining({ command: 'safeword install --agents=claude,codex,antigravity' }),
  );

  const outsideStatus = await observeStatus(cwd, ['claude', 'codex'], outsideEnvironment, true);
  expect(outsideStatus.findings.map(finding => finding.code)).not.toContain(
    'ANTIGRAVITY_PROJECT_NOT_SELECTED',
  );

  const insideStatus = await observeStatus(cwd, ['claude', 'codex'], antigravityEnvironment, true);
  expect(insideStatus.findings).toContainEqual(
    expect.objectContaining({
      code: 'ANTIGRAVITY_PROJECT_NOT_SELECTED',
      severity: 'info',
      message: expect.stringContaining('safeword install --agents=claude,codex,antigravity'),
    }),
  );

  const sessionStart = (installAgents: string) => {
    writeFileSync(nodePath.join(cwd, '.safeword/config.json'), JSON.stringify({ installAgents }));
    return dispatchPortableHook(
      'session.standing-context',
      { cwd, session_id: 'hint', hook_event_name: 'SessionStart' },
      plugin,
    );
  };
  expect(sessionStart('claude,codex')?.additional_context).toContain(
    'safeword install --agents=claude,codex,antigravity',
  );
  expect(sessionStart('none')).toBeUndefined();
  expect(observeAntigravityEnrollmentHint(cwd, antigravityEnvironment)).toBeUndefined();

  writeFileSync(
    nodePath.join(cwd, '.safeword/config.json'),
    JSON.stringify({ installAgents: 'claude,codex,antigravity' }),
  );
  expect(observeAntigravityEnrollmentHint(cwd, antigravityEnvironment)).toBeUndefined();
});

it('finds bun under ~/.bun/bin or mise shims when launched with a minimal macOS GUI PATH', async () => {
  const { adapter, context, cwd, plugin } = fixture();
  await adapter.install(context);
  const manifest = JSON.parse(readFileSync(nodePath.join(plugin, 'hooks.json'), 'utf8'));
  const [guard] = manifest.hooks.PreToolUse as { command: string; args: string[] }[];
  if (!guard) throw new Error('Missing PreToolUse hook');
  const realBun = spawnSync('which', ['bun'], { encoding: 'utf8' }).stdout.trim();
  expect(realBun.length).toBeGreaterThan(0);

  for (const relativeDirectory of ['.bun/bin', '.local/share/mise/shims']) {
    const isolatedHome = mkdtempSync(nodePath.join(tmpdir(), 'safeword-agy-gui-'));
    homes.push(isolatedHome);
    const marker = nodePath.join(isolatedHome, 'bun-invoked');
    const bunDirectory = nodePath.join(isolatedHome, relativeDirectory);
    mkdirSync(bunDirectory, { recursive: true });
    writeFileSync(
      nodePath.join(bunDirectory, 'bun'),
      `#!/bin/sh\n: > "${marker}"\nexec "${realBun}" "$@"\n`,
      { mode: 0o755 },
    );
    const result = spawnSync(guard.command, guard.args, {
      cwd: plugin,
      env: { HOME: isolatedHome, PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
      encoding: 'utf8',
      input: JSON.stringify({
        hook_event_name: 'PreToolUse',
        cwd,
        session_id: 'gui-path',
        tool_name: 'run_command',
        tool_input: { CommandLine: 'killall node' },
      }),
    });
    expect(result.status, `${relativeDirectory}: ${result.stderr}`).toBe(0);
    expect(existsSync(marker)).toBe(true);
    expect(JSON.parse(result.stdout)).toMatchObject({
      decision: 'deny',
      reason: expect.stringContaining('Broad process kill blocked'),
    });
  }
});

it('checks current native file writes and edits against the shared task scope', () => {
  const { cwd } = fixture();
  const ticket = nodePath.join(cwd, '.project/tickets/ABC123-native');
  mkdirSync(ticket, { recursive: true });
  const file = nodePath.join(ticket, 'ticket.md');
  const writeScope = (scope: string) => {
    writeFileSync(file, `---\ntype: task\nphase: define-behavior\n${scope}---\n# Native\n`);
  };
  const target = nodePath.join(ticket, 'test-definitions.md');
  const check = (name: string, input: Record<string, string>) =>
    dispatchPortableHook(
      'quality.pre-tool',
      {
        cwd,
        session_id: 'scope',
        hook_event_name: 'PreToolUse',
        tool_name: name,
        tool_input: input,
      },
      nodePath.resolve(import.meta.dirname, '../..'),
    );
  writeScope('');
  const denial = {
    decision: 'deny',
    reason: expect.stringMatching(/scope.*out_of_scope.*done_when/u),
  };
  expect(check('write_file', { Path: target, Content: 'new' })).toMatchObject(denial);
  expect(check('edit_file', { Path: target, Target: 'old', Replacement: 'new' })).toMatchObject(
    denial,
  );
  writeScope('scope: [Write]\nout_of_scope: [Other work]\ndone_when: [Sentinel exists]\n');
  expect(check('write_file', { Path: target, Content: 'new' })).toBeUndefined();
});

it('presents antigravity reduced continuations as reduced coverage and rejects degraded non-headless claims', () => {
  const render = (author: string, reviewer: string, independence: string) =>
    reviewResultLines(
      createResult({
        state: 'healthy',
        data: {
          command: 'review run',
          status: 'approved',
          author_agent: author,
          actual_reviewer: reviewer,
          independence,
          reviewer_output: { reviewer_agent: reviewer, verdict: 'approve' },
        },
      }),
      {},
    )?.[0];

  expect(render('antigravity', 'antigravity', 'reduced')).toBe(
    'Review complete — reduced coverage.',
  );
  expect(render('antigravity', 'antigravity', 'degraded')).toBe('Review incomplete.');
  expect(render('cursor', 'cursor', 'degraded')).toBe('Review incomplete.');
});
