import { existsSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { parse } from 'jsonc-parser';

import {
  type DeclarationProof,
  isTypeScriptConfig,
} from '../../templates/hooks/lib/typecheck-evidence.js';
import {
  findTsconfigUp,
  isTypeScriptFile,
  TYPECHECK_BUDGET_MS,
} from '../../templates/hooks/lib/typecheck-gate.js';
import { toRepoRelativePath } from '../utils/repo-path.js';
import type { PlanEntry } from './resolve.js';
import { checkTypeScriptProject, typecheckCommand } from './typescript-compiler.js';

// Supplement plain project checks only. Build mode, framework commands and
// explicit project selections remain under the project's control.
const PLAIN_CHECKS = new Set([
  'tsc --noEmit',
  'tsc --noEmit --pretty',
  'tsc --noEmit --pretty true',
  'tsc --noEmit --pretty false',
]);

function configLinks(config: string) {
  const parsed = parse(readFileSync(config, 'utf8'), [], { allowTrailingComma: true }) ?? {};
  const directory = nodePath.dirname(config);
  const references: string[] = [];
  const entries = Array.isArray(parsed.references) ? parsed.references : [];
  for (const ref of entries) {
    if (typeof ref?.path !== 'string') continue;
    const path = nodePath.resolve(directory, ref.path);
    references.push(path.endsWith('.json') ? path : nodePath.join(path, 'tsconfig.json'));
  }
  const bases = [parsed.extends]
    .flat()
    .filter((base): base is string => typeof base === 'string' && base.startsWith('.'))
    .map(base => nodePath.resolve(directory, base.endsWith('.json') ? base : `${base}.json`));
  return { references, bases };
}

export function localTypecheck(
  cwd: string,
  workspace: string,
  script?: string,
): PlanEntry | undefined {
  if (script !== undefined && !PLAIN_CHECKS.has(script.trim().replaceAll(/\s+/gu, ' '))) {
    return undefined;
  }
  const config = nodePath.join(cwd, 'tsconfig.json');
  if (
    !existsSync(config) ||
    (script !== undefined && configLinks(config).references.length === 0)
  ) {
    return undefined;
  }

  const compiler = [cwd, workspace]
    .map(directory => nodePath.join(directory, 'node_modules/.bin/tsc'))
    .find(path => existsSync(path));
  // cwd is the member or its workspace root, so the relative binary path
  // consists only of parent steps and the fixed local bin suffix.
  const bin = compiler ? toRepoRelativePath(cwd, compiler) : 'node_modules/.bin/tsc';
  return {
    language: 'javascript',
    cwd,
    command: typecheckCommand(bin),
    runner: 'tsc',
    available: compiler !== undefined,
  };
}

// Reach the library through its callers even when the solution only names
// the top-level apps. Let the compiler diagnose missing and circular links.
function solutionConfigs(root: string): Set<string> {
  const configs = new Set<string>();
  const pending = [root];
  const directory = nodePath.dirname(root);
  while (pending.length > 0) {
    const config = pending.pop();
    if (!config || configs.has(config)) continue;
    configs.add(config);
    if (!existsSync(config)) continue;
    const { references, bases } = configLinks(config);
    for (const path of [...references, ...bases]) {
      if (path.startsWith(directory + nodePath.sep)) pending.push(path);
    }
  }
  return configs;
}

// A successful package script can have checked a different workspace. Use
// the local compiler's program to establish which changed inputs it saw.
export function affectedTypechecks(cwd: string, files: string[]) {
  const projects = new Map<string, string[]>();
  const uncovered: string[] = [];
  const root = nodePath.join(cwd, 'tsconfig.json');
  const linked = solutionConfigs(root);
  for (const file of files) {
    const absolute = nodePath.resolve(cwd, file);
    let config =
      isTypeScriptConfig(file) && existsSync(absolute) ? absolute : findTsconfigUp(cwd, file);
    if (!config) {
      uncovered.push(file);
      continue;
    }
    // A solution checks both the edited library and its downstream callers.
    // Shared compiler options belong to the project that extends them.
    if (linked.has(config)) config = root;
    const inputs = projects.get(config) ?? [];
    // A deleted source is absent by design. Its surviving consumers must still compile.
    if (isTypeScriptFile(file) && existsSync(absolute)) inputs.push(absolute);
    projects.set(config, inputs);
  }
  return { projects, uncovered };
}

export function checkAffectedProjects(
  cwd: string,
  { projects, uncovered }: ReturnType<typeof affectedTypechecks>,
): { checked: string[]; failures: string[]; declarations: DeclarationProof[] } {
  const failures: string[] = [];
  if (uncovered.length > 0)
    failures.push(`No tsconfig covers ${uncovered.join(', ')}. Check the project configuration.`);
  // Keep checking independent projects within one budget. A dirty sibling
  // can fail before the compiler reaches the caller affected by this edit.
  const deadline = Date.now() + TYPECHECK_BUDGET_MS;
  const checked: string[] = [];
  const declarations: DeclarationProof[] = [];
  for (const [config, inputs] of projects) {
    const result = checkTypeScriptProject(cwd, config, inputs, deadline);
    if ('failure' in result) {
      failures.push(result.failure);
      continue;
    }
    declarations.push(...result.declarations);
    checked.push(result.checked);
  }
  return { checked, failures, declarations };
}
