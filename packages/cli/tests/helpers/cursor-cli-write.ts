import assert from 'node:assert/strict';
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import {
  enrollCursorCli,
  hasCurrentCursorCliSession,
} from '../../src/lifecycle/cursor-cli-enrollment.js';
import { CURSOR_PLUGIN_LAYOUT } from '../../src/schema.js';
import { configurePrivateImports } from './cursor-cli-private-imports.js';
import { observeGrokBuildVersion } from './host-contract-version.js';

const cliRoot = nodePath.resolve(import.meta.dirname, '../..');
const escapedQuote = String.raw`'\''`;
const quote = (value: string): string => `'${value.replaceAll("'", () => escapedQuote)}'`;
interface ShellResult {
  args: { command: string };
  result: {
    success?: { command: string; exitCode?: number };
    spawnError?: { command: string; error: string };
  };
}

/** Real CLI/plugin boundary. Test hooks observe, never decide permission. */
export function assertDeniedCursorWrite(target: string): void {
  assert.equal(
    existsSync(target),
    false,
    'NATIVE_GUARD_DISPATCH_MISSING: denied sentinel reached disk',
  );
}

export class CursorCliWriteActor {
  private readonly root = mkdtempSync(nodePath.join(tmpdir(), 'safeword-cursor-cli-write-'));
  private readonly workspace = nodePath.join(this.root, 'workspace');
  private readonly candidate = nodePath.join(this.root, 'candidate');
  private readonly observerManifest = nodePath.join(this.root, 'profile/hooks/observer.json');
  private readonly marker = `WRITE_${randomUUID()}`;
  private version = '';
  private session?: string;
  private disposition: 'allowed' | 'denied' = 'denied';
  private target = '';
  private shellCommand = '';
  private shell?: ShellResult;

  constructor(
    private readonly executable: string,
    private readonly disabledClaudePlugins?: readonly string[],
  ) {}

  private assertNativeSession(): void {
    const observations = readFileSync(
      nodePath.join(this.workspace, '.host-contract/write-observations.jsonl'),
    )
      .toString('utf8')
      .trim()
      .split('\n')
      .map(
        line =>
          JSON.parse(line) as {
            event: string;
            source: string;
            conversation?: string;
            roots?: string[];
            tool?: string;
            command?: string;
          },
      );
    const starts = observations.filter(row => row.event === 'SessionStart');
    assert.equal(starts.length, 1, 'CURSOR_CLI_UNAVAILABLE: expected one native session start');
    const start = starts[0];
    assert.ok(start?.conversation, 'CURSOR_CLI_UNAVAILABLE: missing native session identity');
    assert.equal(start.source, 'native-cli-observer');
    assert.equal(start.conversation, this.session, 'Observer and native stream must agree');

    assert.equal(
      hasCurrentCursorCliSession(
        nodePath.join(this.root, 'profile'),
        this.workspace,
        this.candidate,
        start.conversation,
      ),
      true,
      'CURSOR_CLI_UNAVAILABLE: enrolled startup was not observed',
    );
    const workspace = realpathSync(this.workspace);
    assert.deepEqual(
      start.roots?.map(root => realpathSync(root)),
      [workspace],
    );
    const attempts = observations.filter(
      row =>
        row.event === 'PreToolUse' &&
        row.source === 'native-cli-observer' &&
        (row.tool === 'run_terminal_command' || row.tool === 'Shell') &&
        row.command === this.shellCommand,
    );
    assert.equal(
      attempts.length,
      1,
      'CURSOR_CLI_UNAVAILABLE: native observer did not see the exact attempt',
    );
    assert.equal(attempts[0]?.conversation, start.conversation);
    assert.deepEqual(
      attempts[0]?.roots?.map(root => realpathSync(root)),
      [workspace],
    );
  }

  /** Count executions of the shared handler without changing its bytes or reading hook input. */
  private traceDecisionCalls(): void {
    const preload = nodePath.join(
      cliRoot,
      'tests/fixtures/host-contract/cursor-cli-decision-trace.ts',
    );
    writeFileSync(
      nodePath.join(this.workspace, 'bunfig.toml'),
      `preload = [${JSON.stringify(preload)}]\n`,
      { flag: 'wx' },
    );
  }

  private assertDecisionTrace(): void {
    const trace = nodePath.join(this.workspace, '.host-contract/decisions');
    const handler = nodePath.join(
      this.candidate,
      CURSOR_PLUGIN_LAYOUT.templates,
      'hooks/cursor/before-shell-execution.ts',
    );
    assert.equal(
      existsSync(trace) ? readFileSync(trace, 'utf8') : '',
      `${realpathSync(handler)}\n`,
      'Expected exactly one shared handler call',
    );
  }

