import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { verificationTree } from '../../templates/hooks/lib/test-runner.js';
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
): Check {
  const plan = renderShellPlan(entries, name);
  if (!plan) return { name, status: 'skipped', exitCode: 0, stdout: '', stderr: '' };
  return run(cwd, name, ['-c', plan]);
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
  if (!canInitializeGit())
    findings.push({
      code: 'LOCAL_EVIDENCE_LIMITS',
      severity: 'warning',
      message:
        'Local environment cannot run git init in temp dirs. Confirm affected failures outside this environment.',
    });
  return (['verify', 'bdd', 'build', 'typecheck', 'deps'] as const).map((name): Check => {
    try {
      if (name === 'typecheck') return runTypecheck(cwd);
      return runPlan(cwd, name);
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
  const needsAttention = findings.length > 0 || checks.every(c => c.status === 'skipped');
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
