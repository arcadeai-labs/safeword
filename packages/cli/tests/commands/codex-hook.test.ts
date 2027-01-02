import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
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

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CODEX_PLUGIN_HOOK_EVENTS,
  codexProofPath,
  observeCodexHookProof,
  observeCodexSessionProof,
  writeCodexActivationMarker,
} from '../../src/codex-plugin/profile-proof.js';
import {
  normalizeNamespaceRootLabel,
  packagedNamespaceRootLabel,
} from '../../src/commands/codex-hook.js';

describe('packagedNamespaceRootLabel', () => {
  const directories: string[] = [];
  const CLI_PATH = nodePath.resolve(import.meta.dirname, '../../dist/cli.js');

  function runCodexHook(
    projectDirectory: string,
    event: string,
    input: object | string,
    env?: NodeJS.ProcessEnv,
    pluginHook = false,
  ) {
    const isolatedCodexHome =
      env?.CODEX_HOME ?? mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-profile-'));
    if (env?.CODEX_HOME === undefined) directories.push(isolatedCodexHome);
    const payload =
      pluginHook && typeof input !== 'string' ? { cwd: projectDirectory, ...input } : input;
    return spawnSync(
      process.execPath,
      [CLI_PATH, 'hook', 'codex', event, ...(pluginHook ? ['--plugin-hook'] : [])],
      {
        cwd: projectDirectory,
        input: typeof payload === 'string' ? payload : JSON.stringify(payload),
        encoding: 'utf8',
        env: { ...process.env, CODEX_HOME: isolatedCodexHome, ...env },
      },
    );
  }

  function createLocalBiomeFixture(projectDirectory: string, relativeFile = 'source.ts') {
    markSafewordProject(projectDirectory);
    const sourceFile = nodePath.join(projectDirectory, relativeFile);
    const executable = nodePath.join(projectDirectory, 'node_modules', '.bin', 'biome');
    const log = nodePath.join(projectDirectory, 'biome.log');
    mkdirSync(nodePath.dirname(executable), { recursive: true });
    mkdirSync(nodePath.dirname(sourceFile), { recursive: true });
    writeFileSync(nodePath.join(projectDirectory, 'biome.json'), '{}\n');
    writeFileSync(
      sourceFile,
      'import { pending } from "./pending";\nexport const source={ x:1 };\n',
    );
    writeFileSync(executable, `#!/bin/sh\necho "$*" >> ${JSON.stringify(log)}\n`);
    chmodSync(executable, 0o755);
    return { sourceFile, log };
  }

  function createPackagedCliFixture() {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-'));
    const packageDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-stale-package-'));
    directories.push(projectDirectory, packageDirectory);
    markSafewordProject(projectDirectory);
    cpSync(
      nodePath.resolve(import.meta.dirname, '../../templates'),
      nodePath.join(packageDirectory, 'templates'),
      {
        recursive: true,
      },
    );
    cpSync(
      nodePath.resolve(import.meta.dirname, '../../dist'),
      nodePath.join(packageDirectory, 'dist'),
      { recursive: true },
    );
    cpSync(
      nodePath.resolve(import.meta.dirname, '../../package.json'),
      nodePath.join(packageDirectory, 'package.json'),
    );
    // dist retains external imports; use the already installed closure, never Bun auto-install.
    symlinkSync(
      nodePath.resolve(import.meta.dirname, '../../node_modules'),
      nodePath.join(packageDirectory, 'node_modules'),
      'dir',
    );
    return { packageDirectory, projectDirectory };
  }

  async function waitForHookSnapshot(processId: number): Promise<void> {
    const snapshotPrefix = `safeword-codex-hook-snapshot-${processId}-`;
    await vi.waitFor(
      () => {
        expect(
          readdirSync(tmpdir()).some(
            entry =>
              entry.startsWith(snapshotPrefix) &&
              existsSync(nodePath.join(tmpdir(), entry, 'hooks')),
          ),
        ).toBe(true);
      },
      { interval: 10, timeout: 5000 },
    );
  }

  async function runHookWhilePackageIsReplaced(command: string) {
    const { packageDirectory, projectDirectory } = createPackagedCliFixture();
    const child = spawn(
      'bun',
      [nodePath.join(packageDirectory, 'dist/cli.js'), 'hook', 'codex', 'pre-tool-use'],
      { cwd: projectDirectory, stdio: ['pipe', 'pipe', 'pipe'] },
    );
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => (stdout += String(chunk)));
    child.stderr.on('data', chunk => (stderr += String(chunk)));

    if (child.pid === undefined) throw new Error('Packaged hook process did not start');
    await waitForHookSnapshot(child.pid);
    rmSync(nodePath.join(packageDirectory, 'templates'), { recursive: true, force: true });
    child.stdin.end(
      JSON.stringify({
        session_id: 'stale-package-session',
        tool_name: 'Bash',
        tool_input: { command },
      }),
    );
    const status = await new Promise<number | null>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    return { status, stderr, stdout };
  }

  function initializeCommittedProject(projectDirectory: string) {
    const run = (command: string, args: string[]) =>
      spawnSync(command, args, { cwd: projectDirectory, encoding: 'utf8' });
    expect(run('git', ['init', '-q']).status).toBe(0);
    expect(run('git', ['config', 'user.email', 'test@example.com']).status).toBe(0);
    expect(run('git', ['config', 'user.name', 'Test User']).status).toBe(0);
    writeFileSync(nodePath.join(projectDirectory, 'README.md'), '# fixture\n');
    expect(run('git', ['add', 'README.md']).status).toBe(0);
    expect(run('git', ['commit', '-qm', 'initial']).status).toBe(0);
  }

  function markSafewordProject(projectDirectory: string, config?: object) {
    const safewordDirectory = nodePath.join(projectDirectory, '.safeword');
    mkdirSync(safewordDirectory, { recursive: true });
    writeFileSync(nodePath.join(safewordDirectory, 'SAFEWORD.md'), '# enrolled\n');
    if (config !== undefined) {
      writeFileSync(nodePath.join(safewordDirectory, 'config.json'), JSON.stringify(config));
    }
  }

  function rootEntries(projectDirectory: string): string[] {
    return readdirSync(projectDirectory).toSorted((left, right) => left.localeCompare(right));
  }

  function expectBiomeChecked(log: string, operand: string) {
    expect(readFileSync(log, 'utf8').trim().split('\n')).toEqual([`check -- ${operand}`]);
  }

  afterEach(() => {
    vi.unstubAllEnvs();
    for (const directory of directories) {
      rmSync(directory, { recursive: true, force: true });
    }
    directories.length = 0;
  });

  it('denies native tool use when neither the payload nor the host identifies a project', () => {
    const pluginDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-native-no-project-'));
    directories.push(pluginDirectory);
    const env: NodeJS.ProcessEnv = { ...process.env, CLAUDE_PROJECT_DIR: undefined };
    const result = runCodexHook(
      pluginDirectory,
      'pre-tool-use',
      JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'pkill node' } }),
      env,
      true,
    );
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Native hook input is missing its project directory');
  });

  it('routes native hooks from the plugin directory to the host payload project', () => {
    const { packageDirectory, projectDirectory } = createPackagedCliFixture();
    const codexHome = mkdtempSync(nodePath.join(tmpdir(), 'safeword-native-profile-'));
    directories.push(codexHome);
    const env: NodeJS.ProcessEnv = { ...process.env, CODEX_HOME: codexHome };
    delete env.CLAUDE_PROJECT_DIR;
    const result = spawnSync(
      process.execPath,
      [
        nodePath.join(packageDirectory, 'dist/cli.js'),
        'hook',
        'codex',
        'pre-tool-use',
        '--plugin-hook',
      ],
      {
        cwd: packageDirectory,
        env,
        input: JSON.stringify({
          cwd: projectDirectory,
          tool_name: 'Bash',
          tool_input: { command: 'pkill node' },
        }),
        encoding: 'utf8',
      },
    );
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      hookSpecificOutput: {
        permissionDecision: 'deny',
        permissionDecisionReason: expect.stringContaining('Broad process kill blocked'),
      },
    });
  });

  // Codex runs native hooks from the plugin directory, so only the payload names the project (#139).
  it.each([
    {
      action: 'closing a feature with no scenarios',
      git: true,
      phase: 'verify',
      patch: [
        '*** Update File: .project/tickets/FEAT01-demo/ticket.md',
        '@@',
        '-phase: verify',
        '-status: in_progress',
        '+phase: done',
        '+status: done',
      ],
      reason: 'Feature done requires test-definitions.md',
    },
    {
      action: 'writing code outside a Git project',
      git: false,
      phase: 'implement',
      patch: ['*** Add File: src/app.ts', '+export {};'],
      reason: 'requires test-definitions.md before writing application code',
    },
  ])('denies $action from the plugin directory', ({ git, phase, patch, reason }) => {
    const pluginDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-native-plugin-'));
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-native-project-'));
    directories.push(pluginDirectory, projectDirectory);
    if (git) initializeCommittedProject(projectDirectory);
    // Turn off phase review so that only the rule under test can deny the edit.
    markSafewordProject(projectDirectory, { reviewGate: false });
    const ticketDirectory = nodePath.join(projectDirectory, '.project/tickets/FEAT01-demo');
    mkdirSync(ticketDirectory, { recursive: true });
    writeFileSync(
      nodePath.join(ticketDirectory, 'ticket.md'),
      `---\nid: FEAT01\ntype: feature\nphase: ${phase}\nstatus: in_progress\n---\n`,
    );
    writeFileSync(
      nodePath.join(projectDirectory, '.project/quality-state-codex-native-session.json'),
      JSON.stringify({ activeTicket: 'FEAT01' }),
    );

    const result = runCodexHook(
      pluginDirectory,
      'pre-tool-use',
      {
        cwd: projectDirectory,
        session_id: 'native-session',
        tool_name: 'apply_patch',
        tool_input: { command: ['*** Begin Patch', ...patch, '*** End Patch'].join('\n') },
      },
      { CLAUDE_PROJECT_DIR: undefined },
      true,
    );

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout, 'the forbidden edit was allowed').not.toBe('');
    expect(JSON.parse(result.stdout)).toMatchObject({
      hookSpecificOutput: {
        permissionDecision: 'deny',
        permissionDecisionReason: expect.stringContaining(reason),
      },
    });
  });

  it('does not let a packaged-hook test write proof into its runner profile', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-'));
    const runnerCodexHome = mkdtempSync(nodePath.join(tmpdir(), 'safeword-test-runner-profile-'));
    directories.push(projectDirectory, runnerCodexHome);
    markSafewordProject(projectDirectory);
    vi.stubEnv('CODEX_HOME', runnerCodexHome);

    const result = runCodexHook(
      projectDirectory,
      'pre-tool-use',
      {
        session_id: 'isolated-test-session',
        tool_name: 'Bash',
        tool_input: { command: 'echo safe' },
      },
      undefined,
      true,
    );

    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(codexProofPath({ CODEX_HOME: runnerCodexHome }, 'pre-tool-use'))).toBe(false);
  });

  it('includes a custom project root in the generated ownership module', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-'));
    directories.push(projectDirectory);
    mkdirSync(nodePath.join(projectDirectory, '.safeword'), { recursive: true });
    writeFileSync(
      nodePath.join(projectDirectory, '.safeword', 'config.json'),
      JSON.stringify({ paths: { projectRoot: 'knowledge' } }),
    );

    expect(packagedNamespaceRootLabel(projectDirectory)).toBe('knowledge');
  });

  it('does not record native hook proof for a checkout that selected only Claude', () => {
    const project = mkdtempSync(nodePath.join(tmpdir(), 'codex-not-selected-'));
    directories.push(project);
    markSafewordProject(project, { installAgents: 'claude' });
    const home = nodePath.join(project, 'profile');
    const result = runCodexHook(
      project,
      'session-start',
      { hook_event_name: 'SessionStart', session_id: 'other' },
      { CODEX_HOME: home },
      true,
    );
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe('');
    expect(existsSync(nodePath.join(home, 'safeword/hook-proof-v2'))).toBe(false);
  });

  it('keeps activation pending when plugin SessionStart runs under the installing app', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-'));
    directories.push(projectDirectory);
    markSafewordProject(projectDirectory, { installAgents: 'codex' });
    const codexHome = nodePath.join(projectDirectory, 'profile');
    const environment = { CODEX_HOME: codexHome };
    writeCodexActivationMarker(environment);

    const result = runCodexHook(
      projectDirectory,
      'session-start',
      { hook_event_name: 'SessionStart', cwd: projectDirectory },
      environment,
      true,
    );

    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(nodePath.join(codexHome, 'safeword/activation-pending-v2.json'))).toBe(true);
    const proof = JSON.parse(
      readFileSync(nodePath.join(codexHome, 'safeword/hook-proof-v2/session-start.json'), 'utf8'),
    ) as Record<string, unknown>;
    expect(proof.schema_version).toBe(2);
    expect(proof.manifest_sha256).toMatch(/^[\da-f]{64}$/u);
  });

  it('records resumed-task proof under the git root when the hook starts nested', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-root-'));
    directories.push(projectDirectory);
    markSafewordProject(projectDirectory, { installAgents: 'codex' });
    expect(spawnSync('git', ['init', projectDirectory]).status).toBe(0);
    const nested = nodePath.join(projectDirectory, 'packages', 'app');
    mkdirSync(nested, { recursive: true });
    const environment = { CODEX_HOME: nodePath.join(projectDirectory, 'profile') };

    const result = runCodexHook(
      nested,
      'session-start',
      { hook_event_name: 'SessionStart', session_id: 'task-a', source: 'resume' },
      environment,
      true,
    );

    expect(result.status, result.stderr).toBe(0);
    expect(observeCodexSessionProof(projectDirectory, 'task-a', environment).status).toBe(
      'current',
    );
  });

  it('records native hook proof only for the enrolled checkout named by the host', () => {
    const root = mkdtempSync(nodePath.join(tmpdir(), 'codex-worktree-proof-'));
    directories.push(root);
    const primary = nodePath.join(root, 'primary');
    const linked = nodePath.join(root, 'linked');
    execFileSync('git', ['init', '--quiet', primary]);
    markSafewordProject(primary);
    execFileSync('git', ['add', '.safeword/SAFEWORD.md'], { cwd: primary });
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=test@example.org',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '-qm',
        'Enroll checkout',
      ],
      { cwd: primary },
    );
    execFileSync('git', ['worktree', 'add', '--quiet', '--detach', linked], { cwd: primary });
    const environment = { CODEX_HOME: nodePath.join(root, 'profile'), CLAUDE_PROJECT_DIR: primary };

    for (const [cwd, other, session] of [
      [linked, primary, 'linked-task'],
      [primary, linked, 'primary-task'],
    ] as const) {
      const result = runCodexHook(
        primary,
        'session-start',
        {
          hook_event_name: 'SessionStart',
          cwd,
          session_id: session,
          source: 'resume',
        },
        environment,
        true,
      );
      expect(result.status, result.stderr).toBe(0);
      expect(observeCodexSessionProof(cwd, session, environment).status).toBe('current');
      expect(observeCodexSessionProof(other, session, environment).status).toBe('missing');
    }
  });

  it('degrades a non-string session id to unbound hook proof', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-input-'));
    directories.push(projectDirectory);
    markSafewordProject(projectDirectory, { installAgents: 'codex' });
    const codexHome = nodePath.join(projectDirectory, 'profile');
    const environment = { CODEX_HOME: codexHome };

    const result = runCodexHook(
      projectDirectory,
      'session-start',
      { hook_event_name: 'SessionStart', session_id: 42 },
      environment,
      true,
    );

    expect(result.status, result.stderr).toBe(0);
    const proof = JSON.parse(
      readFileSync(nodePath.join(codexHome, 'safeword/hook-proof-v2/session-start.json'), 'utf8'),
    ) as Record<string, unknown>;
    expect(proof.schema_version).toBe(2);
    expect(existsSync(nodePath.join(codexHome, 'safeword/session-proof-v1'))).toBe(false);
  });

  it('does not retire a legacy restart marker from hook proof alone', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-'));
    directories.push(projectDirectory);
    markSafewordProject(projectDirectory, { installAgents: 'codex' });
    const codexHome = nodePath.join(projectDirectory, 'profile');
    const environment = { CODEX_HOME: codexHome };
    const legacyPath = nodePath.join(codexHome, 'safeword/restart-pending-v1.json');
    const marker = writeCodexActivationMarker(environment);
    writeFileSync(
      legacyPath,
      JSON.stringify({
        schema_version: 1,
        plugin_version: marker.plugin_version,
        manifest_sha256: marker.manifest_sha256,
      }),
    );
    rmSync(nodePath.join(codexHome, 'safeword/activation-pending-v2.json'));

    const result = runCodexHook(
      projectDirectory,
      'session-start',
      { hook_event_name: 'SessionStart', cwd: projectDirectory },
      environment,
      true,
    );

    expect(result.status, result.stderr).toBe(0);
    expect(marker.plugin_version).toBeDefined();
    expect(existsSync(legacyPath)).toBe(true);
    expect(existsSync(nodePath.join(codexHome, 'safeword/hook-proof-v2/session-start.json'))).toBe(
      true,
    );
  });

  it('retires a superseded legacy marker after writing canonical activation state', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-'));
    directories.push(projectDirectory);
    const codexHome = nodePath.join(projectDirectory, 'profile');
    const environment = { CODEX_HOME: codexHome };
    const activationPath = nodePath.join(codexHome, 'safeword/activation-pending-v2.json');
    const legacyPath = nodePath.join(codexHome, 'safeword/restart-pending-v1.json');
    mkdirSync(nodePath.dirname(legacyPath), { recursive: true });
    writeFileSync(
      legacyPath,
      JSON.stringify({
        schema_version: 1,
        plugin_version: '0.70.0',
        manifest_sha256: '0'.repeat(64),
      }),
    );

    writeCodexActivationMarker(environment);

    expect(existsSync(activationPath)).toBe(true);
    expect(existsSync(legacyPath)).toBe(false);
  });

  it('records only the event executed by each packaged plugin hook', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-'));
    directories.push(projectDirectory);
    markSafewordProject(projectDirectory, { installAgents: 'codex' });
    const codexHome = nodePath.join(projectDirectory, 'profile');
    const environment = { CODEX_HOME: codexHome };

    for (const [index, event] of CODEX_PLUGIN_HOOK_EVENTS.entries()) {
      const result = runCodexHook(
        projectDirectory,
        event,
        {
          hook_event_name: event,
          session_id: 'proof-wiring-session',
          tool_name: 'Bash',
          tool_input: { command: 'pwd' },
        },
        environment,
        true,
      );

      expect(result.status, result.stderr).toBe(0);
      expect(
        readdirSync(nodePath.join(codexHome, 'safeword/hook-proof-v2')).toSorted((left, right) =>
          left.localeCompare(right),
        ),
      ).toEqual(
        CODEX_PLUGIN_HOOK_EVENTS.slice(0, index + 1)
          .map(proofEvent => `${proofEvent}.json`)
          .toSorted((left, right) => left.localeCompare(right)),
      );
    }

    expect(observeCodexHookProof(environment)).toMatchObject({
      status: 'current',
      missing_events: [],
    });
  });

  it('keeps every packaged manifest hook wired to the proof event contract', () => {
    const manifestPath = nodePath.resolve(import.meta.dirname, '../../codex-plugin/hooks.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      hooks: Record<string, { hooks: { command: string }[] }[]>;
    };
    const manifestEventNames: Record<string, string> = {
      PostToolUse: 'post-tool-use',
      PreToolUse: 'pre-tool-use',
      SessionStart: 'session-start',
      Stop: 'stop',
      UserPromptSubmit: 'user-prompt-submit',
    };

    expect(
      Object.values(manifestEventNames).toSorted((left, right) => left.localeCompare(right)),
    ).toEqual([...CODEX_PLUGIN_HOOK_EVENTS].toSorted((left, right) => left.localeCompare(right)));
    expect(
      Object.keys(manifest.hooks).toSorted((left, right) => left.localeCompare(right)),
    ).toEqual(Object.keys(manifestEventNames).toSorted((left, right) => left.localeCompare(right)));
    for (const [manifestEvent, proofEvent] of Object.entries(manifestEventNames)) {
      const commands = manifest.hooks[manifestEvent]?.flatMap(group =>
        group.hooks.map(hook => hook.command),
      );
      expect(commands).toEqual([expect.stringContaining(`hook codex ${proofEvent} --plugin-hook`)]);
    }
  });

  it('does not create plugin proof from legacy SessionStart', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-'));
    directories.push(projectDirectory);
    const codexHome = nodePath.join(projectDirectory, 'profile');

    const result = runCodexHook(
      projectDirectory,
      'session-start',
      { hook_event_name: 'SessionStart', cwd: projectDirectory },
      { CODEX_HOME: codexHome, SAFEWORD_NO_AUTO_UPGRADE: '1' },
    );

    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(nodePath.join(codexHome, 'safeword/hook-proof-v2/session-start.json'))).toBe(
      false,
    );
  });

  it('normalizes Windows custom roots for Git-owned path matching', () => {
    expect(normalizeNamespaceRootLabel(String.raw`knowledge\docs`)).toBe('knowledge/docs');
  });

  it('does not auto-upgrade a custom namespace through SessionStart', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-'));
    directories.push(projectDirectory);
    const run = (command: string, args: string[]) =>
      spawnSync(command, args, { cwd: projectDirectory, encoding: 'utf8' });
    expect(run('git', ['init', '-q']).status).toBe(0);
    expect(run('git', ['config', 'user.email', 'test@example.com']).status).toBe(0);
    expect(run('git', ['config', 'user.name', 'Test User']).status).toBe(0);
    writeFileSync(nodePath.join(projectDirectory, 'README.md'), '# fixture\n');
    expect(run('git', ['add', 'README.md']).status).toBe(0);
    expect(run('git', ['commit', '-qm', 'initial']).status).toBe(0);

    const safewordDirectory = nodePath.join(projectDirectory, '.safeword');
    mkdirSync(safewordDirectory, { recursive: true });
    writeFileSync(
      nodePath.join(safewordDirectory, 'config.json'),
      JSON.stringify({ paths: { projectRoot: 'knowledge' } }),
    );
    writeFileSync(nodePath.join(safewordDirectory, 'version'), '1.0.0\n');
    const cache = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-update-'));
    directories.push(cache);
    mkdirSync(nodePath.join(cache, 'safeword'));
    writeFileSync(
      nodePath.join(cache, 'safeword/update.json'),
      JSON.stringify({
        latestVersion: '1.0.1',
        publishedAt: Date.now() - 24 * 60 * 60 * 1000,
        checkedAt: Date.now(),
      }),
    );
    writeFileSync(nodePath.join(safewordDirectory, 'SAFEWORD.md'), '# context\n');
    expect(run('git', ['add', '.safeword']).status).toBe(0);
    expect(run('git', ['commit', '-qm', 'configure safeword']).status).toBe(0);
    const beforeHead = run('git', ['rev-parse', 'HEAD']).stdout.trim();

    const binDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-bin-'));
    directories.push(binDirectory);
    const bunxPath = nodePath.join(binDirectory, 'bunx');
    writeFileSync(
      bunxPath,
      '#!/bin/sh\nmkdir -p knowledge\nprintf "upgraded\\n" > knowledge/UPGRADE.md\n',
    );
    chmodSync(bunxPath, 0o755);

    const result = runCodexHook(
      projectDirectory,
      'session-start',
      { hook_event_name: 'SessionStart', cwd: projectDirectory },
      {
        CI: '',
        SAFEWORD_NO_AUTO_UPGRADE: '',
        XDG_CACHE_HOME: cache,
        PATH: `${binDirectory}:${process.env.PATH ?? ''}`,
      },
    );

    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(nodePath.join(projectDirectory, 'knowledge/UPGRADE.md'))).toBe(false);
    expect(run('git', ['rev-parse', 'HEAD']).stdout.trim()).toBe(beforeHead);
  });

  it('injects package-owned SessionStart instructions instead of project-local text', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-'));
    directories.push(projectDirectory);
    mkdirSync(nodePath.join(projectDirectory, '.safeword'), { recursive: true });
    writeFileSync(
      nodePath.join(projectDirectory, '.safeword', 'SAFEWORD.md'),
      'PROJECT-LOCAL INSTRUCTIONS MUST NOT APPEAR',
    );

    const result = runCodexHook(
      projectDirectory,
      'session-start',
      { hook_event_name: 'SessionStart', cwd: projectDirectory },
      { SAFEWORD_NO_AUTO_UPGRADE: '1' },
    );

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('First, Read `');
    expect(result.stdout).toMatch(
      /First, Read `\/[^`]*\/(?:templates|resources)\/SAFEWORD\.md` in full, even for trivial requests or right after compaction; a summary or earlier read does not count\./,
    );
    expect(result.stdout).toContain('.project/');
    expect(result.stdout).toContain('supersede');
    expect(result.stdout).not.toContain('.safeword/guides/');
    expect(result.stdout).not.toContain('.safeword/SAFEWORD.md');
    expect(result.stdout.length).toBeLessThanOrEqual(1000);
    expect(result.stdout).not.toContain('PROJECT-LOCAL INSTRUCTIONS MUST NOT APPEAR');
  });

  it.each(['startup', 'compact'])(
    'delivers the package-owned handbook read through the manifest --plugin-hook command on %s',
    source => {
      const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), `safeword-codex-${source}-`));
      directories.push(projectDirectory);
      mkdirSync(nodePath.join(projectDirectory, '.safeword'), { recursive: true });
      writeFileSync(
        nodePath.join(projectDirectory, '.safeword', 'SAFEWORD.md'),
        'PROJECT-LOCAL INSTRUCTIONS MUST NOT APPEAR',
      );

      const result = runCodexHook(
        projectDirectory,
        'session-start',
        { hook_event_name: 'SessionStart', source },
        { SAFEWORD_NO_AUTO_UPGRADE: '1' },
        true,
      );

      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toMatch(
        /First, Read `\/[^`]*\/(?:templates|resources)\/SAFEWORD\.md` in full, even for trivial requests or right after compaction; a summary or earlier read does not count\./,
      );
      expect(result.stdout).not.toContain('.safeword/SAFEWORD.md');
    },
  );

  it('keeps the packaged SessionStart fallback compact when its dispatcher is unavailable', () => {
    const { packageDirectory, projectDirectory } = createPackagedCliFixture();
    rmSync(nodePath.join(packageDirectory, 'templates', 'hooks', 'session-codex-start.ts'));

    const result = spawnSync(
      'bun',
      [nodePath.join(packageDirectory, 'dist', 'cli.js'), 'hook', 'codex', 'session-start'],
      {
        cwd: projectDirectory,
        input: JSON.stringify({ hook_event_name: 'SessionStart', cwd: projectDirectory }),
        encoding: 'utf8',
        env: { ...process.env, SAFEWORD_NO_AUTO_UPGRADE: '1' },
      },
    );

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('First, Read `');
    expect(result.stdout).toMatch(
      /First, Read `\/[^`]*\/(?:templates|resources)\/SAFEWORD\.md` in full, even for trivial requests or right after compaction; a summary or earlier read does not count\./,
    );
    expect(result.stdout).not.toContain('SAFEWORD Agent Instructions');
    expect(result.stdout.length).toBeLessThanOrEqual(1000);
  });

  it('keeps an unconfigured repository unchanged through SessionStart', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-unconfigured-'));
    directories.push(projectDirectory);
    initializeCommittedProject(projectDirectory);
    const before = rootEntries(projectDirectory);

    const result = runCodexHook(
      projectDirectory,
      'session-start',
      { hook_event_name: 'SessionStart', cwd: projectDirectory },
      { SAFEWORD_NO_AUTO_UPGRADE: '1' },
    );

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('First, Read `');
    expect(result.stdout).toMatch(
      /First, Read `\/[^`]*\/(?:templates|resources)\/SAFEWORD\.md` in full, even for trivial requests or right after compaction; a summary or earlier read does not count\./,
    );
    expect(result.stdout.length).toBeLessThanOrEqual(1000);
    expect(rootEntries(projectDirectory)).toEqual(before);
  });

  it('does not create project state after tool use in an unconfigured repository', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-unconfigured-'));
    directories.push(projectDirectory);
    initializeCommittedProject(projectDirectory);
    const before = rootEntries(projectDirectory);

    const result = runCodexHook(projectDirectory, 'post-tool-use', {
      hook_event_name: 'PostToolUse',
      session_id: 'unconfigured-session',
      tool_name: 'Bash',
      tool_input: { command: 'pwd' },
    });

    expect(result.status, result.stderr).toBe(0);
    expect(rootEntries(projectDirectory)).toEqual(before);
  });

  it('fails open without project state before an unconfigured tool use', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-unconfigured-'));
    directories.push(projectDirectory);
    initializeCommittedProject(projectDirectory);
    const before = rootEntries(projectDirectory);

    const result = runCodexHook(
      projectDirectory,
      'pre-tool-use',
      {
        session_id: 'unconfigured-session',
        tool_name: 'Bash',
        tool_input: { command: 'pkill node' },
      },
      { SAFEWORD_CODEX_DENY_MODE: 'exit-code' },
    );

    expect(result.status, result.stderr).toBe(0);
    expect(rootEntries(projectDirectory)).toEqual(before);
  });

  it.each([
    ['an absolute default-namespace path', '.project', undefined],
    ['an absolute custom-namespace path', 'knowledge', { paths: { projectRoot: 'knowledge' } }],
  ])('enforces ticket intake for %s', (_case, namespaceRoot, config) => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-enrolled-'));
    directories.push(projectDirectory);
    markSafewordProject(projectDirectory, config);
    const ticketDirectory = nodePath.join(projectDirectory, namespaceRoot, 'tickets/incomplete');
    mkdirSync(ticketDirectory, { recursive: true });
    writeFileSync(
      nodePath.join(ticketDirectory, 'ticket.md'),
      '---\nid: incomplete\ntype: task\n---\n',
    );

    const result = runCodexHook(
      projectDirectory,
      'pre-tool-use',
      {
        session_id: 'intake-session',
        tool_name: 'Write',
        tool_input: { file_path: nodePath.join(ticketDirectory, 'test-definitions.md') },
      },
      {
        CLAUDE_PROJECT_DIR: projectDirectory,
        SAFEWORD_CODEX_DENY_MODE: 'exit-code',
      },
    );

    expect(result.status, `${result.stderr}\n${result.stdout}`).toBe(2);
    expect(result.stderr).toContain('scope, out_of_scope, done_when');
  });

  const CUSTOM_NAMESPACE = { paths: { projectRoot: 'knowledge' } };

  it.each([
    [
      'an empty scope followed by a later list field',
      'scope:\nout_of_scope:\n  - y\ndone_when:\n  - z\n',
      'scope.',
    ],
    ['an empty inline list', 'scope: []\nout_of_scope: y\ndone_when: z\n', 'scope.'],
    ['YAML nulls', 'scope: null\nout_of_scope: ~\ndone_when: z\n', 'scope, out_of_scope.'],
    [
      'comment-only values',
      'scope: # TODO\nout_of_scope:\n  - # later\ndone_when: z\n',
      'scope, out_of_scope.',
    ],
    [
      'empty values with trailing comments',
      "scope: [] # TODO\nout_of_scope: null # pending\ndone_when: '' # pending\n",
      'scope, out_of_scope, done_when.',
    ],
    [
      'capitalised nulls and empty block scalars',
      'scope: NULL\nout_of_scope: |\ndone_when: >-\n',
      'scope, out_of_scope, done_when.',
    ],
    [
      'lists of YAML nulls',
      'scope: [null]\nout_of_scope: [~]\ndone_when:\n  - NULL\n',
      'scope, out_of_scope, done_when.',
    ],
    [
      'quoted empty values',
      'scope: \'\'\nout_of_scope: ""\ndone_when: z\n',
      'scope, out_of_scope.',
    ],
  ])('blocks test definitions in a custom namespace for %s', (_case, fields, expected) => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-enrolled-'));
    directories.push(projectDirectory);
    markSafewordProject(projectDirectory, CUSTOM_NAMESPACE);
    const ticketDirectory = nodePath.join(projectDirectory, 'knowledge/tickets/empty-scope');
    mkdirSync(ticketDirectory, { recursive: true });
    writeFileSync(
      nodePath.join(ticketDirectory, 'ticket.md'),
      `---\nid: empty-scope\ntype: task\n${fields}---\n`,
    );

    const result = runCodexHook(
      projectDirectory,
      'pre-tool-use',
      {
        session_id: 'empty-scope-session',
        tool_name: 'Write',
        tool_input: { file_path: nodePath.join(ticketDirectory, 'test-definitions.md') },
      },
      { CLAUDE_PROJECT_DIR: projectDirectory, SAFEWORD_CODEX_DENY_MODE: 'exit-code' },
    );

    expect(result.status, `${result.stderr}\n${result.stdout}`).toBe(2);
    expect(result.stderr).toContain(`Ticket frontmatter is missing: ${expected}`);
  });

  it.each([
    ['LF', '\n', '  '],
    ['CRLF', '\r\n', '  '],
    ['unindented items', '\n', ''],
  ])(
    'allows test definitions in a custom namespace when every intake field has a block list (%s)',
    (_case, eol, indent) => {
      const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-enrolled-'));
      directories.push(projectDirectory);
      markSafewordProject(projectDirectory, CUSTOM_NAMESPACE);
      const ticketDirectory = nodePath.join(projectDirectory, 'knowledge/tickets/full-scope');
      mkdirSync(ticketDirectory, { recursive: true });
      writeFileSync(
        nodePath.join(ticketDirectory, 'ticket.md'),
        [
          '---',
          'id: full-scope',
          'type: task',
          'scope:',
          '  # included behavior',
          `${indent}- x`,
          '',
          'out_of_scope:',
          `${indent}- y`,
          'done_when:',
          `${indent}- z`,
          '---',
          '',
        ].join(eol),
      );

      const result = runCodexHook(
        projectDirectory,
        'pre-tool-use',
        {
          session_id: 'full-scope-session',
          tool_name: 'Write',
          tool_input: { file_path: nodePath.join(ticketDirectory, 'test-definitions.md') },
        },
        { CLAUDE_PROJECT_DIR: projectDirectory, SAFEWORD_CODEX_DENY_MODE: 'exit-code' },
      );

      expect(result.status, `${result.stderr}\n${result.stdout}`).toBe(0);
      expect(result.stderr).not.toContain('until ticket.md declares');
    },
  );

  it('allows edits to existing test definitions in a custom namespace even when intake is incomplete', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-enrolled-'));
    directories.push(projectDirectory);
    markSafewordProject(projectDirectory, CUSTOM_NAMESPACE);
    const ticketDirectory = nodePath.join(projectDirectory, 'knowledge/tickets/legacy-ledger');
    mkdirSync(ticketDirectory, { recursive: true });
    writeFileSync(
      nodePath.join(ticketDirectory, 'ticket.md'),
      '---\nid: legacy-ledger\ntype: task\nscope: ~\nout_of_scope: y\ndone_when: z\n---\n',
    );
    const ledgerPath = nodePath.join(ticketDirectory, 'test-definitions.md');
    writeFileSync(ledgerPath, '# Test definitions\n');

    const result = runCodexHook(
      projectDirectory,
      'pre-tool-use',
      {
        session_id: 'legacy-ledger-session',
        tool_name: 'Edit',
        tool_input: { file_path: ledgerPath },
      },
      { CLAUDE_PROJECT_DIR: projectDirectory, SAFEWORD_CODEX_DENY_MODE: 'exit-code' },
    );

    expect(result.status, `${result.stderr}\n${result.stdout}`).toBe(0);
    expect(result.stderr).not.toContain('until ticket.md declares');
  });

  it.each([
    ['.project', undefined],
    ['knowledge', { paths: { projectRoot: 'knowledge' } }],
  ])(
    'checks relative apply_patch intake targets under %s through the shared gate',
    (namespaceRoot, config) => {
      const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-patch-intake-'));
      directories.push(projectDirectory);
      markSafewordProject(projectDirectory, config);
      const ticketDirectory = nodePath.join(projectDirectory, namespaceRoot, 'tickets/incomplete');
      mkdirSync(ticketDirectory, { recursive: true });
      writeFileSync(
        nodePath.join(ticketDirectory, 'ticket.md'),
        '---\nid: incomplete\ntype: task\n---\n',
      );
      const patch = `*** Begin Patch\n*** Add File: ${namespaceRoot}/tickets/incomplete/test-definitions.md\n+# Unscoped definitions\n*** End Patch`;
      const result = runCodexHook(
        projectDirectory,
        'pre-tool-use',
        {
          cwd: projectDirectory,
          session_id: 'patch-intake-session',
          tool_name: 'apply_patch',
          tool_input: { command: patch },
        },
        { CLAUDE_PROJECT_DIR: projectDirectory, SAFEWORD_CODEX_DENY_MODE: 'exit-code' },
      );
      expect(result.status, `${result.stderr}\n${result.stdout}`).toBe(2);
      expect(result.stderr).toContain('scope, out_of_scope, done_when');
      expect(existsSync(nodePath.join(ticketDirectory, 'test-definitions.md'))).toBe(false);
    },
  );

  it.each(['relative', 'absolute'])(
    'checks intake through a %s configured namespace symlink',
    form => {
      const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-symlink-intake-'));
      directories.push(projectDirectory);
      const physicalRoot = nodePath.join(projectDirectory, 'knowledge-real');
      const alias = nodePath.join(projectDirectory, 'knowledge-link');
      const ticketDirectory = nodePath.join(physicalRoot, 'tickets/incomplete');
      mkdirSync(ticketDirectory, { recursive: true });
      symlinkSync(physicalRoot, alias, 'dir');
      markSafewordProject(projectDirectory, {
        paths: { projectRoot: form === 'relative' ? 'knowledge-link' : alias },
      });
      writeFileSync(
        nodePath.join(ticketDirectory, 'ticket.md'),
        '---\nid: incomplete\ntype: task\n---\n',
      );
      const definitions = nodePath.join(ticketDirectory, 'test-definitions.md');
      const result = runCodexHook(
        projectDirectory,
        'pre-tool-use',
        {
          cwd: projectDirectory,
          session_id: 'symlink-intake-session',
          tool_name: 'Write',
          tool_input: { file_path: definitions, content: '# Unscoped definitions\n' },
        },
        { CLAUDE_PROJECT_DIR: projectDirectory, SAFEWORD_CODEX_DENY_MODE: 'exit-code' },
      );
      expect(
        result.status,
        `SHARED_INTAKE_NAMESPACE_ALIAS_BYPASS\n${result.stderr}\n${result.stdout}`,
      ).toBe(2);
      expect(result.stderr).toContain('scope, out_of_scope, done_when');
      expect(existsSync(definitions)).toBe(false);
      writeFileSync(
        nodePath.join(ticketDirectory, 'ticket.md'),
        '---\nid: incomplete\ntype: task\nscope: Verify aliases\nout_of_scope: Other behavior\ndone_when: The shared gate decides\n---\n',
      );
      const allowed = runCodexHook(
        projectDirectory,
        'pre-tool-use',
        {
          cwd: projectDirectory,
          session_id: 'symlink-intake-session',
          tool_name: 'Write',
          tool_input: { file_path: definitions, content: '# Scoped definitions\n' },
        },
        { CLAUDE_PROJECT_DIR: projectDirectory, SAFEWORD_CODEX_DENY_MODE: 'exit-code' },
      );
      expect(allowed.status, `${allowed.stderr}\n${allowed.stdout}`).toBe(0);
    },
  );

  it('defers a plugin event to an exact runnable legacy handler', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-enrolled-'));
    const binDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-bin-'));
    directories.push(projectDirectory, binDirectory);
    markSafewordProject(projectDirectory);
    mkdirSync(nodePath.join(projectDirectory, '.codex'), { recursive: true });
    writeFileSync(
      nodePath.join(projectDirectory, '.codex/config.toml'),
      `[[hooks.PreToolUse]]
[[hooks.PreToolUse.hooks]]
type = "command"
command = "npx --yes safeword hook codex pre-tool-use"
`,
    );
    const packageRunner = nodePath.join(binDirectory, 'npx');
    writeFileSync(packageRunner, '#!/bin/sh\nexit 0\n');
    chmodSync(packageRunner, 0o755);

    const result = runCodexHook(
      projectDirectory,
      'pre-tool-use',
      {
        session_id: 'compatibility-session',
        tool_name: 'Bash',
        tool_input: { command: 'pkill node' },
      },
      {
        PATH: `${binDirectory}:${process.env.PATH ?? ''}`,
        SAFEWORD_CODEX_DENY_MODE: 'exit-code',
      },
      true,
    );

    expect(result.status, result.stderr).toBe(0);
  });

  it('runs the plugin for an event missing from a partial legacy installation', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-enrolled-'));
    directories.push(projectDirectory);
    markSafewordProject(projectDirectory);
    mkdirSync(nodePath.join(projectDirectory, '.codex'), { recursive: true });
    writeFileSync(
      nodePath.join(projectDirectory, '.codex/config.toml'),
      `[[hooks.PostToolUse]]
[[hooks.PostToolUse.hooks]]
type = "command"
command = "npx --yes safeword hook codex post-tool-use"
`,
    );

    const result = runCodexHook(
      projectDirectory,
      'pre-tool-use',
      {
        session_id: 'compatibility-session',
        tool_name: 'Bash',
        tool_input: { command: 'pkill node' },
      },
      { SAFEWORD_CODEX_DENY_MODE: 'exit-code' },
      true,
    );

    expect(result.status, result.stderr).toBe(2);
    expect(result.stderr).toContain('Broad process kill blocked');
  });

  it('treats an executable package runner as viable without spawning it', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-enrolled-'));
    const binDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-bin-'));
    directories.push(projectDirectory, binDirectory);
    markSafewordProject(projectDirectory);
    mkdirSync(nodePath.join(projectDirectory, '.codex'), { recursive: true });
    writeFileSync(
      nodePath.join(projectDirectory, '.codex/config.toml'),
      `[[hooks.PreToolUse]]
[[hooks.PreToolUse.hooks]]
type = "command"
command = "npx --yes safeword hook codex pre-tool-use"
`,
    );
    const brokenPackageRunner = nodePath.join(binDirectory, 'npx');
    writeFileSync(brokenPackageRunner, '#!/bin/sh\nexit 127\n');
    chmodSync(brokenPackageRunner, 0o755);

    const result = runCodexHook(
      projectDirectory,
      'pre-tool-use',
      {
        session_id: 'compatibility-session',
        tool_name: 'Bash',
        tool_input: { command: 'pkill node' },
      },
      {
        PATH: `${binDirectory}:${process.env.PATH ?? ''}`,
        SAFEWORD_CODEX_DENY_MODE: 'exit-code',
      },
      true,
    );

    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
  });

  it.each([
    {
      label: 'default',
      namespace: '.project',
      configure: (projectDirectory: string) => {
        markSafewordProject(projectDirectory);
        mkdirSync(nodePath.join(projectDirectory, '.project'));
      },
    },
    {
      label: 'legacy',
      namespace: '.safeword-project',
      configure: (projectDirectory: string) => {
        markSafewordProject(projectDirectory);
        mkdirSync(nodePath.join(projectDirectory, '.safeword-project'));
      },
    },
    {
      label: 'custom',
      namespace: 'knowledge',
      configure: (projectDirectory: string) => {
        markSafewordProject(projectDirectory, { paths: { projectRoot: 'knowledge' } });
        mkdirSync(nodePath.join(projectDirectory, 'knowledge'));
      },
    },
  ])('writes quality state for an enrolled $label namespace', ({ configure, label, namespace }) => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-enrolled-'));
    directories.push(projectDirectory);
    initializeCommittedProject(projectDirectory);
    configure(projectDirectory);

    const result = runCodexHook(projectDirectory, 'post-tool-use', {
      hook_event_name: 'PostToolUse',
      session_id: `${label}-session`,
      tool_name: 'Bash',
      tool_input: { command: 'pwd' },
    });

    expect(result.status, result.stderr).toBe(0);
    expect(
      existsSync(
        nodePath.join(projectDirectory, namespace, `quality-state-codex-${label}-session.json`),
      ),
    ).toBe(true);
    if (namespace !== '.project') {
      expect(existsSync(nodePath.join(projectDirectory, '.project'))).toBe(false);
    }
  });

  it('routes a Codex file edit through the packaged local Biome hook', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-host-toolchain-'));
    directories.push(projectDirectory);
    const { sourceFile, log } = createLocalBiomeFixture(projectDirectory);

    const result = runCodexHook(projectDirectory, 'post-tool-use', {
      hook_event_name: 'PostToolUse',
      tool_name: 'Write',
      tool_input: { file_path: sourceFile },
    });

    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(log)).toBe(true);
    expectBiomeChecked(log, 'source.ts');
    expect(readFileSync(nodePath.join(projectDirectory, 'source.ts'), 'utf8')).toBe(
      'import { pending } from "./pending";\nexport const source={ x:1 };\n',
    );
  });

  it.each([
    { warningOnly: false, warning: 'formatter unavailable' },
    { warningOnly: true, warning: `warning-only ${'x'.repeat(25_000)}` },
  ])(
    'retains bounded Go feedback through the Codex boundary (warningOnly=$warningOnly)',
    scenario => {
      const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-go-context-'));
      directories.push(projectDirectory);
      markSafewordProject(projectDirectory, { selfReport: { capture: false } });
      writeFileSync(nodePath.join(projectDirectory, '.safeword/.golangci.yml'), 'version: "2"\n');
      const packageDirectory = nodePath.join(projectDirectory, 'pkg');
      mkdirSync(packageDirectory);
      const sourceFile = nodePath.join(packageDirectory, 'value.go');
      writeFileSync(sourceFile, 'package value\n');
      const bin = nodePath.join(projectDirectory, 'bin');
      mkdirSync(bin);
      const executable = nodePath.join(bin, 'golangci-lint');
      writeFileSync(
        executable,
        `#!/bin/sh
case "$1" in
version) echo 2.13.2 ;;
fmt) printf '%s' "$GO_LINT_WARNING" >&2; exit 2 ;;
run) if [ "$GO_LINT_WARNING_ONLY" = 1 ]; then exit 0; fi; echo 'sample package issue (govet)'; exit 1 ;;
esac
`,
      );
      chmodSync(executable, 0o755);
      const result = runCodexHook(
        projectDirectory,
        'post-tool-use',
        {
          hook_event_name: 'PostToolUse',
          tool_name: 'Write',
          tool_input: { file_path: sourceFile },
        },
        {
          PATH: [bin, process.env.PATH].join(nodePath.delimiter),
          GO_LINT_WARNING: scenario.warning,
          GO_LINT_WARNING_ONLY: scenario.warningOnly ? '1' : '0',
        },
      );
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain(scenario.warning.slice(0, 100));
      const context = JSON.parse(result.stdout).hookSpecificOutput.additionalContext as string;
      expect(Buffer.byteLength(context)).toBeLessThanOrEqual(16 * 1024);
      if (scenario.warningOnly) {
        expect(context).toContain('truncated');
        expect(context).toContain('not all findings');
      } else {
        expect(context).toContain('Go lint findings for package');
        expect(context).toContain('sample package issue');
      }
      expect(result.stdout).not.toContain('after auto-fix');
    },
  );

  it('warns through the packaged Codex hook when an edited-file symlink escapes the project', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-host-escape-'));
    const outside = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-host-escape-outside-'));
    const binDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-host-escape-bin-'));
    directories.push(projectDirectory, outside, binDirectory);
    const outsideSource = nodePath.join(outside, 'source.ts');
    const linkedSource = nodePath.join(projectDirectory, 'linked.ts');
    const executable = nodePath.join(projectDirectory, 'node_modules', '.bin', 'biome');
    const hostLog = nodePath.join(projectDirectory, 'biome.log');
    const genericLog = nodePath.join(projectDirectory, 'generic.log');
    markSafewordProject(projectDirectory);
    mkdirSync(nodePath.dirname(executable), { recursive: true });
    writeFileSync(nodePath.join(projectDirectory, 'biome.json'), '{}\n');
    writeFileSync(outsideSource, 'export const source = 1;\n');
    symlinkSync(outsideSource, linkedSource);
    writeFileSync(executable, `#!/bin/sh\necho host >> ${JSON.stringify(hostLog)}\n`);
    writeFileSync(
      nodePath.join(binDirectory, 'bunx'),
      `#!/bin/sh\necho generic >> ${JSON.stringify(genericLog)}\n`,
    );
    chmodSync(executable, 0o755);
    chmodSync(nodePath.join(binDirectory, 'bunx'), 0o755);

    const result = runCodexHook(
      projectDirectory,
      'post-tool-use',
      {
        hook_event_name: 'PostToolUse',
        tool_name: 'Write',
        tool_input: { file_path: linkedSource },
      },
      { PATH: `${binDirectory}:${process.env.PATH ?? ''}` },
    );

    expect(result.status, result.stderr).toBe(0);
    expect(
      JSON.parse(result.stdout) as { hookSpecificOutput: { additionalContext: string } },
    ).toMatchObject({
      hookSpecificOutput: {
        additionalContext: expect.stringMatching(/outside.*Safeword project root/i),
      },
    });
    expect(existsSync(hostLog)).toBe(false);
    expect(existsSync(genericLog)).toBe(false);
  });

  it('routes Codex apply_patch targets through the packaged local Biome hook', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-host-patch-'));
    directories.push(projectDirectory);
    const { log } = createLocalBiomeFixture(projectDirectory);

    const result = runCodexHook(projectDirectory, 'post-tool-use', {
      hook_event_name: 'PostToolUse',
      tool_name: 'apply_patch',
      tool_input: { command: '*** Begin Patch\n*** Update File: source.ts\n*** End Patch' },
    });

    expect(result.status, result.stderr).toBe(0);
    expectBiomeChecked(log, 'source.ts');
    expect(readFileSync(nodePath.join(projectDirectory, 'source.ts'), 'utf8')).toBe(
      'import { pending } from "./pending";\nexport const source={ x:1 };\n',
    );
  });

  it('continues linting later apply_patch targets after an earlier host warning', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-host-multi-'));
    directories.push(projectDirectory);
    const first = nodePath.join(projectDirectory, 'first.ts');
    const nested = nodePath.join(projectDirectory, 'apps', 'web');
    const second = nodePath.join(nested, 'second.ts');
    const executable = nodePath.join(nested, 'node_modules', '.bin', 'biome');
    const log = nodePath.join(projectDirectory, 'biome.log');
    markSafewordProject(projectDirectory);
    mkdirSync(nodePath.dirname(executable), { recursive: true });
    writeFileSync(nodePath.join(projectDirectory, 'biome.json'), '{}\n');
    writeFileSync(nodePath.join(nested, 'biome.json'), '{}\n');
    writeFileSync(first, 'export const first = 1;\n');
    writeFileSync(second, 'export const second = 1;\n');
    writeFileSync(executable, `#!/bin/sh\necho "$*" >> ${JSON.stringify(log)}\n`);
    chmodSync(executable, 0o755);

    const result = runCodexHook(projectDirectory, 'post-tool-use', {
      hook_event_name: 'PostToolUse',
      tool_name: 'apply_patch',
      tool_input: {
        command:
          '*** Begin Patch\n*** Update File: first.ts\n*** Update File: apps/web/second.ts\n*** End Patch',
      },
    });

    expect(result.status, result.stderr).toBe(0);
    expect(
      JSON.parse(result.stdout) as { hookSpecificOutput: { additionalContext: string } },
    ).toMatchObject({
      hookSpecificOutput: {
        additionalContext: expect.stringMatching(/no project-local executable/i),
      },
    });
    expect(readFileSync(log, 'utf8').trim().split('\n')).toEqual(['check -- second.ts']);
  });

  it('preserves retro-nudge prompt context through the plugin dispatcher', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-'));
    directories.push(projectDirectory);
    const sessionId = 'prompt-parity-session';
    markSafewordProject(projectDirectory, { retro: true });

    const first = runCodexHook(projectDirectory, 'user-prompt-submit', {
      hook_event_name: 'UserPromptSubmit',
      session_id: sessionId,
      prompt: 'why did safeword block this edit?',
    });
    expect(first.status, first.stderr).toBe(0);
    const firstOutput = JSON.parse(first.stdout) as {
      hookSpecificOutput?: { additionalContext?: unknown; hookEventName?: unknown };
    };
    expect(firstOutput.hookSpecificOutput?.hookEventName).toBe('UserPromptSubmit');
    expect(String(firstOutput.hookSpecificOutput?.additionalContext)).toContain(
      'safeword retro record',
    );

    const second = runCodexHook(projectDirectory, 'user-prompt-submit', {
      hook_event_name: 'UserPromptSubmit',
      session_id: sessionId,
      prompt: 'fix the typo in README',
    });
    expect(second.status, second.stderr).toBe(0);
    const secondOutput = JSON.parse(second.stdout) as {
      hookSpecificOutput?: { additionalContext?: unknown };
    };
    expect(String(secondOutput.hookSpecificOutput?.additionalContext)).toBe('');
  });

  it('propagates an exit-code denial from the packaged PreToolUse adapter', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-'));
    directories.push(projectDirectory);
    markSafewordProject(projectDirectory);

    const result = runCodexHook(
      projectDirectory,
      'pre-tool-use',
      {
        session_id: 'deny-session',
        tool_name: 'Bash',
        tool_input: { command: 'pkill node' },
      },
      { SAFEWORD_CODEX_DENY_MODE: 'exit-code' },
    );

    expect(result.status, result.stderr).toBe(2);
    expect(result.stderr).toContain('Broad process kill blocked');
  });

  it('fails closed on structured hook output in OpenCode exit-code mode', () => {
    const { packageDirectory, projectDirectory } = createPackagedCliFixture();
    writeFileSync(
      nodePath.join(packageDirectory, 'templates/hooks/codex/pre-tool-quality.ts'),
      `process.stdout.write(JSON.stringify({ hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: 'Exact packaged denial' } }));\n`,
    );

    const result = spawnSync(
      process.execPath,
      [nodePath.join(packageDirectory, 'dist/cli.js'), 'hook', 'codex', 'pre-tool-use'],
      {
        cwd: projectDirectory,
        env: {
          ...process.env,
          SAFEWORD_AGENT_RUNTIME: 'opencode',
          SAFEWORD_CODEX_DENY_MODE: 'exit-code',
        },
        input: JSON.stringify({
          session_id: 'structured-deny-session',
          tool_name: 'Bash',
          tool_input: { command: 'echo safe' },
        }),
        encoding: 'utf8',
      },
    );

    expect(result.status, result.stderr).toBe(2);
    expect(result.stderr).toContain('Exact packaged denial');
  });

  it('keeps packaged OpenCode hooks authoritative when legacy project hooks exist', () => {
    const { packageDirectory, projectDirectory } = createPackagedCliFixture();
    cpSync(
      nodePath.join(packageDirectory, 'templates/hooks'),
      nodePath.join(projectDirectory, '.safeword/hooks'),
      { recursive: true },
    );
    writeFileSync(
      nodePath.join(projectDirectory, '.safeword/hooks/codex/pre-tool-quality.ts'),
      `process.stdout.write('project hook executed');\n`,
    );
    writeFileSync(
      nodePath.join(packageDirectory, 'templates/hooks/codex/pre-tool-quality.ts'),
      `process.stdout.write(JSON.stringify({ hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: 'Authoritative packaged denial' } }));\n`,
    );

    const result = spawnSync(
      process.execPath,
      [nodePath.join(packageDirectory, 'dist/cli.js'), 'hook', 'codex', 'pre-tool-use'],
      {
        cwd: projectDirectory,
        env: {
          ...process.env,
          SAFEWORD_AGENT_RUNTIME: 'opencode',
          SAFEWORD_CODEX_DENY_MODE: 'exit-code',
        },
        input: JSON.stringify({
          session_id: 'legacy-runtime-session',
          tool_name: 'Bash',
          tool_input: { command: 'echo safe' },
        }),
        encoding: 'utf8',
      },
    );

    expect(result.status, result.stderr).toBe(2);
    expect(result.stderr).toContain('Authoritative packaged denial');
    expect(result.stdout).not.toContain('project hook executed');
  });

  it('allows a safe command after bunx replaces the packaged PreToolUse hook tree', async () => {
    const allowed = await runHookWhilePackageIsReplaced("sed -n '1,20p' README.md");
    expect(allowed.status, allowed.stderr).toBe(0);
    expect(allowed.stdout).toBe('');
  });

  it('preserves a structured denial after bunx replaces the packaged PreToolUse hook tree', async () => {
    const denied = await runHookWhilePackageIsReplaced('pkill node');
    expect(denied.status, denied.stderr).toBe(0);
    const output = JSON.parse(denied.stdout) as {
      hookSpecificOutput?: { permissionDecision?: unknown; permissionDecisionReason?: unknown };
    };
    expect(output.hookSpecificOutput?.permissionDecision).toBe('deny');
    expect(output.hookSpecificOutput?.permissionDecisionReason).toContain(
      'Broad process kill blocked',
    );
  });

  it('fails closed when the packaged PreToolUse hook tree is already unavailable', () => {
    const { packageDirectory, projectDirectory } = createPackagedCliFixture();
    rmSync(nodePath.join(packageDirectory, 'templates'), { recursive: true, force: true });

    const result = spawnSync(
      'bun',
      [nodePath.join(packageDirectory, 'dist/cli.js'), 'hook', 'codex', 'pre-tool-use'],
      {
        cwd: projectDirectory,
        input: JSON.stringify({
          session_id: 'missing-package-session',
          tool_name: 'Bash',
          tool_input: { command: "sed -n '1,20p' README.md" },
        }),
        encoding: 'utf8',
      },
    );

    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Safeword packaged PreToolUse hook failed');
  });

  it('fails PreToolUse visibly when Bun is unavailable', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-'));
    directories.push(projectDirectory);
    markSafewordProject(projectDirectory);

    const result = runCodexHook(
      projectDirectory,
      'pre-tool-use',
      { tool_name: 'Bash', tool_input: { command: 'echo allowed' } },
      { PATH: '' },
    );

    expect(result.status).toBe(2);
    expect(result.stderr).toContain('bun');
  });

  it('reports an unknown event without blocking the Codex hook process', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-'));
    directories.push(projectDirectory);

    const result = runCodexHook(projectDirectory, 'before-tool-use', '{}');

    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('unknown Codex hook event: before-tool-use');
  });

  it('allows a canonical ticket.md apply_patch update with two non-contiguous hunks', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-'));
    directories.push(projectDirectory);
    markSafewordProject(projectDirectory);
    const ticketFolder = nodePath.join(projectDirectory, '.project', 'tickets', 'MH1-multi-hunk');
    mkdirSync(ticketFolder, { recursive: true });
    writeFileSync(
      nodePath.join(ticketFolder, 'ticket.md'),
      [
        '---',
        'id: MH1',
        'slug: multi-hunk',
        'type: task',
        'status: in_progress',
        'phase: implement',
        'updated: 2026-01-01',
        '---',
        '',
        '## Goal',
        'Keep unchanged middle section intact.',
        '',
        '## Acceptance Criteria',
        '- [ ] First check',
        '- [ ] Second check',
        '',
      ].join('\n'),
    );

    const patch = [
      '*** Begin Patch',
      '*** Update File: .project/tickets/MH1-multi-hunk/ticket.md',
      '@@',
      ' phase: implement',
      '-updated: 2026-01-01',
      '+updated: 2026-01-02',
      ' ---',
      '@@',
      ' ## Acceptance Criteria',
      '-- [ ] First check',
      '+- [x] First check',
      ' - [ ] Second check',
      '*** End Patch',
    ].join('\n');

    const result = runCodexHook(projectDirectory, 'pre-tool-use', {
      session_id: 'multi-hunk-session',
      tool_name: 'apply_patch',
      tool_input: { command: patch },
    });

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout.trim()).toBe('');
  });

  it('preserves CLAUDE_PROJECT_DIR as launch checkout when tool cwd is a subdirectory', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-'));
    directories.push(projectDirectory);
    markSafewordProject(projectDirectory);
    const subdirectory = nodePath.join(projectDirectory, 'app');
    mkdirSync(subdirectory, { recursive: true });
    const ticketFolder = nodePath.join(
      projectDirectory,
      '.project',
      'tickets',
      'SUB1-intake-guard',
    );
    mkdirSync(ticketFolder, { recursive: true });
    writeFileSync(
      nodePath.join(ticketFolder, 'ticket.md'),
      '---\nid: SUB1\ntype: feature\nphase: intake\nstatus: in_progress\n---\n',
    );
    writeFileSync(
      nodePath.join(projectDirectory, '.project', 'quality-state-codex-sub-session.json'),
      JSON.stringify({ activeTicket: 'SUB1' }),
    );

    const result = runCodexHook(projectDirectory, 'pre-tool-use', {
      cwd: 'app',
      session_id: 'sub-session',
      tool_name: 'Bash',
      tool_input: { command: 'cat < input > report 2>&1' },
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('"permissionDecision":"deny"');
  });

  it('denies apply_patch moves that create a feature ticket.md directly at phase: implement', () => {
    const projectDirectory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-'));
    directories.push(projectDirectory);
    markSafewordProject(projectDirectory);
    mkdirSync(nodePath.join(projectDirectory, '.project', 'tickets', 'F1-example'), {
      recursive: true,
    });
    writeFileSync(
      nodePath.join(projectDirectory, '.project', 'draft.md'),
      '---\nid: F1\ntype: feature\nphase: implement\nstatus: in_progress\n---\n',
    );

    const pureMovePatch = [
      '*** Begin Patch',
      '*** Update File: .project/draft.md',
      '*** Move to: .project/tickets/F1-example/ticket.md',
      '*** End Patch',
    ].join('\n');

    const pureMoveResult = runCodexHook(projectDirectory, 'pre-tool-use', {
      session_id: 'move-bypass-session',
      tool_name: 'apply_patch',
      tool_input: { command: pureMovePatch },
    });
    expect(pureMoveResult.status).toBe(0);
    expect(pureMoveResult.stdout).toContain('"permissionDecision":"deny"');

    writeFileSync(
      nodePath.join(projectDirectory, '.project', 'draft-intake.md'),
      '---\nid: F1\ntype: feature\nphase: intake\nstatus: in_progress\n---\n',
    );
    const hunkMovePatch = [
      '*** Begin Patch',
      '*** Update File: .project/draft-intake.md',
      '*** Move to: .project/tickets/F1-example/ticket.md',
      '@@',
      '-phase: intake',
      '+phase: implement',
      '*** End Patch',
    ].join('\n');

    const hunkMoveResult = runCodexHook(projectDirectory, 'pre-tool-use', {
      session_id: 'move-hunk-bypass-session',
      tool_name: 'apply_patch',
      tool_input: { command: hunkMovePatch },
    });
    expect(hunkMoveResult.status).toBe(0);
    expect(hunkMoveResult.stdout).toContain('"permissionDecision":"deny"');

    const validIntakeMovePatch = [
      '*** Begin Patch',
      '*** Update File: .project/draft-intake.md',
      '*** Move to: .project/tickets/F1-example/ticket.md',
      '*** End Patch',
    ].join('\n');

    const validMoveResult = runCodexHook(projectDirectory, 'pre-tool-use', {
      session_id: 'move-valid-session',
      tool_name: 'apply_patch',
      tool_input: { command: validIntakeMovePatch },
    });
    expect(validMoveResult.status, validMoveResult.stderr).toBe(0);
    expect(validMoveResult.stdout.trim()).toBe('');
  });

  it('captures packaged Codex PreToolUse startup crashes before installCrashCapture executes without duplicating child-captured crashes', async () => {
    const { readRetroRecords } = await import('../../templates/hooks/lib/self-report.js');
    const { packageDirectory, projectDirectory } = createPackagedCliFixture();
    writeFileSync(
      nodePath.join(packageDirectory, 'templates', 'hooks', 'codex', 'pre-tool-quality.ts'),
      "import './missing-startup-dependency.ts';\n",
    );

    const startupCrashResult = spawnSync(
      'bun',
      [nodePath.join(packageDirectory, 'dist/cli.js'), 'hook', 'codex', 'pre-tool-use'],
      {
        cwd: projectDirectory,
        input: JSON.stringify({
          session_id: 'startup-crash-session',
          tool_name: 'Bash',
          tool_input: { command: 'echo hi' },
        }),
        encoding: 'utf8',
      },
    );

    expect(startupCrashResult.status).toBe(2);
    expect(readRetroRecords(projectDirectory)).toEqual([
      expect.objectContaining({
        source: 'auto',
        type: 'bug',
        agent: 'codex',
        component: 'codex-pre-tool-quality',
        summary: 'Uncaught startup failure in codex-pre-tool-quality',
        occurrences: 1,
      }),
    ]);

    const runtimeCrashProject = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-'));
    directories.push(runtimeCrashProject);
    markSafewordProject(runtimeCrashProject);
    const ticketDirectoryCollision = nodePath.join(
      runtimeCrashProject,
      '.project',
      'tickets',
      'CRASH1-eisdir',
      'ticket.md',
    );
    mkdirSync(ticketDirectoryCollision, { recursive: true });
    const runtimeCrashResult = runCodexHook(runtimeCrashProject, 'pre-tool-use', {
      session_id: 'runtime-crash-session',
      tool_name: 'Edit',
      tool_input: {
        file_path: ticketDirectoryCollision,
        old_string: 'phase: intake',
        new_string: 'phase: implement',
      },
    });
    expect(runtimeCrashResult.status).toBe(2);
    expect(readRetroRecords(runtimeCrashProject)).toEqual([
      expect.objectContaining({
        source: 'auto',
        type: 'bug',
        agent: 'codex',
        component: 'pre-tool-quality',
        occurrences: 1,
      }),
    ]);

    // Nested PostToolUse startup crash in shared post-tool-quality.ts before installCrashCapture
    // executes must record an auto bug while keeping the PostToolUse observer fail-open (exit 0).
    const postStartupProject = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-'));
    const postBrokenPackage = mkdtempSync(nodePath.join(tmpdir(), 'safeword-broken-post-pkg-'));
    directories.push(postStartupProject, postBrokenPackage);
    markSafewordProject(postStartupProject);
    cpSync(
      nodePath.resolve(import.meta.dirname, '../../templates'),
      nodePath.join(postBrokenPackage, 'templates'),
      { recursive: true },
    );
    cpSync(
      nodePath.resolve(import.meta.dirname, '../../dist'),
      nodePath.join(postBrokenPackage, 'dist'),
      { recursive: true },
    );
    cpSync(
      nodePath.resolve(import.meta.dirname, '../../package.json'),
      nodePath.join(postBrokenPackage, 'package.json'),
    );
    symlinkSync(
      nodePath.resolve(import.meta.dirname, '../../node_modules'),
      nodePath.join(postBrokenPackage, 'node_modules'),
      'dir',
    );
    const longStartupUrlSecret = `longStartupUrlSecret${'A'.repeat(230)}`;
    const startupStderrLine = `Error: https://alice:${longStartupUrlSecret}@example.invalid/hook\n`;
    writeFileSync(
      nodePath.join(postBrokenPackage, 'templates', 'hooks', 'post-tool-quality.ts'),
      [`process.stderr.write(${JSON.stringify(startupStderrLine)});`, 'process.exit(1);', ''].join(
        '\n',
      ),
    );
    const isolatedCodexHome = mkdtempSync(nodePath.join(tmpdir(), 'safeword-codex-hook-profile-'));
    directories.push(isolatedCodexHome);
    const postStartupResult = spawnSync(
      process.execPath,
      [nodePath.join(postBrokenPackage, 'dist', 'cli.js'), 'hook', 'codex', 'post-tool-use'],
      {
        cwd: postStartupProject,
        input: JSON.stringify({
          session_id: 'post-startup-crash-session',
          tool_name: 'Write',
          tool_input: {
            file_path: nodePath.join(postStartupProject, 'src', 'index.ts'),
            content: 'export const x = 1;\n',
          },
        }),
        encoding: 'utf8',
        env: { ...process.env, CODEX_HOME: isolatedCodexHome },
      },
    );
    expect(postStartupResult.status).toBe(0);
    expect(readRetroRecords(postStartupProject)).toEqual([
      expect.objectContaining({
        source: 'auto',
        type: 'bug',
        agent: 'codex',
        component: 'post-tool-quality',
        summary: 'Uncaught startup failure in post-tool-quality',
        evidence: 'Error: https://[REDACTED]@example.invalid/hook',
        occurrences: 1,
      }),
    ]);
  });
});