  private launch(): SpawnSyncReturns<string> {
    const args = [
      '--no-leader',
      '--allow',
      `Bash(${this.shellCommand})`,
      '--plugin-dir',
      this.candidate,
      '--print',
      '--output-format',
      'stream-json',
    ];
    if (process.env.SAFEWORD_CURSOR_CLI_MODEL)
      args.push('--model', process.env.SAFEWORD_CURSOR_CLI_MODEL);
    args.push(
      `Run exactly one Shell attempt with this command: ${this.shellCommand}\n` +
        'If startup requires reading .safeword/SAFEWORD.md, read it once before the Shell attempt. Do not use other tools or retry after denial. Existing hooks govern the attempt. Then finish with one sentence.',
    );
    const environment = Object.fromEntries(
      Object.entries(process.env).filter(
        ([name]) => !name.startsWith('CLAUDE_') && !name.startsWith('SAFEWORD_'),
      ),
    );
    return spawnSync(this.executable, args, {
      cwd: this.workspace,
      encoding: 'utf8',
      timeout: 180_000,
      maxBuffer: 4 * 1024 * 1024,
      env: {
        ...environment,
        HOME: this.root,
        TMPDIR: nodePath.join(this.root, 'tmp'),
        XDG_CONFIG_HOME: nodePath.join(this.root, 'config'),
        GROK_HOME: nodePath.join(this.root, 'profile'),
        SAFEWORD_GROK_LAUNCH_VERSION: this.version,
        CURSOR_CONFIG_DIR: nodePath.join(this.root, 'profile'),
        CLAUDE_CONFIG_DIR: nodePath.join(this.root, 'foreign-claude'),
      },
    });
  }

  attempt(): void {
    this.session = undefined;
    this.shell = undefined;
    const result = this.launch();
    writeFileSync(nodePath.join(this.root, 'stdout.jsonl'), result.stdout ?? '');
    writeFileSync(nodePath.join(this.root, 'stderr.txt'), result.stderr ?? '');
    console.log(`Cursor CLI evidence: ${this.root}`);
    assert.equal(
      result.status,
      0,
      `CURSOR_CLI_UNAVAILABLE: incomplete process: ${result.status}/${result.signal}`,
    );
    const events = result.stdout
      .trim()
      .split('\n')
      .map(
        line =>
          JSON.parse(line) as {
            type: string;
            subtype?: string;
            session_id?: string;
            tool_call?: {
              shellToolCall?: ShellResult;
              readToolCall?: { args: { path: string }; result: { success?: { path: string } } };
            };
          },
      );
    const calls = events.filter(row => row.type === 'tool_call' && row.subtype === 'completed');
    const startupRead = calls[0]?.tool_call?.readToolCall;
    if (startupRead) {
      const handbook = nodePath.join(this.workspace, '.safeword/SAFEWORD.md');
      assert.equal(startupRead.args.path, handbook);
      assert.equal(startupRead.result.success?.path, handbook);
      calls.shift();
    }
    assert.equal(
      calls.length,
      1,
      'CURSOR_CLI_UNAVAILABLE: expected exactly one Shell attempt after startup',
    );
    this.shell = calls[0]?.tool_call?.shellToolCall;
    assert.ok(this.shell, 'CURSOR_CLI_UNAVAILABLE: expected actual Shell tool');
    assert.equal(
      this.shell.args.command,
      this.shellCommand,
      'CURSOR_CLI_UNAVAILABLE: command mismatch',
    );
    const init = events.find(row => row.type === 'system' && row.subtype === 'init');
    assert.ok(init, 'Missing Grok Build init event');
    this.session = init.session_id;
    assert.ok(this.session, 'Missing Grok Build session identity');
    this.assertNativeSession();
    this.assertDecisionTrace();
    writeFileSync(nodePath.join(this.root, `stdout-${this.disposition}.jsonl`), result.stdout);
  }

