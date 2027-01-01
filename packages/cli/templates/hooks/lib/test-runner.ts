/**
 * Test runner utilities for the stop hook.
 *
 * The per-language test command is resolved by the single source of truth —
 * `safeword project test-plan --kind test --json` — not duplicated here. This hook only
 * executes the resolved test and acceptance commands with per-command timeouts.
 *
 * Shipped hooks cannot import safeword code, so we reach the resolver via the
 * CLI, found through the shared Safeword CLI lookup (lib/safeword-cli.ts).
 * Installed projects should keep Safeword locally resolvable; the bunx fallback
 * needs either a warm package cache or network and fails closed when neither is available.
 */

import { execSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { resolveNamespaceRoot } from './namespace-root.js';
import { safewordCli } from './safeword-cli.js';
import { projectEnvironment } from './project-directory.js';

type TestCommand = {
  /** Label for output/diagnostics (the runner or script name). */
  script: string;
  dependencyKey?: string;
  /** Concrete shell command to execute. */
  command: string;
  /** Directory to run the command in (the resolved entry's cwd). */
  cwd: string;
  /** False when the plan is visible but its required runner is unavailable. */
  available: boolean;
  /** Human-readable fail-closed diagnostic for an unavailable runner. */
  unavailableReason?: string;
  /** Resolver lane that owns execution policy such as the longer BDD timeout. */
  kind: 'test' | 'bdd';
};

/** One entry of the schema-1 `safeword project test-plan --json` result envelope. */
interface PlanEntry {
  language: string;
  cwd: string;
  command: string;
  runner: string;
  available: boolean;
  unavailableReason?: string;
}

interface TestPlanEnvelope {
  schema_version: 1;
  data?: {
    plan?: PlanEntry[];
    bddPlan?: PlanEntry[];
    dependencies?: { key?: string; error?: string };
  };
}

type TestPlanResolution =
  | { ok: true; commands: TestCommand[]; includesBdd?: boolean }
  | { ok: false; reason: string; dependenciesInvalid?: boolean };

export interface TestResult {
  /** Whether tests passed (exit code 0). */
  passed: boolean;
  /** Truncated output from the test run. */
  output: string;
  /** true if no test command was found — caller should skip, not block. */
  skipped: boolean;
  /** true when the canonical test-plan command failed or returned invalid output. */
  resolutionFailed?: boolean;
  dependenciesInvalid?: boolean;
  /**
   * true when a command failed because its binary was not found (exit 127 /
   * "command not found") — an environment problem (uninstalled toolchain), not a
   * red test. Lets the caller surface an install recovery instead of "tests
   * failed". (Issue #325.)
   */
  toolchainMissing?: boolean;
}

/** Fast feedback cap for test-plan commands (60 seconds). */
const TEST_TIMEOUT_MS = 60_000;

/**
 * The explicit acceptance lane can be materially slower than its unit-test
 * counterpart: the dogfood suite passed in about twelve minutes on a busy host.
 * Native completion callbacks allow forty minutes for this lane, fast tests,
 * plan resolution and (on Codex) bounded retrospective work.
 */
const BDD_TEST_TIMEOUT_MS = 20 * 60_000;

/** Resolve the bounded execution budget for a planned test command. */
export function timeoutMsForTestCommand(kind: TestCommand['kind']): number {
  return kind === 'bdd' ? BDD_TEST_TIMEOUT_MS : TEST_TIMEOUT_MS;
}

/** `mise config ls` and `mise bin-paths` only read configuration; they never install. */
const MISE_TIMEOUT_MS = 10_000;

/** Lines of `mise` diagnostics kept in the pin-fallback note. */
const MAX_NOTE_LINES = 3;

/** Maximum lines of test output to inject into the block reason. */
const MAX_OUTPUT_LINES = 30;

/** Maximum characters of test output to inject into the block reason. */
const MAX_OUTPUT_CHARS = 3000;

interface ToolchainEnvironment {
  environment: NodeJS.ProcessEnv;
  /** Why mise could not apply the project's pins. */
  note?: string;
}

type MiseResult = { ok: true; stdout: string } | { ok: false; missing: boolean; detail: string };

function runMise(projectDirectory: string, command: string[]): MiseResult {
  const result = spawnSync('mise', ['-C', projectDirectory, ...command], {
    encoding: 'utf8',
    timeout: MISE_TIMEOUT_MS,
  });
  if (!result.error && result.status === 0) return { ok: true, stdout: result.stdout };
  const missing = (result.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
  // Kept short: the detail sits outside the output truncation budget.
  const detail = (
    result.stderr?.trim() ||
    result.error?.message ||
    `mise ${command.join(' ')} exited ${result.status}`
  )
    .split('\n')
    .slice(0, MAX_NOTE_LINES)
    .join('\n');
  return { ok: false, missing, detail };
}

/**
 * Collect tool names only from mise configs within this project. mise also loads
 * parent and global configs; those are the user's defaults, not the project's pins. Asking mise
 * covers every file name it supports (`mise.local.toml`, `mise.<env>.toml`, `.tool-versions`, …).
 */
function projectPinnedTools(projectDirectory: string, configList: string): string[] {
  const projectRoot = realpathSync(projectDirectory);
  const configs = JSON.parse(configList) as { path?: unknown; tools?: unknown }[];
  return configs.flatMap(config =>
    typeof config.path === 'string' &&
    config.path.startsWith(projectRoot + path.sep) &&
    Array.isArray(config.tools)
      ? config.tools.filter((tool): tool is string => typeof tool === 'string')
      : [],
  );
}

/**
 * The hook inherits the agent host's PATH, which can lead to a different runtime than the project
 * pins: the Claude desktop app's Bun 1.3.14 cannot read a lockfileVersion 3 bun.lock that the
 * pinned Bun 1.4.4 writes. When the project pins tools with mise, put the pinned tool directories
 * ahead of the inherited PATH, as `mise exec` and a project's own pinned git hooks do. A project
 * that pins nothing keeps its PATH, so a global mise default never changes it.
 */
function pinnedToolchainEnvironment(projectDirectory: string): ToolchainEnvironment {
  const environment = process.env;
  const notApplied = (detail: string): ToolchainEnvironment => ({
    environment,
    note: `Pinned toolchain not applied. Using the inherited PATH. ${detail}`,
  });
  const configList = runMise(projectDirectory, ['config', 'ls', '--json']);
  // No mise installed: nothing can honor a pin, and the PATH stays as it was.
  if (!configList.ok) return configList.missing ? { environment } : notApplied(configList.detail);
  let pinnedTools: string[];
  try {
    pinnedTools = projectPinnedTools(projectDirectory, configList.stdout);
    if (pinnedTools.length === 0) return { environment };
  } catch (error) {
    return notApplied(`Unreadable mise config list: ${(error as Error).message}`);
  }
  const binPaths = runMise(projectDirectory, ['bin-paths']);
  if (!binPaths.ok) return notApplied(binPaths.detail);
  const pinnedDirectories = binPaths.stdout
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
  const pinnedEnvironment: NodeJS.ProcessEnv = {
    ...environment,
    PATH: [...pinnedDirectories, environment.PATH].filter(Boolean).join(path.delimiter),
  };
  // Go can find its own installation. A host GOROOT can pair the pinned compiler with another SDK.
  if (
    pinnedTools.includes('go') &&
    environment.GOROOT &&
    !pinnedDirectories.includes(path.join(environment.GOROOT, 'bin'))
  ) {
    delete pinnedEnvironment.GOROOT;
  }
  return { environment: pinnedEnvironment };
}

/**
 * Resolve the safeword CLI invocation. `SAFEWORD_CLI` (a path to cli.js/cli.ts run
 * via bun) overrides for tests/dev; otherwise the shared Safeword CLI lookup.
 */
function safewordCliCommand(cwd: string): [string, ...string[]] | undefined {
  const override = process.env.SAFEWORD_CLI;
  if (override) return ['bun', override];
  const cli = safewordCli(cwd);
  return cli === undefined ? undefined : [cli.command, ...cli.args];
}

/**
 * Ask `safeword project test-plan` for the project's test commands. Unavailable entries remain
 * visible and fail closed without being executed. Resolver failures remain distinct from a valid
 * empty plan so the completion gate does not penalize projects that genuinely have no tests.
 */
function resolvePlanCommands(
  cwd: string,
  kind: 'test' | 'bdd',
  environment: NodeJS.ProcessEnv,
): TestPlanResolution {
  const cli = safewordCliCommand(cwd);
  if (cli === undefined) {
    return {
      ok: false,
      reason: 'Test plan could not be resolved: no Safeword CLI for this project.',
    };
  }
  const result = spawnSync(
    cli[0],
    [...cli.slice(1), 'project', 'test-plan', '--kind', kind, '--json', cwd],
    {
      encoding: 'utf8',
      timeout: TEST_TIMEOUT_MS,
      env: {
        ...projectEnvironment(cwd, environment),
        SAFEWORD_NO_UPDATE_CHECK: '1',
        SAFEWORD_CHECK_TEST_DEPENDENCIES: '1',
      },
    },
  );
  if (result.error || !result.stdout) {
    const detail = result.stderr?.trim() || result.error?.message || `exited ${result.status}`;
    return { ok: false, reason: `Test plan could not be resolved: ${detail}` };
  }
  try {
    const envelope = JSON.parse(result.stdout) as TestPlanEnvelope;
    if (envelope.schema_version !== 1 || !Array.isArray(envelope.data?.plan)) {
      return { ok: false, reason: 'Test plan could not be resolved: invalid response.' };
    }
    const { plan, bddPlan, dependencies: evidence } = envelope.data;
    if (bddPlan !== undefined && !Array.isArray(bddPlan)) {
      return { ok: false, reason: 'Test plan could not be resolved: invalid acceptance plan.' };
    }
    const entries = [...plan, ...(bddPlan ?? [])];
    const invalidEntry = entries.find(
      entry =>
        typeof entry.command !== 'string' ||
        entry.command.trim().length === 0 ||
        typeof entry.cwd !== 'string' ||
        entry.cwd.trim().length === 0 ||
        typeof entry.runner !== 'string' ||
        entry.runner.trim().length === 0 ||
        typeof entry.language !== 'string' ||
        entry.language.trim().length === 0 ||
        typeof entry.available !== 'boolean',
    );
    if (invalidEntry) {
      return { ok: false, reason: 'Test plan could not be resolved: invalid plan entry.' };
    }
    const unavailableWithoutReason = entries.find(
      entry => !entry.available && !entry.unavailableReason,
    );
    if (unavailableWithoutReason) {
      return {
        ok: false,
        reason: 'Test plan could not be resolved: unavailable runner has no diagnostic.',
      };
    }
    // The resolver exits nonzero to flag unavailable runners; any other failed run
    // (an error exit, or a signal) must not pass as a valid plan.
    const failedRun = result.signal !== null || result.status !== 0;
    if (failedRun && entries.every(entry => entry.available)) {
      const detail =
        result.signal === null ? `exited ${result.status}` : `killed by ${result.signal}`;
      return { ok: false, reason: `Test plan could not be resolved: ${detail}.` };
    }
    const needsEvidence = entries.some(
      entry =>
        entry.language === 'javascript' &&
        entry.available &&
        ['npm', 'pnpm', 'yarn', 'bun'].includes(entry.runner),
    );
    if (needsEvidence && (evidence?.error || typeof evidence?.key !== 'string' || !evidence.key)) {
      return {
        ok: false,
        dependenciesInvalid: true,
        reason:
          evidence?.error ||
          'Cannot verify test dependencies. Update the Safeword CLI and retry after a clean install.',
      };
    }
    return {
      ok: true,
      includesBdd: bddPlan !== undefined,
      commands: entries.map((entry, index) => ({
        script: entry.runner,
        dependencyKey: entry.language === 'javascript' ? evidence?.key : undefined,
        command: entry.command,
        cwd: entry.cwd,
        available: entry.available,
        unavailableReason: entry.unavailableReason,
        kind: index < plan.length ? kind : 'bdd',
      })),
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'invalid JSON';
    return { ok: false, reason: `Test plan could not be resolved: ${detail}` };
  }
}

/** Resolved unit/native and acceptance suites, both owned by test-plan. */
function getTestCommands(cwd: string, environment: NodeJS.ProcessEnv): TestPlanResolution {
  const tests = resolvePlanCommands(cwd, 'test', environment);
  if (!tests.ok || tests.includesBdd) return tests;
  // Older resolvers return a single lane per request.
  const acceptance = resolvePlanCommands(cwd, 'bdd', environment);
  if (!acceptance.ok) return acceptance;
  return { ok: true, commands: [...tests.commands, ...acceptance.commands] };
}

function formatCommandOutput(testCommand: TestCommand, output: string): string {
  const trimmed = output.trimEnd();
  return [`$ ${testCommand.command}`, trimmed].filter(Boolean).join('\n');
}

/**
 * Truncate output to the last N lines and at most M characters.
 * Test failures print the summary at the end — we want the tail.
 */
function truncateOutput(output: string): string {
  const lines = output.trimEnd().split('\n');
  const tail = lines.slice(-MAX_OUTPUT_LINES).join('\n');
  if (tail.length <= MAX_OUTPUT_CHARS) return tail;
  // Character cap: take the last MAX_OUTPUT_CHARS characters
  return '...(truncated)\n' + tail.slice(-MAX_OUTPUT_CHARS);
}

/**
 * Test commands are application processes, not hook children. A Codex Stop
 * handler carries its own runtime identity, project root, and plugin routes;
 * forwarding them overrides the projects and runtimes tests create for themselves.
 */
function testSubprocessEnvironment(toolchain: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const environment = { ...toolchain };
  delete environment.SAFEWORD_AGENT_RUNTIME;
  delete environment.CODEX_THREAD_ID;
  delete environment.ANTIGRAVITY_CONVERSATION_ID;
  delete environment.CLAUDE_PROJECT_DIR;
  delete environment.CLAUDE_PLUGIN_ROOT;
  delete environment.SAFEWORD_PLUGIN_CLI;
  delete environment.SAFEWORD_PACKAGED_CONTEXT_PATH;
  return environment;
}

function runSingleTestCommand(
  testCommand: TestCommand,
  toolchain: NodeJS.ProcessEnv,
): {
  passed: boolean;
  output: string;
  toolchainMissing?: boolean;
} {
  if (!testCommand.available) {
    return {
      passed: false,
      output: testCommand.unavailableReason ?? `${testCommand.script} is not installed.`,
      toolchainMissing: true,
    };
  }
  const timeoutMs = timeoutMsForTestCommand(testCommand.kind);
  try {
    const output = execSync(testCommand.command, {
      cwd: testCommand.cwd,
      timeout: timeoutMs,
      stdio: 'pipe',
      encoding: 'utf8',
      env: testSubprocessEnvironment(toolchain),
    });
    return { passed: true, output: formatCommandOutput(testCommand, output) };
  } catch (error) {
    const err = error as NodeJS.ErrnoException & {
      status?: number;
      stdout?: string;
      stderr?: string;
      killed?: boolean;
    };

    if (err.code === 'ETIMEDOUT' || err.killed) {
      return {
        passed: false,
        output: `$ ${testCommand.command}\n${testCommand.script} timed out after ${
          timeoutMs / 1000
        }s — tests may be too slow or the runner hung.`,
      };
    }

    const combined = (err.stdout ?? '') + (err.stderr ?? '');
    // Exit 127 (or a shell "command not found") means the runner binary is
    // absent — an uninstalled toolchain, not a failing test.
    const toolchainMissing = err.status === 127 || /command not found|: not found/i.test(combined);
    return {
      passed: false,
      output: formatCommandOutput(
        testCommand,
        combined || `${testCommand.script} exited with non-zero status`,
      ),
      toolchainMissing,
    };
  }
}

/**
 * A pin that could not be applied explains a failure that would otherwise look like a red test,
 * so it leads the output outside the tail-only truncation budget, which would drop it.
 */
function withToolchainNote(note: string | undefined, output: string): string {
  return note === undefined ? output : `${note}\n\n${output}`;
}

/** Pass record kept in the git directory, so writing it never changes the fingerprinted tree. */
const PASS_RECORD_NAME = 'safeword-test-pass.json';

/** Where a passing run is recorded, and the key a later run must match to reuse it. */
interface PassFingerprint {
  recordPath: string;
  key: string;
}

function realpathOrSelf(target: string): string {
  try {
    return realpathSync(target);
  } catch {
    return target;
  }
}

function gitOutput(cwd: string, arguments_: string[], environment?: NodeJS.ProcessEnv) {
  const result = spawnSync('git', arguments_, {
    cwd,
    encoding: 'utf8',
    env: environment ?? process.env,
    // Room to list a large repository's index; the 1 MB default would fail it.
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  return result.status === 0 ? result.stdout.trim() : undefined;
}

/**
 * Pathspecs for tracked files that .gitignore matches and that still exist. They are still
 * code, but `git add --all` into an empty index skips them.
 */
function ignoredTrackedPathspecs(cwd: string, pathspec: string[]): string[] | undefined {
  const listed = (flags: string[]) =>
    gitOutput(cwd, ['ls-files', '-z', '--full-name', ...flags, '--', ...pathspec])
      ?.split('\0')
      .filter(Boolean);
  const ignoredTracked = listed(['--cached', '--ignored', '--exclude-standard']);
  const deleted = listed(['--deleted']);
  if (ignoredTracked === undefined || deleted === undefined) return undefined;
  const deletedFiles = new Set(deleted);
  return ignoredTracked
    .filter(file => !deletedFiles.has(file))
    .map(file => `:(top,literal)${file}`);
}

/**
 * Hash the working tree as git would commit it (tracked edits plus untracked,
 * non-ignored files) together with the resolved commands. Built in a fresh scratch
 * index so the user's staging area is untouched and nothing it caches or flags
 * (timestamps, assume-unchanged, skip-worktree) can hide an edit. The namespace root
 * is left out: writing verify.md or a work-log entry must not void a pass on
 * unchanged code. Returns undefined outside git or on any git failure, which
 * simply means "always run".
 */
function passFingerprint(cwd: string, commands: TestCommand[]): PassFingerprint | undefined {
  const recordPath = passRecordPath(cwd);
  if (recordPath === undefined) return undefined;

  // `:/` is the whole repository from any subdirectory; the exclusion is relative to cwd and
  // literal, so a configured root such as `*` names a folder rather than a pattern.
  // Compare real paths so a symlinked temp directory (macOS /var) still matches.
  const namespaceRoot = path.relative(
    realpathOrSelf(cwd),
    realpathOrSelf(resolveNamespaceRoot(cwd)),
  );
  const pathspec =
    namespaceRoot === '' || namespaceRoot.startsWith('..')
      ? [':/']
      : [':/', `:(exclude,literal)${namespaceRoot}`];
  const forced = ignoredTrackedPathspecs(cwd, pathspec);
  if (forced === undefined) return undefined;

  const contents = workingTreeDigest(cwd, pathspec, forced);
  if (contents === undefined) return undefined;
  const planned = commands.map(({ command, cwd: directory, kind, dependencyKey }) => [
    command,
    directory,
    kind,
    dependencyKey,
  ]);
  const key = createHash('sha256').update(JSON.stringify({ contents, planned })).digest('hex');
  return { recordPath, key };
}

/**
 * Every fingerprinted file's mode, path and raw content hash. A scratch index (empty, so stale
 * index flags cannot hide an edit) lists the files git would commit; their bytes are then hashed
 * with `--no-filters`, so no attribute, line-ending rule or clean filter can make an edit look
 * unchanged. Undefined on any git failure, or when a submodule is present: git records a
 * submodule only by its commit, so uncommitted edits inside one would go unseen.
 */
function workingTreeDigest(cwd: string, pathspec: string[], forced: string[]): string | undefined {
  const scratch = mkdtempSync(path.join(tmpdir(), 'safeword-fingerprint-'));
  try {
    const environment = { ...process.env, GIT_INDEX_FILE: path.join(scratch, 'index') };
    if (gitOutput(cwd, ['add', '--all', '--', ...pathspec], environment) === undefined) {
      return undefined;
    }
    if (
      forced.length > 0 &&
      gitOutput(cwd, ['add', '--force', '--', ...forced], environment) === undefined
    ) {
      return undefined;
    }
    // Root-relative paths, hashed from the root, so a project below it resolves them correctly.
    // `--show-cdup` is the root relative to cwd ('' at the root); this only resolves git's paths.
    const cdup = gitOutput(cwd, ['rev-parse', '--show-cdup']);
    const root = cdup === undefined ? undefined : path.resolve(cwd, cdup);
    const entries = gitOutput(
      cwd,
      ['ls-files', '--stage', '--full-name', '-z', '--', ':/'],
      environment,
    );
    if (root === undefined || entries === undefined) return undefined;
    return rawContentDigest(root, entries.split('\0').filter(Boolean));
  } finally {
    rmSync(scratch, { force: true, recursive: true });
  }
}

/**
 * Hash staged entries (`<mode> <blob> <stage>\t<path>`) by their unfiltered bytes as well as
 * their staged blob. A symlink's blob is its target text, which git never filters.
 */
function rawContentDigest(root: string, entries: string[]): string | undefined {
  const parsed = entries.map(entry => {
    const tab = entry.indexOf('\t');
    const [mode = '', blob = ''] = entry.slice(0, tab).split(' ');
    return { mode, blob, file: entry.slice(tab + 1) };
  });
  // --stdin-paths reads one path per line and decodes a leading quote, so such names fail closed.
  const unreadable = ({ mode, file }: { mode: string; file: string }) =>
    mode === '160000' || file.includes('\n') || file.startsWith('"');
  if (parsed.some(unreadable)) return undefined;

  const regular = parsed.filter(({ mode }) => mode !== '120000');
  const hashed = spawnSync('git', ['hash-object', '--no-filters', '--stdin-paths'], {
    cwd: root,
    encoding: 'utf8',
    input: regular.map(({ file }) => file).join('\n'),
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const rawBlobs = hashed.status === 0 ? hashed.stdout.trim().split('\n') : [];
  if (regular.length > 0 && rawBlobs.length !== regular.length) return undefined;

  const digest = createHash('sha256');
  let next = 0;
  for (const { mode, blob, file } of parsed) {
    // The staged blob stays in the key too, so a misread path cannot hide an edit.
    const raw = mode === '120000' ? blob : rawBlobs[next++];
    digest.update(`${mode} ${blob} ${raw} ${file}\0`);
  }
  return digest.digest('hex');
}

/** The time of an earlier pass on this exact fingerprint, if one was recorded. */
function recordedPass(fingerprint: PassFingerprint): string | undefined {
  try {
    const record = JSON.parse(readFileSync(fingerprint.recordPath, 'utf8')) as {
      key?: unknown;
      passedAt?: unknown;
    };
    return record.key === fingerprint.key && typeof record.passedAt === 'string'
      ? record.passedAt
      : undefined;
  } catch {
    return undefined;
  }
}

function recordPass(fingerprint: PassFingerprint): void {
  try {
    writeFileSync(
      fingerprint.recordPath,
      `${JSON.stringify({ key: fingerprint.key, passedAt: new Date().toISOString() })}\n`,
    );
  } catch (error) {
    // Losing the record only costs a re-run next time; it must not fail a green gate.
    console.error(`[test-runner] could not record the passing run: ${String(error)}`);
  }
}

function passRecordPath(cwd: string): string | undefined {
  return gitOutput(cwd, ['rev-parse', '--path-format=absolute', '--git-path', PASS_RECORD_NAME]);
}

function invalidatePass(cwd: string): void {
  const file = passRecordPath(cwd);
  if (!file) return;
  try {
    rmSync(file, { force: true });
  } catch (error) {
    console.error(`[test-runner] could not remove the stale pass: ${String(error)}`);
  }
}

function invalidDependencies(cwd: string, output: string, note: string | undefined): TestResult {
  invalidatePass(cwd);
  return {
    passed: false,
    skipped: false,
    dependenciesInvalid: true,
    output: withToolchainNote(note, output),
  };
}

/**
 * Run the project's test suite and return the result.
 *
 * - Resolves unit/native and acceptance commands from `safeword project test-plan`.
 * - Resolves and runs them with the project's mise-pinned tools first on PATH, when it pins any.
 * - Uses execSync for synchronous execution with a configured timeout.
 * - Returns skipped=true if no runnable command was found (caller should not block).
 */
export function runTests(cwd: string): TestResult {
  const toolchain = pinnedToolchainEnvironment(cwd);
  const resolution = getTestCommands(cwd, toolchain.environment);
  if (!resolution.ok) {
    if (resolution.dependenciesInvalid)
      return invalidDependencies(cwd, resolution.reason, toolchain.note);
    return {
      passed: false,
      output: withToolchainNote(toolchain.note, truncateOutput(resolution.reason)),
      skipped: false,
      resolutionFailed: true,
    };
  }
  const { commands } = resolution;
  if (commands.length === 0) {
    return { passed: true, output: withToolchainNote(toolchain.note, ''), skipped: true };
  }

  // A missing runner must fail closed below, so an earlier pass never stands in for it.
  const allAvailable = commands.every(command => command.available);
  if (!allAvailable) invalidatePass(cwd);
  const fingerprint = allAvailable ? passFingerprint(cwd, commands) : undefined;
  const earlierPass = fingerprint === undefined ? undefined : recordedPass(fingerprint);
  if (earlierPass !== undefined) {
    return {
      passed: true,
      output: `Tests already passed at ${earlierPass} on this unchanged tree; skipped the re-run.`,
      skipped: false,
    };
  }

  const outputs: string[] = [];
  const failureOutputs: string[] = [];
  const unavailableDiagnostics: string[] = [];
  let passed = true;
  let toolchainMissing = false;

  for (const testCommand of commands) {
    const result = runSingleTestCommand(testCommand, toolchain.environment);
    outputs.push(result.output);
    if (!result.passed) failureOutputs.push(result.output);
    if (!testCommand.available) unavailableDiagnostics.push(result.output);
    passed &&= result.passed;
    toolchainMissing ||= result.toolchainMissing === true;
  }

  // A later successful suite's progress output must not erase the failure.
  const truncatedOutput = truncateOutput([...outputs, ...failureOutputs].join('\n\n'));
  const omittedDiagnostics = unavailableDiagnostics.filter(
    diagnostic => !truncatedOutput.includes(diagnostic),
  );
  const output =
    omittedDiagnostics.length === 0
      ? truncatedOutput
      : truncateOutput(`${truncatedOutput}\n\n${omittedDiagnostics.join('\n')}`);

  // A successful script can change ignored packages. Recheck before accepting its result.
  if (passed && commands.some(command => command.dependencyKey)) {
    const after = getTestCommands(cwd, toolchain.environment);
    if (!after.ok) return invalidDependencies(cwd, after.reason, toolchain.note);
    if (!isDeepStrictEqual(after.commands, commands)) {
      return invalidDependencies(
        cwd,
        'Test commands or dependencies changed during the run. Check the installation and retry.',
        toolchain.note,
      );
    }
  } else if (toolchainMissing) invalidatePass(cwd);

  // Record only when the suite left the tree as it found it: a run that rewrote source
  // validated different code than the fingerprint names.
  if (
    passed &&
    fingerprint !== undefined &&
    passFingerprint(cwd, commands)?.key === fingerprint.key
  ) {
    recordPass(fingerprint);
  }

  return {
    passed,
    output: withToolchainNote(toolchain.note, output),
    skipped: false,
    ...(toolchainMissing ? { toolchainMissing: true } : {}),
  };
}
