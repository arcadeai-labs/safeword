/**
 * Package installs started by the test suite resolve against the npm registry as
 * it stood a day ago. A dependency published mid-run (typescript-eslint 8.77.0
 * went out package by package over seven minutes) otherwise fails resolution
 * with "No version matching … (but package exists)" and reads as a product bug.
 */

import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';

import { describe, expect, it } from 'vitest';

import { TEST_BUN_INSTALL_ARGS } from './helpers';

const HOUR_MS = 60 * 60 * 1000;

describe('test installs skip just-published package versions', () => {
  it('makes child npm resolve the registry as of at least a day ago', () => {
    // Outside the repository: npm refuses `config get` inside a workspace package.
    const before = execFileSync('npm', ['config', 'get', 'before'], {
      cwd: tmpdir(),
      encoding: 'utf8',
    }).trim();
    const age = Date.now() - Date.parse(before);

    expect(Number.isNaN(age), `npm before = ${before}`).toBe(false);
    expect(age).toBeGreaterThanOrEqual(23 * HOUR_MS);
    expect(age).toBeLessThan(49 * HOUR_MS);
  });

  it('makes test bun installs ignore versions published in the last day', () => {
    expect(TEST_BUN_INSTALL_ARGS).toEqual(['install', '--minimum-release-age=86400']);
  });
});
