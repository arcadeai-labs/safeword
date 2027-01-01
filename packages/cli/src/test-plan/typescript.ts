import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { parse } from 'jsonc-parser';

import {
  type DeclarationProof,
  isTypeScriptConfig,
} from '../../templates/hooks/lib/typecheck-evidence.js';
import {
  findTscBin,
  findTsconfigUp,
  isTypeScriptFile,
  TYPECHECK_BUDGET_MS,
} from '../../templates/hooks/lib/typecheck-gate.js';
import { toRepoRelativePath } from '../utils/repo-path.js';
import type { PlanEntry } from './resolve.js';

// Run the project's own solution builder in the checking subprocess. Plain tsc
// skips referenced projects, while --build --noEmit can deprive consumers of
// declarations (TS6310). Keep compiler outputs in memory for this run only.
// Paths are arguments or stdin data, never interpolated as code.
// Canonicalize existing parents so symlinked workspace imports find virtual
// output directories. Keep this fixed snippet on one line for shell consumers.
const CHECK_IN_MEMORY = `
const bin = require('node:fs').realpathSync(process.argv[1]);
const ts = require('node:module').createRequire(bin)('typescript');
const path = require('node:path');
const outputs = new Map();
const directories = new Set();
function key(file) {
  const parent = path.dirname(file);
  if (parent === file || ts.sys.directoryExists(file)) return ts.sys.realpath(file);
  return path.join(key(parent), path.basename(file));
}
const host = ts.createSolutionBuilderHost({
  ...ts.sys,
  writeFile(file, text) {
    const name = key(file);
    outputs.set(name, text);
    for (let dir = path.dirname(name); dir !== path.dirname(dir); dir = path.dirname(dir)) {
      directories.add(dir);
    }
  },
  directoryExists(dir) { return ts.sys.directoryExists(dir) || directories.has(key(dir)); },
  readFile(file, encoding) { return outputs.get(key(file)) ?? ts.sys.readFile(file, encoding); },
  fileExists(file) { return ts.sys.fileExists(file) || outputs.has(key(file)); },
  realpath(file) { return ts.sys.fileExists(file) ? ts.sys.realpath(file) : key(file); },
  createDirectory() {},
  setModifiedTime() {},
  deleteFile() {}
});
const pending = new Set(process.argv[2] ? JSON.parse(require('node:fs').readFileSync(0, 'utf8')).map(key) : []);
const declarations = [];
host.afterProgramEmitAndDiagnostics = program => {
  if (program.getCompilerOptions().noCheck) {
    console.error('TypeScript checking is disabled by noCheck.');
    process.exitCode = 1;
    return;
  }
  if (!process.argv[2]) return;
  for (const file of program.getSourceFiles()) {
    const name = key(path.resolve(file.fileName));
    pending.delete(name);
    if (!file.isDeclarationFile || outputs.has(name)) continue;
    const relative = path.relative(process.cwd(), name);
    if (!relative.startsWith('..') && !path.isAbsolute(relative) && !relative.split(path.sep).includes('node_modules')) {
      const digest = require('node:crypto').createHash('sha256').update(file.text).digest('hex');
      declarations.push([relative, digest]);
    }
  }
};
const root = process.argv[2] || 'tsconfig.json';
const solution = ts.readConfigFile(root, ts.sys.readFile).config?.references?.length;
const options = solution ? { force: true } : { force: true, noEmit: true };
const status = ts.createSolutionBuilder(host, [root], options).build();
if (status) process.exitCode = status;
else if (!process.exitCode && pending.size) {
  console.error('Typecheck did not cover ' + path.relative(process.cwd(), pending.values().next().value) + '. Include it in the owning tsconfig.');
  process.exitCode = 1;
} else if (process.argv[2] && !process.exitCode) {
  console.log(JSON.stringify(declarations));
}
`
  .trim()
  .replaceAll(/\s+/gu, ' ');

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
    command: `node --input-type=commonjs -e "${CHECK_IN_MEMORY}" "${bin}"`,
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
    const label = toRepoRelativePath(cwd, config);
    const compiler = findTscBin(cwd, config);
    if (!compiler) {
      failures.push(`No local TypeScript compiler for ${label}. Install project dependencies.`);
      continue;
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      failures.push(`Typecheck timed out before checking ${label}.`);
      continue;
    }
    const result = spawnSync(
      'node',
      ['--input-type=commonjs', '-e', CHECK_IN_MEMORY, compiler, config],
      {
        cwd,
        encoding: 'utf8',
        input: JSON.stringify(inputs),
        timeout: remaining,
        maxBuffer: 16 * 1024 * 1024,
      },
    );
    if (result.status !== 0) {
      const detail = result.error?.message ?? (result.stdout + result.stderr).trim();
      failures.push(`Typecheck failed for ${label}. ${detail}`);
      continue;
    }
    // The compiler may print tracing before the final line of evidence.
    const localDeclarations: DeclarationProof[] = JSON.parse(
      result.stdout.trimEnd().split('\n').at(-1) ?? '',
    );
    declarations.push(...localDeclarations);
    checked.push(`Typechecked ${label}`);
  }
  return { checked, failures, declarations };
}
