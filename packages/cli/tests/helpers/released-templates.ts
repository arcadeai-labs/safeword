/**
 * Released template bytes for the legacy Claude releases the migration still supports.
 *
 * Several suites verify that today's classifier recognizes the exact bytes a past
 * release shipped. The public repository no longer carries those releases' git tags,
 * so the bytes live under tests/fixtures/claude-legacy-releases/<version>/<installed path>.
 *
 * A vendored copy alone could be edited until it agrees with the classifier. Every read
 * therefore checks the file against the SHA-256 the historical catalogue recorded when it
 * was generated from the real release tags, so an edited fixture fails loudly instead of
 * quietly agreeing.
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { CLAUDE_HISTORICAL_CATALOGUE } from '../../src/claude-plugin/historical-catalogue.generated.js';

const fixtureRoot = nodePath.resolve(import.meta.dirname, '../fixtures/claude-legacy-releases');

type ReleaseFiles = Record<string, Record<string, string>>;

function cataloguedDigest(version: string, installedPath: string): string | undefined {
  const releases = CLAUDE_HISTORICAL_CATALOGUE.releases as unknown as Record<
    string,
    { files: ReleaseFiles[string]; hook_files: ReleaseFiles[string] }
  >;
  const release = releases[version];
  return release?.files[installedPath] ?? release?.hook_files[installedPath];
}

/** Reads the released template bytes installed at `installedPath`, verified against the catalogue. */
export function readHistoricalTemplate(version: string, installedPath: string): string {
  const expected = cataloguedDigest(version, installedPath);
  if (expected === undefined) {
    throw new Error(`Release ${version} has no catalogued file at ${installedPath}.`);
  }
  const fixture = nodePath.join(fixtureRoot, version, installedPath);
  const content = readFileSync(fixture, 'utf8');
  const actual = createHash('sha256').update(content).digest('hex');
  if (actual !== expected) {
    throw new Error(
      `Fixture ${version}/${installedPath} does not match the released bytes recorded in the catalogue.`,
    );
  }
  return content;
}

/** Fails when a version this suite reads has no catalogue record or no fixture directory. */
export function requireHistoricalReleaseFixtures(versions: readonly string[]): void {
  const missing = versions.filter(
    version =>
      !Object.keys(CLAUDE_HISTORICAL_CATALOGUE.releases).includes(version) ||
      !existsSync(nodePath.join(fixtureRoot, version)),
  );
  if (missing.length > 0) {
    throw new Error(`No catalogued release fixtures for: ${missing.join(', ')}.`);
  }
}
