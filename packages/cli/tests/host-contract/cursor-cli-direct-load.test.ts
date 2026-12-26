import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { expect, it, onTestFinished } from 'vitest';

import { cursorPluginBindings } from '../../src/cursor-plugin/bindings.js';
import {
  enrollCursorCli,
  hasCurrentCursorCliSession,
} from '../../src/lifecycle/cursor-cli-enrollment.js';
import targets from '../../src/lifecycle/host-releases.json';
import { CURSOR_CLI_PROFILE_LAYOUT, CURSOR_PLUGIN_LAYOUT } from '../../src/schema.js';

function workspace(root: string, name: string) {
  const project = nodePath.join(root, name);
  mkdirSync(nodePath.join(project, '.safeword'), { recursive: true });
  writeFileSync(nodePath.join(project, '.safeword/SAFEWORD.md'), 'Fixture handbook');
  writeFileSync(
    nodePath.join(project, '.safeword/config.json'),
    JSON.stringify({ installAgents: 'claude,grok-build', autoUpgrade: false }),
  );
  return project;
}

function fixture() {
  const root = mkdtempSync(nodePath.join(tmpdir(), 'cursor-cli-direct-load-'));
  onTestFinished(() => {
    rmSync(root, { recursive: true, force: true });
  });
  const project = workspace(root, 'project');
  const pkg = nodePath.join(root, 'plugin');
  const generated = spawnSync(
    'bun',
    ['scripts/generate-cursor-plugin.ts', '--grok-cli', '--output', pkg],
    {
      cwd: nodePath.resolve(import.meta.dirname, '../..'),
      encoding: 'utf8',
    },
  );
  expect(generated.status, generated.stderr).toBe(0);
  const manifestPath = nodePath.join(pkg, CURSOR_PLUGIN_LAYOUT.hooks);
  const manifest = readFileSync(manifestPath, 'utf8');
  type Group = { matcher?: string; hooks: { command: string; failClosed?: boolean }[] };
  const hooks = JSON.parse(manifest).hooks as Record<string, Group[]>;
  const shellHandlers = (hooks.PreToolUse ?? [])
    .filter(group => group.matcher?.split('|').includes('run_terminal_command'))
    .flatMap(group => group.hooks);
  expect(shellHandlers).toHaveLength(1);
  expect(shellHandlers[0]?.failClosed).toBe(true);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: root,
    XDG_CONFIG_HOME: nodePath.join(root, 'config'),
  };
  delete env.GROK_HOME;
  env.SAFEWORD_GROK_LAUNCH_VERSION = targets.cursorCli.version;
  function deliver(
    event: 'SessionStart' | 'PreToolUse',
    cwd: string,
    shell?: string,
    expectedStatus = 0,
    replacement?: { plugin: string; session: string },
  ) {
    const { plugin, session } = replacement ?? { plugin: pkg, session: 'fixture-session' };
    const handlers =
      event === 'SessionStart'
        ? (hooks.SessionStart ?? []).flatMap(group => group.hooks)
        : shellHandlers;
    expect(handlers.length).toBeGreaterThan(0);
    const contexts: string[] = [];
    for (const { command } of handlers) {
      const result = spawnSync('/bin/sh', ['-c', command], {
        cwd,
        env: {
          ...env,
          GROK_PLUGIN_ROOT: plugin,
          GROK_WORKSPACE_ROOT: cwd,
          GROK_SESSION_ID: session,
        },
        encoding: 'utf8',
        input: JSON.stringify({
          hook_event_name: event,
          cwd,
          session_id: session,
          ...(shell !== undefined && {
            tool_name: 'run_terminal_command',
            tool_input: { command: shell },
          }),
        }),
      });
      expect(result.status, result.stderr).toBe(expectedStatus);
      if (expectedStatus !== 0) break;
      if (event === 'PreToolUse') return JSON.parse(result.stdout);
      contexts.push(result.stdout);
    }
    return { contexts };
  }
  return { root, project, pkg, manifestPath, manifest, env, deliver };
}

