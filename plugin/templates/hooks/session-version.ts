#!/usr/bin/env bun
// Safeword: Display version on session start (SessionStart)
// Shows current safeword version and confirms hooks are active

import { existsSync } from 'node:fs';
import nodePath from 'node:path';
import { readSessionProjectDirectory } from './lib/project-directory.ts';
import { pinnedSafewordVersion } from './lib/safeword-cli.ts';

const projectDir = readSessionProjectDirectory();
const safewordDir = `${projectDir}/.safeword`;

// Not a safeword project, skip silently
if (!existsSync(safewordDir)) {
  process.exit(0);
}

// Native Claude's dispatcher passes its verified version and the path to its
// bundled CLI. Require that CLI in the executing hook's runtime directory
// so project-local hooks ignore the context inherited from another plugin.
const runtimeDirectory = nodePath.dirname(import.meta.dirname);
const nativeHook =
  nodePath.basename(runtimeDirectory) === 'runtime' &&
  process.env.SAFEWORD_PLUGIN_CLI === nodePath.join(runtimeDirectory, 'cli.js');
const pluginVersion = (nativeHook && process.env.SAFEWORD_PLUGIN_VERSION) || undefined;
const version = pluginVersion ?? pinnedSafewordVersion(projectDir);
const installation =
  pluginVersion === undefined ? 'Safeword Claude Config' : 'Safeword Claude plugin';

if (version === undefined) {
  console.log(
    `${installation} version unavailable - run 'safeword doctor' to check the installation.`,
  );
  process.exit(0);
}

console.log(`${installation} v${version} installed - auto-linting and quality review active`);
