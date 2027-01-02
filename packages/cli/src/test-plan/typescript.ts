import { existsSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { parse } from 'jsonc-parser';

import {
  isTypeScriptConfig,
  type SourceProof,
  workspaceConfigs,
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

// References cause a build. Extends only inherits options, so a project with
// its own files still needs checking even if another project extends it.
function solution(root: string, cwd: string) {
  const projects = new Set<string>();
  const bases = new Set<string>();
  function visit(config: string, asBase: boolean): void {
    const seen = asBase ? bases : projects;
    if (seen.has(config) || !config.startsWith(cwd + nodePath.sep)) return;
    seen.add(config);
    if (!existsSync(config)) return;
    const links = configLinks(config);
    for (const base of links.bases) visit(base, true);
    if (!asBase) {
      for (const reference of links.references) visit(reference, false);
    }
  }
  visit(root, false);
  return { root, projects, bases };
}

// A workspace may have independent solutions without a root tsconfig. Keep
// outer callers so the compiler builds each linked chain together in memory.
function workspaceSolutions(cwd: string) {
  const solutions = workspaceConfigs(cwd)
    .filter(file => nodePath.basename(file) === 'tsconfig.json')
    .map(root => solution(root, cwd));
  return solutions.filter(item =>
    solutions.every(other => !other.projects.has(item.root) || item.projects.has(other.root)),
  );
}

function directChecks(scripts: Map<string, string>) {
  const direct = new Map<string, string[]>();
  const explicit = new Map<string, string>();
  // Only literal tsc invocations are safe to interpret. The project compiler
  // still parses the options and confirms coverage in the resulting program.
  for (const [directory, script] of scripts) {
    const [command, ...args] = script.trim().split(/[ \t]+/u);
    if (command !== 'tsc' || args.some(argument => !/^[\w./-]+$/u.test(argument))) continue;
    const manifest = nodePath.join(directory, 'package.json');
    direct.set(manifest, args);
    for (const argument of args) {
      if (isTypeScriptFile(argument)) explicit.set(nodePath.resolve(directory, argument), manifest);
    }
  }
  return { direct, explicit };
}

function projectSelector(cwd: string, explicit: Map<string, string>) {
  const solutions = workspaceSolutions(cwd);
  return (file: string, exists: boolean): string[] => {
    const configChange = isTypeScriptConfig(file) || solutions.some(item => item.bases.has(file));
    const owner = configChange ? file : (findTsconfigUp(cwd, file) ?? explicit.get(file));
    if (owner) {
      const callers = solutions.filter(
        item => item.projects.has(owner) || (configChange && item.bases.has(owner)),
      );
      if (callers.length > 0) return callers.map(item => item.root);
      if (existsSync(owner)) return [owner];
    }
    // A deleted package has no owner. Check surviving projects for broken imports.
    return exists ? [] : solutions.map(item => item.root);
  };
}

// A successful package script can have checked a different workspace. Use
// the local compiler's program to establish which changed inputs it saw.
export function affectedTypechecks(cwd: string, files: string[], scripts: Map<string, string>) {
  const { direct, explicit } = directChecks(scripts);
  const select = projectSelector(cwd, explicit);
  const projects = new Map<string, string[]>();
  const uncovered: string[] = [];
  for (const file of files) {
    const absolute = nodePath.resolve(cwd, file);
    const exists = existsSync(absolute);
    const configs = select(absolute, exists);
    if (exists && configs.length === 0) uncovered.push(file);
    for (const config of configs) {
      const inputs = projects.get(config) ?? [];
      // A deleted source is absent by design. Its surviving consumers must still compile.
      if (isTypeScriptFile(file) && exists) inputs.push(absolute);
      projects.set(config, inputs);
    }
  }
  return { projects, uncovered, direct };
}

export function checkAffectedProjects(
  cwd: string,
  { projects, uncovered, direct }: ReturnType<typeof affectedTypechecks>,
): { checked: string[]; failures: string[]; sources: SourceProof[] } {
  const failures: string[] = [];
  if (uncovered.length > 0)
    failures.push(`No tsconfig covers ${uncovered.join(', ')}. Check the project configuration.`);
  // Keep checking independent projects within one budget. A dirty sibling
  // can fail before the compiler reaches the caller affected by this edit.
  const deadline = Date.now() + TYPECHECK_BUDGET_MS;
  const checked: string[] = [];
  const sources: SourceProof[] = [];
  for (const [config, inputs] of projects) {
    const result = checkTypeScriptProject(cwd, config, inputs, deadline, direct.get(config));
    if ('failure' in result) {
      failures.push(result.failure);
      continue;
    }
    sources.push(...result.sources);
    checked.push(result.checked);
  }
  return { checked, failures, sources };
}