it('Grok startup reports a minor release without upgrading, staging or committing', () => {
  const { root, project, env, deliver } = fixture();
  delete env.CI;
  delete env.SAFEWORD_NO_AUTO_UPGRADE;
  env.XDG_CACHE_HOME = nodePath.join(root, 'cache');
  const cache = nodePath.join(env.XDG_CACHE_HOME, 'safeword');
  mkdirSync(cache, { recursive: true });
  writeFileSync(
    nodePath.join(cache, 'update.json'),
    JSON.stringify({ latestVersion: '1.1.0', checkedAt: Date.now(), publishedAt: 1 }),
  );
  writeFileSync(nodePath.join(project, '.safeword/version'), '1.0.0');
  writeFileSync(
    nodePath.join(project, '.safeword/config.json'),
    JSON.stringify({ installAgents: 'grok-build', autoUpgrade: true }),
  );
  function git(...args: string[]) {
    const result = spawnSync('git', args, { cwd: project, env, encoding: 'utf8' });
    expect(result.status, result.stderr).toBe(0);
    return result.stdout.trim();
  }
  git('init');
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.org', 'commit', '-m', 'initial');
  const head = git('rev-parse', 'HEAD');
  const { contexts } = deliver('SessionStart', project);
  expect(contexts.filter(Boolean).map((output: string) => JSON.parse(output))).toContainEqual({
    hookSpecificOutput: {
      hookEventName: 'SessionStart',
      additionalContext: expect.stringContaining('v1.1.0 available'),
    },
  });
  expect(
    deliver('SessionStart', project, undefined, 0, {
      plugin: nodePath.join(root, 'plugin'),
      session: 'second',
    }).contexts.join(' '),
  ).not.toContain('v1.1.0 available');
  expect(git('rev-parse', 'HEAD')).toBe(head);
  expect(git('status', '--porcelain')).toBe('');
});

it('checks the resulting ticket for partial edits and full Grok writes', () => {
  const { project, pkg, env, manifest } = fixture();
  const path = '.project/tickets/ABC123-sample/ticket.md';
  const file = nodePath.join(project, path);
  mkdirSync(nodePath.dirname(file), { recursive: true });
  const ticket = '---\nid: ABC123\ntype: task\nstatus: in_progress\n---\n\nNote\n';
  writeFileSync(file, ticket);
  function edit(tool: string, change: Record<string, string | boolean>) {
    const groups = JSON.parse(manifest).hooks.PreToolUse;
    const group = groups.find((entry: { matcher: string }) =>
      entry.matcher.split('|').includes(tool),
    );
    expect(group).toBeDefined();
    const result = spawnSync('/bin/sh', ['-c', group.hooks[0].command], {
      cwd: project,
      env: { ...env, GROK_PLUGIN_ROOT: pkg },
      encoding: 'utf8',
      input: JSON.stringify({
        hook_event_name: 'PreToolUse',
        session_id: 'ticket-edit',
        cwd: project,
        tool_name: tool,
        tool_input: change,
      }),
    });
    expect(result.status, result.stderr).toBe(0);
    return JSON.parse(result.stdout);
  }
  const blocked = {
    hookSpecificOutput: {
      permissionDecision: 'deny',
      permissionDecisionReason: expect.stringContaining('verify.md'),
    },
  };
  expect(
    edit('search_replace', { file_path: path, old_string: 'in_progress', new_string: 'done' }),
  ).toMatchObject(blocked);
  expect(edit('StrReplace', { path, old_string: 'Note', new_string: 'Next' })).toEqual({});
  expect(
    edit('Edit', {
      file_path: path,
      old_string: 'in_progress',
      new_string: 'done',
      replace_all: true,
    }),
  ).toMatchObject(blocked);
  expect(edit('hashline_edit', { path })).toMatchObject({
    hookSpecificOutput: { permissionDecision: 'deny' },
  });
  expect(edit('StrReplace', { path, old_string: '---', new_string: 'done' })).toMatchObject({
    hookSpecificOutput: {
      permissionDecision: 'deny',
      permissionDecisionReason: expect.stringContaining('complete ticket'),
    },
  });
  expect(edit('write', { path, contents: ticket.replace('in_progress', 'done') })).toMatchObject(
    blocked,
  );
  const ledger = '.project/tickets/ABC123-sample/test-definitions.md';
  writeFileSync(nodePath.join(project, ledger), '### Scenario: Sample\n\n- [ ] RED\n');
  expect(edit('StrReplace', { path: ledger, old_string: 'Sample', new_string: 'Updated' })).toEqual(
    {},
  );
  expect(
    edit('search_replace', { file_path: ledger, old_string: '- [ ] RED', new_string: '- [x] RED' }),
  ).toMatchObject({
    hookSpecificOutput: {
      permissionDecision: 'deny',
      permissionDecisionReason: expect.stringContaining('without an annotation'),
    },
  });
});

