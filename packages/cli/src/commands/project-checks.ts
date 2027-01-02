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
  verificationTree,
} from '../../templates/hooks/lib/test-runner.js';
import {
  ignoredTypeScriptNames,
  invalidateTypecheck,
  recordTypecheckPass,
  typecheckScope,
} from '../../templates/hooks/lib/typecheck-evidence.js';
import { type CliResult, createResult, type Finding } from '../cli-protocol/result.js';
import { renderShellPlan } from '../test-plan/render.js';
import { type PlanKind, resolveTestPlan, typecheckScripts } from '../test-plan/resolve.js';
import { affectedTypechecks, checkAffectedProjects } from '../test-plan/typescript.js';
import { packagedCliPath, packageRoot } from '../utils/package-paths.js';
import { validatePersonaReference } from '../utils/personas.js';

interface Check {
  name: string;
  status: 'completed' | 'failed' | 'skipped';
  exitCode: number;
  stdout: string;
  stderr: string;
}

function run(cwd: string, name: string, args: string[], env = process.env): Check {
  const result = spawnSync('bash', args, {
    cwd,
    env,
    encoding: 'utf8',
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

function runPlan(
  cwd: string,
  name: PlanKind,
  entries = resolveTestPlan(cwd, { kind: name }),
  environment = process.env,
): Check {
  const plan = renderShellPlan(entries, name);
  if (!plan) return { name, status: 'skipped', exitCode: 0, stdout: '', stderr: '' };
  return run(cwd, name, ['-c', plan], environment);
}

function runTypecheck(cwd: string): Check {
  const scope = typecheckScope(cwd);
  if (!scope) return runPlan(cwd, 'typecheck');
  invalidateTypecheck(scope);
  const tree = verificationTree(cwd);
  if (!tree)
    throw new Error('Could not snapshot the TypeScript changes. Check Git status and retry.');
  const plan = resolveTestPlan(cwd, { kind: 'typecheck' });
  const affected = affectedTypechecks(cwd, scope.files, typecheckScripts(plan));
  // Replace only Safeword's own fallback for the same config. Keep every
  // configured command, including checks for other languages.
  const entries = plan.filter(
    entry =>
      entry.runner !== 'tsc' || !affected.projects.has(nodePath.join(entry.cwd, 'tsconfig.json')),
  );
  const result = runPlan(cwd, 'typecheck', entries);
  // Configured commands can create declarations on a clean checkout.
  const ignoredNames = ignoredTypeScriptNames(cwd);
  const { checked, failures, sources } = checkAffectedProjects(cwd, affected);
  const exitCode = result.exitCode || (failures.length > 0 ? 1 : 0);
  if (exitCode === 0) {
    if (verificationTree(cwd) !== tree)
      throw new Error('Files changed during typechecking. Run verification again.');
    recordTypecheckPass({ ...scope, ignoredNames }, { cwd, tree, sources });
  }
  return {
    name: 'typecheck',
    exitCode,
    status: exitCode === 0 ? 'completed' : 'failed',
    stdout: [result.stdout, ...checked].filter(Boolean).join('\n'),
    stderr: [result.stderr, ...failures].filter(Boolean).join('\n'),
  };
}

function verify(cwd: string, findings: Finding[]): Check[] {
  // First, so an interruption at any point leaves no earlier pass behind.
  clearRecordedPass(cwd);
  if (!canInitializeGit())
    findings.push({
      code: 'LOCAL_EVIDENCE_LIMITS',
      severity: 'warning',
      message:
        'Local environment cannot run git init in temp dirs. Confirm affected failures outside this environment.',
    });

  // Tests run in the Done gate's environment, so a pass here means what a pass there means.
  const { environment, note } = gateTestEnvironment(cwd);
  if (note !== undefined)
    findings.push({ code: 'PINNED_TOOLS_NOT_APPLIED', severity: 'warning', message: note });
  const gateCommands = planGateCommands(cwd, environment);
  const fingerprint = passFingerprint(cwd, gateCommands);

  const testsRun = new Set<string>();
  const checks = (['verify', 'bdd', 'build', 'typecheck', 'deps'] as const).map((name): Check => {
    const runsTests = name === 'verify' || name === 'bdd';
    try {
      if (name === 'typecheck') return runTypecheck(cwd);
      const plan = resolveTestPlan(cwd, { kind: name, ...(runsTests && { environment }) });
      if (runsTests) for (const entry of plan) testsRun.add(identity(entry));
      return runPlan(cwd, name, plan, runsTests ? environment : process.env);
    } catch (error) {
      return {
        name,
        status: 'failed',
        exitCode: 1,
        stdout: '',
        stderr: `Evidence generation failed: ${String(error)}`,
      };
    }
  });

  // Any failed check leaves no record, so the Done gate runs the tests itself.
  if (gateCommands.length === 0 || checks.some(check => check.exitCode !== 0)) return checks;
  const notRun = gateCommands.filter(command => !testsRun.has(identity(command)));
  if (notRun.length > 0) {
    const commands = notRun.map(({ command }) => `\`${command}\``).join(', ');
    reportUnsavedPass(findings, `Closing uses ${commands}, which verify does not run.`);
  } else if (fingerprint === undefined) {
    reportUnsavedPass(
      findings,
      'Safeword cannot tell whether the code changes here, as outside git or with submodules.',
    );
  } else if (!recordPassIfUnchanged(cwd, gateCommands, fingerprint)) {
    reportUnsavedPass(
      findings,
      'Usually a check changed files: see `git status`, commit or ignore generated files, then run verify again.',
    );
  }
  return checks;
}

const identity = ({ command, cwd }: Pick<RecordedCommand, 'command' | 'cwd'>) =>
  JSON.stringify([command, cwd]);

/**
 * The test commands the Done gate runs. `verify` prefers the project's full suite, so the two can
 * differ (`test:done` and `test`, say), and one passing says nothing certain about the other.
 */
function planGateCommands(cwd: string, environment: NodeJS.ProcessEnv): RecordedCommand[] {
  try {
    return (['test', 'bdd'] as const).flatMap(kind =>
      resolveTestPlan(cwd, { kind, environment }).map(entry => ({
        command: entry.command,
        cwd: entry.cwd,
        kind,
      })),
    );
  } catch {
    // No plan, no reusable pass: the checks below report why, and the gate resolves its own.
    return [];
  }
}

function reportUnsavedPass(findings: Finding[], reason: string): void {
  findings.push({
    code: 'TEST_PASS_NOT_SAVED',
    severity: 'info',
    message: `The checks passed, but closing the ticket will run its tests again. ${reason}`,
  });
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

export function runProjectChecks(cwd: string, action: 'audit' | 'verify'): CliResult {
  const findings: Finding[] = [];
  const checks = action === 'verify' ? verify(cwd, findings) : audit(cwd, findings);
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
