import { existsSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { parse } from 'jsonc-parser';

import {
  isTypeScriptConfig,
  type SourceProof,
  workspaceConfigs,
} from '../../templates/hooks/lib/typecheck-evidence.js';
import { isTypeScriptFile, TYPECHECK_BUDGET_MS } from '../../templates/hooks/lib/typecheck-gate.js';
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
  const projects = workspaceConfigs(cwd).map(root => solution(root, cwd));
  const roots = projects.filter(item =>
    projects.every(other => !other.projects.has(item.root) || item.projects.has(other.root)),
  );
  const inherited = new Map<string, string[]>();
  for (const project of projects) {
    for (const base of project.bases) {
      const consumers = inherited.get(base) ?? [];
      consumers.push(project.root);
      inherited.set(base, consumers);
    }
  }
  return { roots, projects, inherited };
}

function directChecks(scripts: Map<string, string>) {
  const direct = new Map<string, string[]>();
  const selected = new Set<string>();
  // Only literal tsc invocations are safe to interpret. The project compiler
  // still parses the options and confirms coverage in the resulting program.
  for (const [directory, script] of scripts) {
    const [command, ...args] = script.trim().split(/[ \t]+/u);
    if (command !== 'tsc' || args.some(argument => !/^[\w./-]+$/u.test(argument))) continue;
    const flag = args.findIndex(argument => argument === '-p' || argument === '--project');
    const target = flag === -1 ? undefined : args[flag + 1];
    if (target && isTypeScriptConfig(target)) selected.add(nodePath.resolve(directory, target));
    if (args.some(argument => isTypeScriptFile(argument)))
      direct.set(nodePath.join(directory, 'package.json'), args);
  }
  return { direct, selected };
}

function projectSelector(cwd: string, { direct, selected }: ReturnType<typeof directChecks>) {
  const { roots: solutions, projects, inherited } = workspaceSolutions(cwd);
  // An explicit -p target is a project even when another config extends it.
  for (const config of selected) inherited.delete(config);
  const byDirectory = new Map<string, string[]>();
  for (const { root } of projects) {
    const directory = nodePath.dirname(root);
    const configs = byDirectory.get(directory) ?? [];
    configs.push(root);
    byDirectory.set(directory, configs);
  }
  function ownersOf(file: string): string[] {
    for (let dir = nodePath.dirname(file); ; dir = nodePath.dirname(dir)) {
      const configs = byDirectory.get(dir);
      if (configs) {
        const standard = nodePath.join(dir, 'tsconfig.json');
        const preferred = configs.filter(config => config === standard || selected.has(config));
        return preferred.length > 0 ? preferred : configs;
      }
      // Direct commands can reach an edited file through an import.
      // Only the compiler's actual program can establish coverage.
      const manifest = nodePath.join(dir, 'package.json');
      if (direct.has(manifest)) return [manifest];
      if (dir === cwd || dir === nodePath.dirname(dir)) return [];
    }
  }
  function select(file: string, exists: boolean): string[] {
    const configChange = isTypeScriptConfig(file) || solutions.some(item => item.bases.has(file));
    const owners = configChange ? [file] : ownersOf(file);
    const callers = solutions.filter(item =>
      owners.some(owner => item.projects.has(owner) || (configChange && item.bases.has(owner))),
    );
    if (callers.length > 0) return callers.map(item => item.root);
    const available = owners.filter(owner => existsSync(owner));
    if (available.length > 0) return available;
    // A deleted package has no owner. Check surviving projects for broken imports.
    return exists ? [] : solutions.map(item => item.root);
  }
  return { select, inherited };
}

// A successful package script can have checked a different workspace. Use
// the local compiler's program to establish which changed inputs it saw.
export function affectedTypechecks(cwd: string, files: string[], scripts: Map<string, string>) {
  const checks = directChecks(scripts);
  const { select, inherited } = projectSelector(cwd, checks);
  const projects = new Map<string, string[]>();
  const required = new Set(checks.selected);
  const uncovered: string[] = [];
  for (const file of files) {
    const absolute = nodePath.resolve(cwd, file);
    const exists = existsSync(absolute);
    const configs = select(absolute, exists);
    if (exists && configs.length === 0) uncovered.push(file);
    for (const config of configs) {
      const inputs = projects.get(config) ?? [];
      // Only ambiguous, surviving sources can rule out a sibling by membership.
      // Config edits and deletions must still check all surviving consumers.
      const source = isTypeScriptFile(file) && exists;
      if (source) inputs.push(absolute);
      if (!source || configs.length === 1) required.add(config);
      projects.set(config, inputs);
    }
  }
  return { projects, uncovered, direct: checks.direct, inherited, required };
}

export function checkAffectedProjects(
  cwd: string,
  { projects, uncovered, direct, inherited, required }: ReturnType<typeof affectedTypechecks>,
): { checked: string[]; failures: string[]; sources: SourceProof[] } {
  const failures: string[] = [];
  if (uncovered.length > 0)
    failures.push(`No tsconfig covers ${uncovered.join(', ')}. Check the project configuration.`);
  // Keep checking independent projects within one budget. A dirty sibling
  // can fail before the compiler reaches the caller affected by this edit.
  const deadline = Date.now() + TYPECHECK_BUDGET_MS;
  const checked: string[] = [];
  const sources: SourceProof[] = [];
  // Sibling configs can own disjoint files. Check every selected project,
  // but require each changed file only once, from one of its own candidates.
  const pending = new Set(projects.values().toArray().flat());
  for (const [config, inputs] of projects) {
    const result = checkTypeScriptProject(cwd, config, inputs, deadline, {
      args: direct.get(config),
      consumers: inherited.get(config),
      candidate: !required.has(config),
    });
    if ('failure' in result) {
      failures.push(result.failure);
      continue;
    }
    for (const file of result.covered) pending.delete(file);
    sources.push(...result.sources);
    if (result.checked) checked.push(result.checked);
  }
  if (failures.length === 0 && pending.size > 0) {
    const [file] = pending;
    if (file)
      failures.push(
        `Typecheck did not cover ${toRepoRelativePath(cwd, file)}. Include it in the owning tsconfig.`,
      );
  }
  return { checked, failures, sources };
}