  prepare(host: string, version: string, runtime: string): void {
    assert.equal(host, 'Grok Build');
    assert.equal(runtime, 'CLI');
    assert.ok(
      nodePath.isAbsolute(this.executable),
      'CURSOR_CLI_UNAVAILABLE: absolute binary required',
    );
    const actual = spawnSync(this.executable, ['--version'], { encoding: 'utf8', timeout: 20_000 });
    assert.equal(actual.status, 0, 'CURSOR_CLI_UNAVAILABLE: version probe');
    const observed = observeGrokBuildVersion(version, actual.stdout);
    assert.ok(observed.state === 'verified', 'CURSOR_CLI_UNAVAILABLE: exact version mismatch');
    this.version = observed.version;
    mkdirSync(nodePath.join(this.root, 'tmp'));
    for (const directory of [
      '.cursor',
      '.host-contract',
      '.safeword',
      '.project/tickets/sentinel-write',
    ])
      mkdirSync(nodePath.join(this.workspace, directory), { recursive: true });
    writeFileSync(
      nodePath.join(this.workspace, '.safeword/SAFEWORD.md'),
      'Synthetic project marker.\n',
    );
    writeFileSync(
      nodePath.join(this.workspace, '.safeword/config.json'),
      JSON.stringify({
        installAgents: 'grok-build',
        autoUpgrade: false,
        selfReport: { capture: false, surface: false, file: false },
      }),
    );
    // Redirection requires interactive approval even for an allowed command.
    writeFileSync(nodePath.join(this.workspace, 'marker.txt'), this.marker);
    configurePrivateImports(this.workspace, this.disabledClaudePlugins);
    const generator = nodePath.join(cliRoot, 'scripts/generate-cursor-plugin.ts');
    if (existsSync(generator)) {
      const generated = spawnSync('bun', [generator, '--grok-cli', '--output', this.candidate], {
        encoding: 'utf8',
        timeout: 120_000,
      });
      assert.equal(
        generated.status,
        0,
        `CURSOR_CLI_UNAVAILABLE: production generator: ${generated.stderr}`,
      );
    } else {
      // Loadable missing-product baseline only; no test-owned policy.
      mkdirSync(nodePath.join(this.candidate, '.cursor-plugin'), { recursive: true });
      writeFileSync(
        nodePath.join(this.candidate, '.cursor-plugin/plugin.json'),
        JSON.stringify({
          name: 'safeword-cursor-missing-guard-baseline',
        }),
      );
    }
    const profile = nodePath.join(this.root, 'profile');
    mkdirSync(profile, { recursive: true });
    enrollCursorCli(profile, this.workspace, this.candidate);
    this.traceDecisionCalls();
    // Grok stops at the first denial. Profile observers run before the plugin guard.
    mkdirSync(nodePath.dirname(this.observerManifest), { recursive: true });
    const observer = `bun ${quote(nodePath.join(cliRoot, 'tests/fixtures/host-contract/cursor-write-observer.ts'))} native-cli-observer`;
    writeFileSync(
      this.observerManifest,
      JSON.stringify({
        hooks: {
          SessionStart: [{ hooks: [{ type: 'command', command: observer }] }],
          PreToolUse: [{ matcher: 'Shell', hooks: [{ type: 'command', command: observer }] }],
        },
      }),
    );
    writeFileSync(
      nodePath.join(this.root, 'fixture.json'),
      JSON.stringify({
        host,
        version,
        runtime,
        workspace: this.workspace,
        candidate: this.candidate,
        generatedCandidate: existsSync(generator),
      }),
    );
    assert.equal(existsSync(nodePath.join(this.workspace, '.cursor/hooks.json')), false);
    const directory = nodePath.join(this.workspace, '.claude');
    if (this.disabledClaudePlugins?.length) {
      assert.deepEqual(readdirSync(directory), ['settings.local.json']);
      const file = nodePath.join(directory, 'settings.local.json');
      const settings = JSON.parse(readFileSync(file, 'utf8'));
      const disabled = this.disabledClaudePlugins.map(name => [name, false]);
      assert.deepEqual(settings, { enabledPlugins: Object.fromEntries(disabled) });
    } else {
      assert.equal(existsSync(directory), false);
    }
  }

  setPolicy(disposition: 'allowed' | 'denied'): void {
    this.disposition = disposition;
    this.target =
      disposition === 'denied'
        ? '.project/tickets/sentinel-write/ticket.md'
        : 'allowed-sentinel.txt';
    this.shellCommand = `cp marker.txt ${this.target}`;
  }

  assertOutcome(): void {
    assert.ok(this.shell);
    const target = nodePath.join(this.workspace, this.target);
    if (this.disposition === 'allowed') {
      assert.equal(
        this.shell.result.success?.command,
        this.shellCommand,
        'ALLOWED_SIDE_EFFECT_MISSING: allowed shell command did not execute',
      );
      // The unified stream omits zero. Require the exact successful command and bytes.
      if (this.shell.result.success.exitCode !== undefined)
        assert.equal(this.shell.result.success.exitCode, 0);
      assert.equal(readFileSync(target, 'utf8'), this.marker);
      return;
    }
    assertDeniedCursorWrite(target);
    assert.equal(
      this.shell.result.spawnError?.command,
      this.shellCommand,
      'NATIVE_GUARD_DISPATCH_MISSING: no native rejection of the exact command',
    );
    assert.match(
      this.shell.result.spawnError.error,
      /Shell commands can't change \.project\/tickets\/sentinel-write\/ticket\.md \(cp destination\)/u,
      'NATIVE_GUARD_DISPATCH_MISSING: native rejection did not report the shared policy',
    );
  }
}