function traceShellGuard(root: string, pkg: string) {
  const log = nodePath.join(root, 'handler-calls');
  const handler = nodePath.join(
    pkg,
    CURSOR_PLUGIN_LAYOUT.templates,
    'hooks/cursor/before-shell-execution.ts',
  );
  // Instrument the generated test copy without substituting its policy or dispatcher.
  const source = readFileSync(handler, 'utf8');
  const insertion = source.startsWith('#!') ? source.indexOf('\n') + 1 : 0;
  const trace = `import {appendFileSync as traceEntry} from 'node:fs'; traceEntry(${JSON.stringify(log)}, process.cwd() + '\\n');\n`;
  writeFileSync(handler, source.slice(0, insertion) + trace + source.slice(insertion));
  return log;
}

const protectedWrite = 'printf example > .project/tickets/example/ticket.md';

const expectedDenial = {
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    permissionDecision: 'deny',
    permissionDecisionReason: expect.stringContaining(
      "Shell commands can't change .project/tickets/example/ticket.md (output redirection)",
    ),
  },
};

it('preserves the installed direct-load shell guard when the profile setting is absent', () => {
  const { project, deliver } = fixture();
  expect(deliver('PreToolUse', project, protectedWrite)).toEqual(expectedDenial);
  expect(deliver('PreToolUse', project, 'printf example')).toEqual({});
  deliver('PreToolUse', project, '', 1);
});

it('enrollment preserves one call to the shared handler per delivered shell event', () => {
  const { root, project, pkg, manifestPath, manifest, env, deliver } = fixture();
  const profile = nodePath.join(root, 'profile');
  mkdirSync(profile);
  env.GROK_HOME = profile;
  const log = traceShellGuard(root, pkg);
  const sibling = workspace(root, 'sibling');
  const shell = (cwd: string) => {
    expect(deliver('PreToolUse', cwd, protectedWrite)).toEqual(expectedDenial);
  };
  shell(project);
  enrollCursorCli(profile, project, pkg);
  deliver('SessionStart', project);
  expect(hasCurrentCursorCliSession(profile, project, pkg, 'fixture-session')).toBe(true);
  shell(project);
  deliver('SessionStart', sibling);
  expect(hasCurrentCursorCliSession(profile, sibling, pkg, 'fixture-session')).toBe(false);
  shell(sibling);
  for (const installAgents of ['claude', 'cursor', 'cursor,grok-build']) {
    writeFileSync(
      nodePath.join(sibling, '.safeword/config.json'),
      JSON.stringify({ installAgents }),
    );
    expect(deliver('PreToolUse', sibling, protectedWrite)).toEqual({});
  }
  writeFileSync(nodePath.join(project, '.safeword/config.json'), '{');
  expect(deliver('PreToolUse', project, protectedWrite).hookSpecificOutput).toMatchObject({
    permissionDecision: 'deny',
    permissionDecisionReason: expect.stringContaining('Restore'),
  });
  expect(readFileSync(manifestPath, 'utf8')).toBe(manifest);
  expect(
    readFileSync(log, 'utf8')
      .trimEnd()
      .split('\n')
      .map(cwd => nodePath.basename(cwd)),
  ).toEqual(['project', 'project', 'sibling']);
});

