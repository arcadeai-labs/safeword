import { spawnSync } from 'node:child_process';

import type { SourceProof } from '../../templates/hooks/lib/typecheck-evidence.js';
import { findTscBin } from '../../templates/hooks/lib/typecheck-gate.js';
import { toRepoRelativePath } from '../utils/repo-path.js';

// Run the project's own solution builder in the checking subprocess. Plain tsc
// skips referenced projects, while --build --noEmit can deprive consumers of
// declarations (TS6310). Keep compiler outputs in memory for this run only.
// Paths are arguments or stdin data, never interpolated as code.
// Canonicalize existing parents so symlinked workspace imports find virtual
// output directories. Keep this fixed snippet on one line for shell consumers.
// Let TypeScript expand default includes for inherited configs. An options-only
// base may report TS18003 (no inputs), but its consumers must still compile.
const CHECK_IN_MEMORY = String.raw`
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
const request = process.argv[2] ? JSON.parse(require('node:fs').readFileSync(0, 'utf8')) : { inputs: [] };
const pending = new Set(request.inputs.map(key));
const sources = [];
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
    if (!/\.[cm]?tsx?$/u.test(name) || outputs.has(name)) continue;
    const relative = path.relative(process.cwd(), name);
    if (!relative.startsWith('..') && !path.isAbsolute(relative) && !relative.split(path.sep).includes('node_modules')) {
      const digest = require('node:crypto').createHash('sha256').update(file.text).digest('hex');
      sources.push([relative, digest]);
    }
  }
};
const root = process.argv[2] || 'tsconfig.json';
if (request.args) {
  const workspace = process.cwd();
  process.chdir(path.dirname(root));
  const { options, fileNames, errors } = ts.parseCommandLine(request.args);
  if (errors.length || !options.noEmit || options.noCheck || options.listFilesOnly || options.showConfig || options.help || options.version || options.project || options.build || options.watch) {
    console.error('A direct typecheck must run tsc --noEmit on the affected files.');
    process.exitCode = 1;
  } else {
    const compilerHost = ts.createCompilerHost(options);
    const program = ts.createProgram(fileNames.map(file => path.resolve(file)), options, compilerHost);
    const diagnostics = ts.getPreEmitDiagnostics(program);
    if (diagnostics.length) {
      console.error(ts.formatDiagnostics(diagnostics, compilerHost));
      process.exitCode = 1;
    } else {
      process.chdir(workspace);
      host.afterProgramEmitAndDiagnostics(program);
    }
  }
} else {
  const solution = ts.readConfigFile(root, ts.sys.readFile).config?.references?.length;
  if (!solution && (request.candidate || request.consumers) && path.basename(root) !== 'tsconfig.json') {
    const parse = file => ts.getParsedCommandLineOfConfigFile(file, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic() {} });
    const config = parse(root);
    const skip = () => {
      console.log(JSON.stringify({ sources: [], covered: [], skipped: true }));
      process.exit(0);
    };
    if (config && config.errors.every(error => error.code === 18003)) {
      if (request.consumers) {
        const implicit = !config.raw.files && !config.raw.include && !config.raw.exclude;
        const delegated = new Set(request.consumers.flatMap(file => parse(file)?.fileNames ?? []).map(key));
        if (config.fileNames.every(file => implicit && delegated.has(key(file)))) skip();
      }
      const changed = file => pending.has(key(file));
      if (request.candidate && !config.fileNames.some(changed)) {
        const program = ts.createProgram(config.fileNames, config.options);
        if (!program.getSourceFiles().some(file => changed(file.fileName))) skip();
      }
    }
  }
  const options = solution ? { force: true } : { force: true, noEmit: true };
  const status = ts.createSolutionBuilder(host, [root], options).build();
  if (status) process.exitCode = status;
}
if (process.argv[2] && !process.exitCode) {
  const covered = request.inputs.filter(file => !pending.has(key(file)));
  console.log(JSON.stringify({ sources, covered }));
}
`
  .trim()
  .replaceAll(/\s+/gu, ' ');

export function typecheckCommand(bin: string): string {
  return `node --input-type=commonjs -e "${CHECK_IN_MEMORY}" "${bin}"`;
}

export function checkTypeScriptProject(
  cwd: string,
  config: string,
  inputs: string[],
  deadline: number,
  options: { args?: string[]; consumers?: string[]; candidate: boolean },
): { failure: string } | { checked: string; sources: SourceProof[]; covered: string[] } {
  const label = toRepoRelativePath(cwd, config);
  const compiler = findTscBin(cwd, config);
  if (!compiler) {
    return { failure: `No local TypeScript compiler for ${label}. Install project dependencies.` };
  }
  const remaining = deadline - Date.now();
  if (remaining <= 0) {
    return { failure: `Typecheck timed out before checking ${label}.` };
  }
  const result = spawnSync(
    'node',
    ['--input-type=commonjs', '-e', CHECK_IN_MEMORY, compiler, config],
    {
      cwd,
      encoding: 'utf8',
      input: JSON.stringify({ inputs, ...options }),
      timeout: remaining,
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  if (result.status !== 0) {
    const detail = result.error?.message ?? (result.stdout + result.stderr).trim();
    return { failure: `Typecheck failed for ${label}. ${detail}` };
  }
  // The compiler may print tracing before the final line of evidence.
  const {
    sources,
    covered,
    skipped,
  }: { sources: SourceProof[]; covered: string[]; skipped?: boolean } = JSON.parse(
    result.stdout.trimEnd().split('\n').at(-1) ?? '',
  );
  return { checked: skipped ? '' : `Typechecked ${label}`, sources, covered };
}
