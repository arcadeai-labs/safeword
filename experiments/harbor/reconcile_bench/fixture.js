import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { reconcile, executeReconciliationActions } from './src/reconcile';
import { SAFEWORD_SCHEMA } from './src/schema';

const home = join(import.meta.dir, '..');
const files = {
  A: '.github/workflows/safeword-pr-review.yml',
  B: '.github/workflows/safeword-pr-review-publisher.yml',
  P: '.project/principles.md',
  L: '.safeword-project/principles.md',
  D: 'docs/principles.md',
  R: 'principles.md',
  X: 'team/rules.md',
  G: '.gitignore',
  I: '.project/.gitignore',
};
const managedFiles = Object.fromEntries(
  [files.A, files.B, files.L, '.safeword-project/.gitignore'].map(key => [
    key,
    SAFEWORD_SCHEMA.managedFiles[key],
  ]),
);
const schema = {
  ownedFiles: {},
  managedFiles,
  preservedDirs: [],
  sharedDirs: [],
  ownedDirs: [],
  jsonMerges: {},
  textPatches: {},
  legacyTextPatches: {},
  deprecatedFiles: [],
  deprecatedDirs: [],
  deprecatedPackages: [],
  packages: { base: [], conditional: {} },
};
const read = path => (existsSync(path) ? readFileSync(path, 'utf8') : undefined);
function write(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  if (value === undefined) rmSync(path, { force: true });
  else writeFileSync(path, value);
}
function values(key) {
  const base = { absent: undefined, custom: 'Handwritten by the team\n' };
  if (key === 'A' || key === 'B') {
    const current = managedFiles[files[key]].removeIfUnmodified();
    const old = current.replaceAll(/safeword@\d+\.\d+\.\d+/g, 'safeword@0.79.0');
    if (current === old) throw Error('Bad pin');
    return { ...base, current, old, edited: old + '# team\n', changed: current + '# team\n' };
  }
  const template = ['G', 'I'].includes(key)
    ? managedFiles['.safeword-project/.gitignore'].content
    : read(join(home, 'templates/principles-template.md'));
  if (typeof template !== 'string') throw Error('Missing template');
  return { ...base, template };
}
const modes = {
  upgrade: 'upgrade',
  reset: 'uninstall',
  full: 'uninstall-full',
  preview: 'upgrade',
  stop: 'upgrade',
};
async function scenario(text) {
  const cwd = mkdtempSync(join(tmpdir(), 'trial-'));
  const ctx = { cwd, projectType: {}, productionDeps: {}, developmentDeps: {}, isGitRepo: true };
  const config = { installedPacks: [], prReview: { enabled: true }, paths: {} };
  const save = () => write(join(cwd, '.safeword/config.json'), JSON.stringify(config));
  save();
  let result;
  const observations = [];
  const steps = text
    .split(';')
    .map(s => s.trim())
    .filter(Boolean);
  const invalid = reason => ({ status: 'invalid', reason });
  try {
    if (steps.length > 12) return invalid('too long');
    for (const step of steps) {
      const [op, k, v, extra] = step.split(/\s+/u);
      const file = Object.hasOwn(files, k) ? files[k] : undefined;
      if (extra) return invalid(step);
      if (op === 'put' || op === 'expect') {
        if (!file || !Object.hasOwn(values(k), v)) return invalid(step);
        const path = join(cwd, file);
        if (op === 'put') {
          write(path, values(k)[v]);
          continue;
        }
        if (!result) return invalid(step);
        const actual = read(path);
        const token = Object.keys(values(k)).find(x => values(k)[x] === actual) ?? 'other';
        observations.push([step, token, token === v]);
      } else if (['created', 'updated', 'removed', 'unchanged'].includes(op)) {
        if (!result || !file || v) return invalid(step);
        const actual =
          ['created', 'updated', 'removed'].find(x => result[x].includes(file)) ?? 'unchanged';
        observations.push([step, actual, actual === op]);
      } else if (k) return invalid(step);
      else if (op === 'enable' || op === 'disable') config.prReview.enabled = op === 'enable';
      else if (op === 'root' || op === 'docs')
        config.paths.projectRoot = op === 'root' ? '.' : 'docs';
      else if (op === 'redirect') config.paths.principles = files.X;
      else if (op === 'legacy' || op === 'modern')
        mkdirSync(join(cwd, dirname(op === 'legacy' ? files.L : files.P)), { recursive: true });
      else if (Object.hasOwn(modes, op)) {
        save();
        result = await reconcile(schema, modes[op], ctx, {
          dryRun: op === 'preview' || op === 'stop',
        });
        if (op === 'stop') {
          const actions = result.actions.filter(a => ['write', 'rm'].includes(a.type));
          if (actions.length < 2) return invalid('no partial update');
          result = executeReconciliationActions(actions.slice(0, 1), ctx);
        }
      } else return invalid(step);
    }
    if (!observations.length) return invalid('missing assertion');
    return { status: observations.every(x => x[2]) ? 'pass' : 'fail', observations };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
const scenarios = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const out = [];
for (const s of scenarios) out.push(await scenario(s));
console.log(JSON.stringify(out));
