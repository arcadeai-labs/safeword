/**
 * Regression tests for standing ticket-creation guidance in SAFEWORD.md (ticket 158, slice 6).
 *
 * Asserts that the find-max-and-increment guidance is gone and the
 * local-first `safeword ticket new` resolver instruction is in place in SAFEWORD.md. Also walks every shipped
 * template under packages/cli/templates/ to guard against the same pattern
 * resurfacing elsewhere.
 *
 * Cheap content asserts — no spawning, no fs writes.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import nodePath from 'node:path';

import { describe, expect, it } from 'vitest';

const REPO_ROOT = nodePath.resolve(import.meta.dirname, '..', '..', '..', '..');
const TICKET_GUIDANCE_PATH = nodePath.join(
  REPO_ROOT,
  'packages',
  'cli',
  'templates',
  'SAFEWORD.md',
);
const TEMPLATES_ROOT = nodePath.join(REPO_ROOT, 'packages', 'cli', 'templates');

function readGuidance(): string {
  return readFileSync(TICKET_GUIDANCE_PATH, 'utf8');
}

function walkMarkdown(directory: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(directory)) {
    const fullPath = nodePath.join(directory, entry);
    if (statSync(fullPath).isDirectory()) {
      found.push(...walkMarkdown(fullPath));
    } else if (entry.endsWith('.md')) {
      found.push(fullPath);
    }
  }
  return found;
}

describe('standing ticket guidance in SAFEWORD.md (template)', () => {
  it('does not contain the substring "highest" (find-max-and-increment regression)', () => {
    expect(readGuidance().toLowerCase()).not.toContain('highest');
  });

  it('does not contain the substring "increment" (find-max-and-increment regression)', () => {
    expect(readGuidance().toLowerCase()).not.toContain('increment');
  });

  it('documents the local-first resolver for `safeword ticket new`', () => {
    const guidance = readGuidance();
    expect(guidance).toContain('if [ -x node_modules/.bin/safeword ]; then');
    expect(guidance).toContain('SW="node_modules/.bin/safeword"');
    expect(guidance).toContain('elif [ -f packages/cli/src/cli.ts ]; then');
    expect(guidance).toContain('SW="bun packages/cli/src/cli.ts"');
    expect(guidance).toContain('else SW="bunx safeword"; fi');
    expect(guidance).toContain('$SW ticket new <slug>');
    expect(guidance).not.toContain('`safeword ticket new');
  });

  it('documents the current ticket folder shape created by the CLI', () => {
    const guidance = readGuidance();
    expect(guidance).toContain('<namespace-root>/tickets/{ID}-{slug}/');
    expect(guidance).toContain('7K9M3P-login-bug/');
  });

  it('does not describe ID-only folders as the new ticket format', () => {
    const guidance = readGuidance();
    expect(guidance).not.toContain('folder name is the ID alone');
    expect(guidance).not.toContain('New format: folder = Crockford ID');
  });
});

describe('all shipped templates (packages/cli/templates/**/*.md)', () => {
  it('do not contain the substring "find the highest" (broader regression net)', () => {
    const offenders: string[] = [];
    for (const file of walkMarkdown(TEMPLATES_ROOT)) {
      if (readFileSync(file, 'utf8').toLowerCase().includes('find the highest')) {
        offenders.push(nodePath.relative(REPO_ROOT, file));
      }
    }
    expect(offenders).toEqual([]);
  });
});
