/**
 * A failed dependency install must say why it failed. Without the package
 * manager's own error, a registry outage, a half-published release, and a bad
 * version range all read as the same "Package installation failed".
 */

import { chmodSync } from 'node:fs';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createTemporaryDirectory,
  createTypeScriptPackageJson,
  INSTALL_DEPENDENCIES_ENV,
  removeTemporaryDirectory,
  runCli,
  writeTestFile,
} from '../helpers';

const REGISTRY_ERROR =
  'npm error notarget No matching version found for @typescript-eslint/visitor-keys@8.77.0.';

describe('install reports why dependency installation failed', () => {
  let temporaryDirectory: string;

  beforeEach(() => {
    temporaryDirectory = createTemporaryDirectory();
  });

  afterEach(() => {
    removeTemporaryDirectory(temporaryDirectory);
  });

  function installFailingNpm(stderr: string): string {
    writeTestFile(
      temporaryDirectory,
      'fake-bin/npm',
      `#!/usr/bin/env node
process.stderr.write(${JSON.stringify(stderr)});
process.exit(1);
`,
    );
    chmodSync(nodePath.join(temporaryDirectory, 'fake-bin/npm'), 0o755);
    return nodePath.join(temporaryDirectory, 'fake-bin');
  }

  const INFORMATIONAL_TAIL = Array.from(
    { length: 6 },
    (_, index) => `npm notice informational line ${String(index + 1)}`,
  ).join('\n');

  it.each([
    [
      'the error is near the end',
      `npm warn deprecated something@1.0.0\n${REGISTRY_ERROR}\nnpm error A complete log of this run can be found in: /tmp/npm.log\n`,
    ],
    [
      'more than five informational lines follow the error',
      `${REGISTRY_ERROR}\n${INFORMATIONAL_TAIL}\n`,
    ],
  ])('shows the package manager error when %s', async (_case, stderr) => {
    createTypeScriptPackageJson(temporaryDirectory);
    writeTestFile(temporaryDirectory, 'package-lock.json', '{"lockfileVersion":3}\n');
    const fakeBin = installFailingNpm(stderr);

    const result = await runCli(['install', '--agents', 'cursor'], {
      cwd: temporaryDirectory,
      env: { ...INSTALL_DEPENDENCIES_ENV, PATH: `${fakeBin}:${process.env.PATH ?? ''}` },
    });

    const output = `${result.stdout}\n${result.stderr}`;
    expect(output).toContain('Package installation failed.');
    expect(output).toContain(REGISTRY_ERROR);
  });
});
