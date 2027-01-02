import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import {
  clearRecordedPass,
  gateTestEnvironment,
  passFingerprint,
  type RecordedCommand,
  recordPassIfUnchanged,
} from '../../templates/hooks/lib/test-runner.js';
import { type CliResult, createResult, type Finding } from '../cli-protocol/result.js';
import { renderShellPlan } from '../test-plan/render.js';
import { type PlanEntry, type PlanKind, resolveTestPlan } from '../test-plan/resolve.js';
import { packagedCliPath, packageRoot } from '../utils/package-paths.js';
import { validatePersonaReference } from '../utils/personas.js';

interface Check {
  name: string;
  status: 'completed' | 'failed' | 'skipped';
  exitCode: number;
  stdout: string;
  stderr: string;
}

function run(
  cwd: string,
  name: string,
  args: string[],
  env = process.env,
  timeout?: number,
): Check {
  const result = spawnSync('bash', args, {
    cwd,
    env,
    encoding: 'utf8',
    timeout,
    maxBuffer: 16 * 1024 * 1024,
  });
  const exitCode = result.error ? 1 : (result.status ?? 1);
  return {
    name,
    status: exitCode === 0 ? 'completed' : 'failed',
    exitCode,
    stdout: result.stdout ?? '',
    stderr: [result.stderr, result.error?.message, result.signal].filter(Boolean).join('\n'),
  };
}

function canInitializeGit(): boolean {
  let temporary: string | undefined;
  try {
    temporary = mkdtempSync(nodePath.join(tmpdir(), 'safeword-verify-'));
    return spawnSync('git', ['init', temporary], { stdio: 'ignore' }).status === 0;
  } catch {
    return false;
  } finally {
    if (temporary) rmSync(temporary, { recursive: true, force: true });
  }
}

/**
 * Limit for the gate's own test command. Verify did not run it before, so a `test` script that
 * watches files must not leave verify waiting forever.
 */
const GATE_TEST_TIMEOUT_MS = 5 * 60_000;

const VERIFY_LANES = ['verify', 'test', 'bdd', 'build', 'typecheck', 'deps'] as const;

interface Lane {
  name: (typeof VERIFY_LANES)[number];
  /** What to run; absent when the plan could not be resolved. */
  plan?: PlanEntry[];
  error?: unknown;
  /** The commands from this lane that the Done gate runs. */
  gateCommands: RecordedCommand[];
}

function verify(cwd: string, findings: Finding[], gateTestTimeoutMs: number): Check[] {
  // First, so an interruption at any point leaves no earlier pass behind.
  clearRecordedPass(cwd);
  if (!canInitializeGit())
    findings.push({
      code: 'LOCAL_EVIDENCE_LIMITS',
      severity: 'warning',
      message:
        'Local environment cannot run git init in temp dirs. Confirm affected failures outside this environment.',
    });

  const { environment, note } = gateTestEnvironment(cwd);
  if (note !== undefined)
    findings.push({ code: 'PINNED_TOOLS_NOT_APPLIED', severity: 'warning', message: note });
  const lanes = planLanes(cwd, environment);
  const gateCommands = lanes.flatMap(({ gateCommands: commands }) => commands);
  const fingerprint = gateCommands.length === 0 ? undefined : passFingerprint(cwd, gateCommands);

  const checks = lanes
    // Listed only when it has something to run: usually `verify` already covers it.
    .filter(({ name, plan }) => name !== 'test' || plan === undefined || plan.length > 0)
    .map(lane => runLane(cwd, lane, environment, gateTestTimeoutMs));

  // Any failed check leaves no record, so the Done gate runs the tests itself.
  if (
    fingerprint !== undefined &&
    checks.every(check => check.exitCode === 0) &&
    !recordPassIfUnchanged(cwd, gateCommands, fingerprint)
  ) {
    findings.push({
      code: 'TEST_PASS_NOT_SAVED',
      severity: 'info',
      message:
        'The checks passed, but the pass was not saved, so closing the ticket will run the tests ' +
        'again. Usually a check changed files: see `git status`, commit or ignore generated ' +
        'files, then run verify again.',
    });
  }
  return checks;
}

const identity = (entry: PlanEntry) => JSON.stringify([entry.command, entry.cwd]);

/**
 * Plan every check. The Done gate runs the `test` and `bdd` plans, while `verify` prefers the
 * project's full suite, so the two can name different commands (`test:done` and `test`, say).
 * One passing says nothing certain about the other, so the `test` lane runs each gate command
 * that `verify` does not run exactly.
 */
function planLanes(cwd: string, environment: NodeJS.ProcessEnv): Lane[] {
  const fullSuite = new Set<string>();
  return VERIFY_LANES.map((name): Lane => {
    try {
      const plan = resolveTestPlan(cwd, {
        kind: name,
        ...(runsTests(name) && { environment }),
      });
      if (name === 'verify') for (const entry of plan) fullSuite.add(identity(entry));
      const gateCommands =
        name === 'test' || name === 'bdd'
          ? plan.map(entry => ({ command: entry.command, cwd: entry.cwd, kind: name }))
          : [];
      return {
        name,
        plan: name === 'test' ? plan.filter(entry => !fullSuite.has(identity(entry))) : plan,
        gateCommands,
      };
    } catch (error) {
      return { name, error, gateCommands: [] };
    }
  });
}

