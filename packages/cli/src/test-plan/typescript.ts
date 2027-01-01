import { existsSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { parse } from 'jsonc-parser';

import { toRepoRelativePath } from '../utils/repo-path.js';
import type { PlanEntry } from './resolve.js';

// Run the project's own solution builder in the checking subprocess. Plain tsc
// skips referenced projects, while --build --noEmit can deprive consumers of
// declarations (TS6310). Keep compiler outputs in memory for this run only.
// The only argument is the local compiler path, never interpolated as code.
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
process.exitCode = ts.createSolutionBuilder(host, ['tsconfig.json'], { force: true }).build();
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

function checkMode(cwd: string, hasScript: boolean): 'memory' | 'direct' | undefined {
  const config = nodePath.join(cwd, 'tsconfig.json');
  if (!existsSync(config)) return undefined;
  const parsed = parse(readFileSync(config, 'utf8'), [], { allowTrailingComma: true }) as {
    references?: unknown;
    compilerOptions?: { incremental?: boolean; composite?: boolean };
  } | null;
  const references = parsed?.references;
  if (Array.isArray(references) && references.length > 0) return 'memory';
  if (hasScript) return undefined;

  const options = parsed?.compilerOptions ?? {};
  return options.incremental || options.composite ? 'memory' : 'direct';
}

export function localTypecheck(
  cwd: string,
  workspace: string,
  script?: string,
): PlanEntry | undefined {
  if (script !== undefined && !PLAIN_CHECKS.has(script.trim().replaceAll(/\s+/gu, ' '))) {
    return undefined;
  }
  const mode = checkMode(cwd, script !== undefined);
  if (!mode) return undefined;

  const compiler = [cwd, workspace]
    .map(directory => nodePath.join(directory, 'node_modules/.bin/tsc'))
    .find(path => existsSync(path));
  // cwd is the member or its workspace root, so the relative binary path
  // consists only of parent steps and the fixed local bin suffix.
  const bin = compiler ? toRepoRelativePath(cwd, compiler) : 'node_modules/.bin/tsc';
  return {
    language: 'javascript',
    cwd,
    command:
      mode === 'memory'
        ? `node --input-type=commonjs -e "${CHECK_IN_MEMORY}" "${bin}"`
        : `"${bin}" --noEmit --project tsconfig.json`,
    runner: 'tsc',
    available: compiler !== undefined,
  };
}
