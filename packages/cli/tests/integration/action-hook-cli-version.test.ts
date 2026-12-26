/**
 * Ticket 8VG20K: an action hook outside a plugin runs exactly the installed
 * Safeword version — the project's own package only when it matches
 * `.safeword/version`, otherwise the pinned published package, run through
 * the real `bunx` against a local registry.
 */

import { spawnSync } from 'node:child_process';
import { chmodSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createTemporaryDirectory, removeTemporaryDirectory, writeTestFile } from '../helpers';
import { publishSafeword } from '../helpers/local-npm-registry.js';

const SYNC_LEARNINGS_HOOK = nodePath.resolve(
  import.meta.dirname,
  '../../templates/hooks/post-tool-sync-learnings.ts',
);

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) removeTemporaryDirectory(directory);
});

function scratch(): string {
  const directory = createTemporaryDirectory();
  directories.push(directory);
  return directory;
}

const recordAs = (label: string) =>
  `require('node:fs').writeFileSync(process.env.MARKER, ${JSON.stringify(label)});\n`;

function cliRunByActionHook(installedVersion: string): string {
  const project = scratch();
  const marker = nodePath.join(project, 'ran');
  const learningFile = nodePath.join(project, '.project/learnings/demo.md');
  writeTestFile(project, '.safeword/version', '1.2.3\n');
  writeTestFile(project, '.project/learnings/demo.md', '# Demo\n\nCovers: demo\n');
  writeTestFile(
    project,
    'node_modules/safeword/package.json',
    JSON.stringify({ name: 'safeword', version: installedVersion, bin: { safeword: 'cli.js' } }),
  );
  const installedLabel = `installed ${installedVersion}`;
  const installedCli = `#!/usr/bin/env node\n${recordAs(installedLabel)}`;
  writeTestFile(project, 'node_modules/safeword/cli.js', installedCli);
  writeTestFile(project, 'node_modules/.bin/safeword', installedCli);
  chmodSync(nodePath.join(project, 'node_modules/safeword/cli.js'), 0o755);
  chmodSync(nodePath.join(project, 'node_modules/.bin/safeword'), 0o755);
  const published = publishSafeword({
    root: scratch(),
    version: '1.2.3',
    cliSource: recordAs('published 1.2.3'),
  });
  const temporary = scratch();

  try {
    const result = spawnSync('bun', [SYNC_LEARNINGS_HOOK], {
      cwd: project,
      input: JSON.stringify({
        tool_name: 'Write',
        cwd: project,
        tool_input: { file_path: learningFile },
      }),
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: project,
        CLAUDE_PLUGIN_ROOT: '',
        SAFEWORD_PLUGIN_CLI: '',
        MARKER: marker,
        BUN_CONFIG_REGISTRY: published.registry,
        BUN_INSTALL_CACHE_DIR: published.cache,
        TMPDIR: temporary,
      },
      encoding: 'utf8',
      timeout: 40_000,
    });
    expect(result.status, result.stderr).toBe(0);
    return readFileSync(marker, 'utf8');
  } finally {
    published.stop();
  }
}

describe('action hooks run the installed Safeword version', () => {
  it.each([
    ['1.2.3', 'installed 1.2.3'],
    ['9.0.0', 'published 1.2.3'],
  ])('with node_modules safeword %s the hook runs %s', (installedVersion, expected) => {
    expect(cliRunByActionHook(installedVersion)).toBe(expected);
  });
});
