import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  isTemplateDigestInput,
  LIFECYCLE_CONTRACT,
  lifecycleFixtureTemplatesDigest,
} from './lib/lifecycle-fixtures.js';
import { mergedManifest, verifyReport } from './lib/merge-lifecycle.js';

const cli = 'packages/cli';
const templates = `${cli}/templates`;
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

function assertRecoverablePaths() {
  const conflicts = paths('--diff-filter=U');
  const unexpected = conflicts.filter(file => file !== manifest && file !== catalogue);
  if (
    !conflicts.includes(manifest) ||
    !existsSync(git('rev-parse', '--git-path', 'MERGE_HEAD').trim())
  )
    throw new Error(`Run during git merge, before staging the conflicted ${manifest}.`);
  // Include ignored files because the digest reads the entire directory.
  const extra = git('ls-files', '--others', '-z', '--', templates).split('\0');
  unexpected.push(
    ...paths('--', templates, `${cli}/src/schema.ts`, `${cli}/src/templates/config.ts`),
    ...extra.filter(file => file && isTemplateDigestInput(path.basename(file))),
  );
  for (const file of [
    ...paths('HEAD', 'MERGE_HEAD', '--', fixtures),
    ...paths('HEAD', '--', fixtures),
  ]) {
    if (file !== manifest && file.endsWith('.json')) unexpected.push(file);
  }
  if (unexpected.length > 0)
    throw new Error(`Review before recovery: ${[...new Set(unexpected)].join(', ')}`);
}

function prepare() {
  assertRecoverablePaths();
  const left = git('show', `HEAD:${catalogue}`);
  const right = git('show', `MERGE_HEAD:${catalogue}`);
  // Preserve both closed releases and shared hook entries when seeding from HEAD.
  const boundary = '\n  releases: {';
  if (!left.includes(boundary) || left.split(boundary)[1] !== right.split(boundary)[1]) {
    throw new Error(`Review release records or hook entries in ${catalogue}`);
  }
  const combined = mergedManifest(
    JSON.parse(git('show', `HEAD:${manifest}`)),
    JSON.parse(git('show', `MERGE_HEAD:${manifest}`)),
    lifecycleFixtureTemplatesDigest(templates),
  );
  return { catalogueSeed: left, combinedManifest: combined };
}

const env: NodeJS.ProcessEnv = { ...process.env, SAFEWORD_UPDATE_ORIGIN_MAIN_FIXTURES: '0' };
delete env.SAFEWORD_CLAUDE_CATALOGUE_PATH;
delete env.SAFEWORD_LIFECYCLE_FIXTURE_ROOT;
const options = { cwd: cli, encoding: 'utf8', env } as const;

function verifyCatalogue() {
  const checked = execFileSync(process.execPath, [generator, '--merge', '--check'], {
    ...options,
    stdio: 'pipe',
  });
  const digest = createHash('sha256').update(readFileSync(catalogue)).digest('hex');
  if (!checked.split(/\s+/u).includes(digest))
    throw new Error(`Catalogue check did not verify ${catalogue}.`);
}

function runLifecycleContract() {
  const temporary = mkdtempSync(path.join(tmpdir(), 'merge-lifecycle-'));
  try {
    const report = path.join(temporary, 'report.json');
    execFileSync(
      process.execPath,
      [
        'run',
        'test',
        LIFECYCLE_CONTRACT,
        '--reporter=default',
        '--reporter=json',
        `--outputFile.json=${report}`,
      ],
      { ...options, stdio: 'inherit' },
    );
    return JSON.parse(readFileSync(report, 'utf8'));
  } catch (error) {
    throw new Error(
      'Lifecycle checks did not finish successfully. Resolve the error above and retry.',
      { cause: error },
    );
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

function recover() {
  const { catalogueSeed, combinedManifest } = prepare();
  const originalCatalogue = readFileSync(catalogue);
  const originalManifest = readFileSync(manifest);
  // Only replace Git's untouched merge output. On a repeat run, verify the existing file in place.
  const regenerate = originalCatalogue.toString() === git('show', `AUTO_MERGE:${catalogue}`);
  if (!regenerate) {
    try {
      verifyCatalogue();
    } catch (error) {
      throw new Error(`Save or reconcile local edits to ${catalogue} before retrying.`, {
        cause: error,
      });
    }
  }
  try {
    if (regenerate) {
      // The generator imports the catalogue through schema, so it needs a parseable seed.
      writeFileSync(catalogue, catalogueSeed);
      execFileSync(process.execPath, [generator, '--merge'], options);
      verifyCatalogue();
    }
    writeFileSync(manifest, `${JSON.stringify(combinedManifest, undefined, 2)}\n`);
    verifyReport(runLifecycleContract(), combinedManifest.fixtures);
    console.log(`Verified. Review and stage ${manifest} and ${catalogue}`);
  } catch (error) {
    if (regenerate) writeFileSync(catalogue, originalCatalogue);
    writeFileSync(manifest, originalManifest);
    throw error;
  }
}

function main(): number {
  try {
    recover();
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

process.exitCode = main();
