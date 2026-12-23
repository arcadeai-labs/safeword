/**
 * One gate for every surface a `packages/cli/templates/**` (or mirror) edit
 * silently invalidates. Editing a single skill file used to leave FOUR
 * generated surfaces stale, each discovered only by its own 10-25 minute test
 * run (#4701). Running the existing `--check` modes together at pre-commit
 * turns that into seconds.
 *
 * Surfaces covered:
 *   1. Codex candidate or release snapshot
 *   2. Claude plugin candidate (commit the bundle only on a version bump)
 *   3. Claude historical catalogue + plugin release contract
 *                                -> bun run generate:claude-historical-catalogue
 *   4. Cursor wrappers           -> bun run generate:cursor-wrappers
 *   5. Lifecycle origin-main fixtures (tree hashes move with templates, #5312)
 *                                -> SAFEWORD_UPDATE_ORIGIN_MAIN_FIXTURES=1 bun run test <contract>
 *
 * (Byte-identical template mirrors are already covered by parity-check.ts.)
 */
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

import {
  readCursorRuleWrappers,
  renderCursorCommandWrapper,
  renderCursorRuleWrapper,
} from '../src/cursor-wrappers.js';
import { readCanonicalCommandWrappers } from '../src/host-contract/catalogue.js';
import { generatePluginInputs } from './generate-plugin-inputs.js';
import { LIFECYCLE_FIXTURE_ROOT, lifecycleFixtureSurface } from './lib/lifecycle-fixtures.js';
import { snapshotMode } from './lib/plugin-snapshot.js';

const execFileAsync = promisify(execFile);

const cliRoot = path.resolve(import.meta.dirname, '..');
const repoRoot = path.resolve(cliRoot, '../..');
const bunEnvironment = {
  ...process.env,
  PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ''}`,
};

function runBunScript(
  script: string,
  args: readonly string[] = [],
): ReturnType<typeof execFileAsync> {
  return execFileAsync(process.execPath, [path.join('scripts', script), ...args], {
    cwd: cliRoot,
    env: bunEnvironment,
  });
}

type Failure = {
  readonly surface: string;
  readonly fix: string;
  readonly detail: string;
  readonly fixLabel?: string;
};

/**
 * Bun prints a code frame and stack around the generator's own error. Keep the
 * sentence that names WHAT is stale and the `changed <file>` lines under it;
 * drop the rest so a committer reads four short verdicts, not four stack dumps.
 */
function significantLines(output: string): string {
  const lines = output
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
  const significant = lines.filter(
    line =>
      line.startsWith('error:') || line.startsWith('changed ') || line.includes(' is stale; run '),
  );
  return (significant.length > 0 ? significant : lines.slice(-5)).join('\n');
}

async function checkScript({
  surface,
  script,
  args = [],
  fix,
}: {
  readonly surface: string;
  readonly script: string;
  readonly args?: readonly string[];
  readonly fix: string;
}): Promise<Failure | undefined> {
  try {
    await runBunScript(script, args);
    return undefined;
  } catch (error) {
    const { stdout = '', stderr = '' } = error as { stdout?: string; stderr?: string };
    return { surface, fix, detail: significantLines(`${stdout}${stderr}`) };
  }
}

function wrapperDestinations(relativePath: string): string[] {
  const templateRelative = relativePath.startsWith('.cursor/commands/')
    ? relativePath.replace(/^\.cursor\/commands\//, 'commands/')
    : relativePath.replace(/^\.cursor\//, 'cursor/');

  return [path.join(repoRoot, relativePath), path.join(cliRoot, 'templates', templateRelative)];
}

function cursorWrapperExpectations(): readonly {
  readonly paths: string[];
  readonly content: string;
}[] {
  return [
    ...readCursorRuleWrappers(path.join(cliRoot, 'templates')).map(wrapper => ({
      paths: wrapperDestinations(`.cursor/rules/${wrapper.name}.mdc`),
      content: renderCursorRuleWrapper({ wrapper }),
    })),
    ...readCanonicalCommandWrappers(path.join(cliRoot, 'templates')).map(wrapper => ({
      paths: wrapperDestinations(`.cursor/commands/${wrapper.name}.md`),
      content: renderCursorCommandWrapper({ wrapper }),
    })),
  ];
}

function checkCursorWrappers(): Failure | undefined {
  const stale: string[] = [];

  for (const { paths, content } of cursorWrapperExpectations()) {
    for (const filePath of paths) {
      let onDisk: string | undefined;
      try {
        onDisk = readFileSync(filePath, 'utf8');
      } catch {
        onDisk = undefined;
      }

      if (onDisk !== content) {
        stale.push(path.relative(repoRoot, filePath));
      }
    }
  }

  if (stale.length === 0) {
    return undefined;
  }

  return {
    surface: 'Cursor wrappers',
    fix: 'bun run generate:cursor-wrappers',
    detail: ['stale or missing:', ...stale.map(entry => `  - ${entry}`)].join('\n'),
  };
}

// The override lets the gate's own test point at a scratch fixture copy.
const lifecycleFixtureRoot = process.env.SAFEWORD_LIFECYCLE_FIXTURE_ROOT ?? LIFECYCLE_FIXTURE_ROOT;

/**
 * One ordering edge is load-bearing: the catalogue writes
 * src/claude-plugin/historical-catalogue.generated.ts, which is bundled into
 * both plugins' runtime/cli.js. Regenerate a plugin BEFORE the catalogue and it
 * comes out stale again, which reads like the fix did not work. The Cursor
 * wrappers are independent (the catalogue only fingerprints `.claude/**`
 * assets, and the plugin catalogue skips the cursor host directory); they run
 * first only for a stable, reproducible sequence. The lifecycle fixtures run
 * last: the Cursor wrappers write into templates/, which the fixtures hash.
 */