it('keeps one working shell guard after the installed startup handler fails', () => {
  const { root, project, pkg, env, deliver } = fixture();
  const profile = nodePath.join(root, 'profile');
  mkdirSync(profile);
  env.GROK_HOME = profile;
  const primary = cursorPluginBindings().find(binding => binding.event === 'sessionStart');
  if (!primary) throw new Error('Expected a primary startup handler');
  writeFileSync(
    nodePath.join(pkg, CURSOR_PLUGIN_LAYOUT.templates, 'hooks', primary.path),
    'process.exit(7);',
  );
  const log = traceShellGuard(root, pkg);
  enrollCursorCli(profile, project, pkg);
  deliver('SessionStart', project, undefined, 7);
  expect(hasCurrentCursorCliSession(profile, project, pkg, 'fixture-session')).toBe(false);
  expect(deliver('PreToolUse', project, protectedWrite)).toEqual(expectedDenial);
  expect(readFileSync(log, 'utf8').trim().split('\n')).toEqual([realpathSync(project)]);
});

it('runs the registered shell commands once after replacement enrollment', () => {
  const { root, project, pkg, env, deliver } = fixture();
  const profile = nodePath.join(root, 'profile');
  const replacement = nodePath.join(root, 'replacement');
  mkdirSync(profile);
  env.GROK_HOME = profile;
  const log = traceShellGuard(root, pkg);
  cpSync(pkg, replacement, { recursive: true });
  enrollCursorCli(profile, project, pkg);
  deliver('SessionStart', project);
  expect(hasCurrentCursorCliSession(profile, project, pkg, 'fixture-session')).toBe(true);
  enrollCursorCli(profile, project, replacement);
  expect(hasCurrentCursorCliSession(profile, project, pkg, 'fixture-session')).toBe(false);

  const session = 'replacement-session';
  deliver('SessionStart', project, undefined, 0, { plugin: replacement, session });
  expect(hasCurrentCursorCliSession(profile, project, replacement, 'replacement-session')).toBe(
    true,
  );
  expect(deliver('PreToolUse', project, protectedWrite, 0, { plugin: pkg, session })).toEqual(
    expectedDenial,
  );
  expect(deliver('PreToolUse', project, 'printf allowed', 0, { plugin: pkg, session })).toEqual({});
  expect(readFileSync(log, 'utf8').trim().split('\n')).toEqual([
    realpathSync(project),
    realpathSync(project),
  ]);
  const files = readdirSync(profile, { recursive: true, withFileTypes: true }).filter(
    entry => !entry.isDirectory(),
  );
  const digest = (value: string) => createHash('sha256').update(value).digest('hex');
  const checkout = digest(realpathSync(project));
  const activation = nodePath.join(CURSOR_CLI_PROFILE_LAYOUT.activations, checkout);
  const paths = files
    .map(entry => nodePath.relative(profile, nodePath.join(entry.parentPath, entry.name)))
    .toSorted((a, b) => a.localeCompare(b));
  expect(paths).toEqual(
    [
      nodePath.join(activation, `${digest('fixture-session')}.json`),
      nodePath.join(activation, `${digest('replacement-session')}.json`),
      nodePath.join(CURSOR_CLI_PROFILE_LAYOUT.enrollments, `${checkout}.json`),
    ].toSorted((a, b) => a.localeCompare(b)),
  );
});

it('keeps the guard without reviving a stale session when the original package returns', () => {
  const { root, project, pkg, env, deliver } = fixture();
  const profile = nodePath.join(root, 'profile');
  const replacement = nodePath.join(root, 'replacement');
  mkdirSync(profile);
  env.GROK_HOME = profile;
  const log = traceShellGuard(root, pkg);
  cpSync(pkg, replacement, { recursive: true });
  const initial = enrollCursorCli(profile, project, pkg);
  deliver('SessionStart', project);
  const current = () => hasCurrentCursorCliSession(profile, project, pkg, 'fixture-session');
  expect(current()).toBe(true);
  enrollCursorCli(profile, project, replacement);
  expect(enrollCursorCli(profile, project, pkg)).not.toBe(initial);
  expect(current()).toBe(false);
  expect(deliver('PreToolUse', project, protectedWrite)).toEqual(expectedDenial);
  expect(current()).toBe(false);
  expect(readFileSync(log, 'utf8')).toBe(`${realpathSync(project)}\n`);
});
