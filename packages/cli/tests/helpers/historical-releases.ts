/**
 * Released Claude files for the suites that check today's classifier still
 * recognizes what past releases shipped.
 *
 * The bytes were copied from the v0.68.0, v0.69.0 and v0.72.0 release tags,
 * which the public repository does not carry. An edited copy no longer matches
 * its release digest in the historical catalogue, so the recognition tests
 * fail instead of agreeing with it.
 */

import { readFileSync } from 'node:fs';

const RELEASED_FILES = JSON.parse(
  readFileSync(new URL('../fixtures/claude-legacy-release-files.json', import.meta.url), 'utf8'),
) as Readonly<Record<string, Readonly<Record<string, string>>>>;

/** Reads the file a release installed at `installedPath`. */
export function readHistoricalTemplate(version: string, installedPath: string): string {
  const content = RELEASED_FILES[version]?.[installedPath];
  if (content === undefined) {
    throw new Error(`No copy of release ${version}'s ${installedPath} in the fixture.`);
  }
  return content;
}