const GENERATORS_IN_ORDER = [
  'generate-cursor-wrappers.ts',
  'generate-claude-historical-catalogue.ts',
] as const;

const fixMode = process.argv.includes('--fix');
// Pre-commit's mode for commits that change CLI source and no other input.
const codexOnly = !fixMode && process.argv.includes('--codex-only');
if (!codexOnly) generatePluginInputs(!fixMode);

if (fixMode) {
  for (const script of GENERATORS_IN_ORDER) {
    console.log(`→ ${script}`);
    await runBunScript(script);
  }
  if (snapshotMode(repoRoot, process.env.SAFEWORD_SNAPSHOT_BASE || 'HEAD') === 'release') {
    await runBunScript('generate-codex-plugin.ts');
    console.log('→ generate-claude-plugin.ts (release)');
    await runBunScript('generate-claude-plugin.ts');
  }
  console.log('→ lifecycle origin-main fixtures (update, then verify)');
}

function checkCodexPlugin(): Promise<Failure | undefined> {
  return checkScript({
    surface: 'Codex plugin',
    script: 'check-codex-snapshot.ts',
    fix: 'check the candidate inputs or regenerate both plugins for a version bump',
  });
}

async function checkAllSurfaces(): Promise<(Failure | undefined)[]> {
  // Runs after the generators: the Cursor wrappers write into templates/, which it hashes.
  const lifecycleFailure = await lifecycleFixtureSurface({
    fix: fixMode,
    fixtureRoot: lifecycleFixtureRoot,
  });

  return Promise.all([
    checkCodexPlugin(),
    checkScript({
      surface: 'Claude candidate / release snapshot and historical catalogue',
      script: 'check-claude-snapshot.ts',
      fix: 'bun run generate:claude-historical-catalogue (then generate:claude-plugin for releases)',
    }),
    Promise.resolve(checkCursorWrappers()),
    Promise.resolve(lifecycleFailure),
  ]);
}

const surfaceResults = codexOnly ? [await checkCodexPlugin()] : await checkAllSurfaces();

const failures = surfaceResults.filter((failure): failure is Failure => failure !== undefined);

if (failures.length > 0) {
  console.error('Generated surface check failed:\n');
  for (const { surface, fix, detail, fixLabel = 'If stale, regenerate' } of failures) {
    console.error(`✗ ${surface}`);
    console.error(`  ${fixLabel}: (cd packages/cli && ${fix})`);
    if (detail) {
      console.error(
        detail
          .split('\n')
          .map(line => `    ${line}`)
          .join('\n'),
      );
    }
    console.error('');
  }
  console.error(
    'Or regenerate everything in dependency order:\n  scripts/dev bun packages/cli/scripts/check-generated-surfaces.ts --fix\nThen re-stage the regenerated files and commit again.',
  );
  process.exit(1);
}

if (codexOnly) {
  console.log('Codex plugin current.');
} else {
  console.log(
    fixMode
      ? 'Verified all 5 surfaces. Stage the regenerated files.'
      : 'All 5 generated surfaces current.',
  );
}
