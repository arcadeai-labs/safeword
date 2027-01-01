import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { lifecycleFixtureTemplatesDigest } from './lib/lifecycle-fixtures.js';
import { mergedManifest, verifyReport } from './lib/merge-lifecycle.js';

const cli = 'packages/cli';
const fixtures = `${cli}/tests/fixtures/lifecycle-origin-main`;
const manifest = `${fixtures}/manifest.json`;
const catalogue = `${cli}/src/claude-plugin/historical-catalogue.generated.ts`;
const generator = 'scripts/generate-claude-historical-catalogue.ts';

function git(...args: string[]) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
}

function paths(...args: string[]) {
  return git('diff', '--name-only', '-z', ...args)
    .split('\0')
    .filter(Boolean);
}

function prepare() {
  const conflicts = paths('--diff-filter=U');
  const unexpected = conflicts.filter(file => file !== manifest && file !== catalogue);
  const expectations = ['HEAD', 'MERGE_HEAD'];
  for (const file of [
    ...paths(...expectations, '--', fixtures),
    ...paths('HEAD', '--', fixtures),
  ]) {
    if (file !== manifest && file.endsWith('.json')) unexpected.push(file);
  }
  if (unexpected.length > 0)
    throw new Error(`Review before recovery: ${[...new Set(unexpected)].join(', ')}`);
  if (!conflicts.includes(manifest)) throw new Error(`Expected an unresolved ${manifest}`);
  const left = git('show', `HEAD:${catalogue}`);
  const right = git('show', `MERGE_HEAD:${catalogue}`);
  // Only the current section can differ. The generator verifies the frozen digest too.
  const boundary = '\n  releases: {';
  if (!left.includes(boundary) || left.split(boundary)[1] !== right.split(boundary)[1]) {
    throw new Error(`Review closed records in ${catalogue}`);
  }
  const combined = mergedManifest(
    JSON.parse(git('show', `HEAD:${manifest}`)),
    JSON.parse(git('show', `MERGE_HEAD:${manifest}`)),
    lifecycleFixtureTemplatesDigest(`${cli}/templates`),
  );
  return { left, combined };
}

const { left, combined } = prepare();
const originalCatalogue = readFileSync(catalogue);
const originalManifest = readFileSync(manifest);
const temporary = mkdtempSync(path.join(tmpdir(), 'merge-lifecycle-'));
const env: NodeJS.ProcessEnv = { ...process.env, SAFEWORD_UPDATE_ORIGIN_MAIN_FIXTURES: '0' };
delete env.SAFEWORD_CLAUDE_CATALOGUE_PATH;
delete env.SAFEWORD_LIFECYCLE_FIXTURE_ROOT;
const options = {
  cwd: cli,
  encoding: 'utf8',
  env,
} as const;

try {
  writeFileSync(catalogue, left);
  execFileSync(process.execPath, [generator, '--merge'], options);
  const checked = execFileSync(process.execPath, [generator, '--check'], options);
  if (!checked.includes('Claude historical catalogue covers'))
    throw new Error(`Check skipped: ${catalogue}`);
  writeFileSync(manifest, `${JSON.stringify(combined, undefined, 2)}\n`);
  const report = path.join(temporary, 'report.json');
  execFileSync(
    process.execPath,
    [
      'run',
      'test',
      'tests/lifecycle/origin-main-contract.test.ts',
      '--reporter=default',
      '--reporter=json',
      `--outputFile.json=${report}`,
    ],
    { ...options, stdio: 'inherit' },
  );
  verifyReport(JSON.parse(readFileSync(report, 'utf8')), combined.fixtures);
  console.log(`Verified. Review and stage ${manifest} and ${catalogue}`);
} catch (error) {
  writeFileSync(catalogue, originalCatalogue);
  writeFileSync(manifest, originalManifest);
  throw new Error(
    `Recovery failed. Restored ${catalogue} and ${manifest}. Check ${fixtures}/*.json`,
    { cause: error },
  );
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
