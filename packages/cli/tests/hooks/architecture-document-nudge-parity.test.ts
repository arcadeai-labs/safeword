/**
 * Differential test (P58R22 pattern) pinning the standalone hook-side
 * `resolveArchitectureNarrative` against the CLI copy in `configured-paths.ts`.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { resolveArchitectureNarrative as cliResolveArchitectureNarrative } from '../../src/utils/configured-paths.js';
import { resolveArchitectureNarrative as hookResolveArchitectureNarrative } from '../../templates/hooks/lib/architecture-document-nudge.js';
import { createTemporaryDirectory, removeTemporaryDirectory } from '../helpers.js';

const CONFIG_FIXTURES: Record<string, string | undefined> = {
  'no config file at all': undefined,
  'a configured relative path': JSON.stringify({ paths: { architecture: 'docs/arch.md' } }),
  'a configured directory': JSON.stringify({ paths: { architecture: 'docs/adr' } }),
  'an empty-string value': JSON.stringify({ paths: { architecture: '' } }),
  'a non-string value': JSON.stringify({ paths: { architecture: 7 } }),
  'no paths object': JSON.stringify({ installedPacks: [] }),
  'unparseable JSON': '{ not json',
};

describe('resolveArchitectureNarrative hook ⇄ CLI differential', () => {
  const context: { directory: string } = { directory: '' };

  beforeEach(() => {
    context.directory = createTemporaryDirectory();
  });

  afterEach(() => {
    removeTemporaryDirectory(context.directory);
  });

  for (const [name, config] of Object.entries(CONFIG_FIXTURES)) {
    it(`agrees on: ${name}`, () => {
      if (config !== undefined) {
        mkdirSync(nodePath.join(context.directory, '.safeword'), { recursive: true });
        writeFileSync(nodePath.join(context.directory, '.safeword', 'config.json'), config);
      }

      expect(hookResolveArchitectureNarrative(context.directory)).toEqual(
        cliResolveArchitectureNarrative(context.directory),
      );
    });
  }

  it('agrees on: a configured absolute path', () => {
    const absolute = nodePath.join(context.directory, 'elsewhere', 'arch.md');
    mkdirSync(nodePath.join(context.directory, '.safeword'), { recursive: true });
    writeFileSync(
      nodePath.join(context.directory, '.safeword', 'config.json'),
      JSON.stringify({ paths: { architecture: absolute } }),
    );

    expect(hookResolveArchitectureNarrative(context.directory)).toEqual(
      cliResolveArchitectureNarrative(context.directory),
    );
  });
});