/** Test lanes run in the Done gate's environment, so a pass here means what a pass there means. */
function runsTests(kind: PlanKind): boolean {
  return ['verify', 'test', 'bdd'].includes(kind);
}

function runLane(
  cwd: string,
  { name, plan, error }: Lane,
  environment: NodeJS.ProcessEnv,
  gateTestTimeoutMs: number,
): Check {
  if (plan === undefined) {
    return {
      name,
      status: 'failed',
      exitCode: 1,
      stdout: '',
      stderr: `Evidence generation failed: ${String(error)}`,
    };
  }
  const script = renderShellPlan(plan, name);
  if (!script) return { name, status: 'skipped', exitCode: 0, stdout: '', stderr: '' };
  if (name !== 'test')
    return run(cwd, name, ['-c', script], runsTests(name) ? environment : process.env);

  const started = Date.now();
  const check = run(cwd, name, ['-c', script], environment, gateTestTimeoutMs);
  if (check.exitCode === 0 || Date.now() - started < gateTestTimeoutMs) return check;
  const advice =
    `Stopped after ${gateTestTimeoutMs / 1000}s. The Done gate runs this command too. ` +
    'If it watches files, add a `test:done` script that runs the tests once.';
  return { ...check, stderr: [advice, check.stderr].filter(Boolean).join('\n') };
}

function collectPersonaFinding(cwd: string, line: string, findings: Finding[]): void {
  const code = /^Persona reference: ([A-Z][A-Z0-9]{1,5})$/u.exec(line)?.[1];
  if (code && validatePersonaReference(cwd, code).status !== 'valid') {
    findings.push({
      code: 'E009',
      severity: 'error',
      message: `Persona drift: code ${code} referenced in a spec but no matching entry in personas.md`,
    });
  }
}

function collectFindings(cwd: string, check: Check, findings: Finding[]): void {
  const lines = [check.stdout, check.stderr].join('\n').split('\n');
  for (const line of lines) {
    if (check.name === 'domains') collectPersonaFinding(cwd, line, findings);
    const match = /^\[([EW]\d{3})\] (.+)$/u.exec(line);
    if (match?.[1] && match[2])
      findings.push({
        code: match[1],
        message: match[2],
        severity: match[1].startsWith('E') ? 'error' : 'warning',
      });
    else if (
      line.includes('Manual evidence required:') ||
      line.startsWith('Architecture check failed to run:')
    )
      findings.push({ code: 'AUDIT_MANUAL_EVIDENCE', message: line, severity: 'warning' });
  }
}

export function runAuditSection(
  cwd: string,
  name: 'quality' | 'principles' | 'domains',
  env: NodeJS.ProcessEnv,
) {
  const script = nodePath.join(packageRoot(), 'templates/scripts/audit.sh');
  const check = run(cwd, name, [script, name], env);
  const findings: Finding[] = [];
  collectFindings(cwd, check, findings);
  return { check, findings };
}

function audit(cwd: string, findings: Finding[]): Check[] {
  const env = {
    ...process.env,
    SAFEWORD_RUNTIME: process.execPath,
    SAFEWORD_PLUGIN_CLI: packagedCliPath(),
  };
  const checks: Check[] = [];
  for (const name of ['quality', 'principles', 'domains'] as const) {
    const { check, findings: observations } = runAuditSection(cwd, name, env);
    checks.push(check);
    findings.push(...observations);
    // Never continue with a different scope when the requested base cannot be resolved.
    if (name === 'quality' && check.exitCode !== 0) break;
  }
  return checks;
}

export function runProjectChecks(
  cwd: string,
  action: 'audit' | 'verify',
  gateTestTimeoutMs = GATE_TEST_TIMEOUT_MS,
): CliResult {
  const findings: Finding[] = [];
  const checks =
    action === 'verify' ? verify(cwd, findings, gateTestTimeoutMs) : audit(cwd, findings);
  const failed = checks.filter(check => check.exitCode !== 0);
  const exitCode = failed[0]?.exitCode ?? (findings.some(f => f.severity === 'error') ? 1 : 0);
  const needsAttention =
    findings.some(f => f.severity !== 'info') || checks.every(c => c.status === 'skipped');
  const successState = needsAttention ? 'action_required' : 'healthy';
  return createResult({
    state: exitCode ? 'failed' : successState,
    exitCode,
    findings,
    errors: failed.map(check => ({
      code: 'PROJECT_CHECK_FAILED',
      message: `${check.name} exited ${check.exitCode}`,
      retryable: false,
      detail: check.stderr,
    })),
    presentation: {
      kind: 'raw',
      body: checks
        .map(check =>
          [`${check.name} — ${check.status}`, check.stdout, check.stderr]
            .filter(Boolean)
            .join('\n'),
        )
        .join('\n'),
    },
    data: { command: `project ${action}`, checks },
  });
}
