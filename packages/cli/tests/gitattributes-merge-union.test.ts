/**
 * Legacy `.gitattributes` text-patch retirement and repository generated-file
 * presentation checks.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { reconcile } from '../src/reconcile.js';
import { SAFEWORD_SCHEMA } from '../src/schema.js';
import { createProjectContext } from '../src/utils/context.js';
import { createTemporaryDirectory, removeTemporaryDirectory } from './helpers.js';

const HEADER = '# Safeword - managed merge strategy for generated artifacts';
const repoRoot = nodePath.resolve(import.meta.dirname, '../../..');

const LEGACY_DEFAULT_BLOCK = [
  HEADER,
  '**/architecture.generated.md merge=union linguist-generated=true',
  '.project/tickets/INDEX.md merge=union linguist-generated=true',
  '.project/tickets/INDEX-completed.md merge=union linguist-generated=true',
  '',
].join('\n');

describe('repository generated-file presentation', () => {
  it.each([
    ['plugin/skills/bdd/SCENARIOS.md', 'true'],
    ['packages/cli/codex-plugin/runtime/cli.js', 'true'],
    ['plugin/README.md', 'unset'],
    ['packages/cli/codex-plugin/.codex-plugin/plugin.json', 'unset'],
    ['packages/cli/codex-plugin/hooks.json', 'unset'],
  ])('marks %s as linguist-generated=%s', (relative, expected) => {
    const result = execFileSync('git', ['check-attr', 'linguist-generated', '--', relative], {
      cwd: repoRoot,
      encoding: 'utf8',
    }).trim();

    expect(result).toBe(`${relative}: linguist-generated: ${expected}`);
  });
});

describe('retired .gitattributes merge=union block cleanup', () => {
  let cwd: string;

  beforeEach(() => {
    cwd = createTemporaryDirectory();
    writeFileSync(nodePath.join(cwd, 'package.json'), JSON.stringify({ name: 'consumer' }));
  });

  afterEach(() => {
    removeTemporaryDirectory(cwd);
  });

  it('does not create .gitattributes on fresh install', async () => {
    await reconcile(SAFEWORD_SCHEMA, 'install', createProjectContext(cwd));

    expect(existsSync(nodePath.join(cwd, '.gitattributes'))).toBe(false);
  });

  it('removes .gitattributes on upgrade when Safeword block was the sole content', async () => {
    writeFileSync(nodePath.join(cwd, '.gitattributes'), LEGACY_DEFAULT_BLOCK);

    await reconcile(SAFEWORD_SCHEMA, 'upgrade', createProjectContext(cwd));

    expect(existsSync(nodePath.join(cwd, '.gitattributes'))).toBe(false);
  });

  it.each(['upgrade', 'uninstall'] as const)('preserves customer CRLF rules on %s', async mode => {
    const file = nodePath.join(cwd, '.gitattributes');
    const before = '*.png binary\r\n';
    const after = 'docs/tickets/INDEX.md merge=union linguist-generated=true\r\n';
    writeFileSync(file, before + LEGACY_DEFAULT_BLOCK.replaceAll('\n', '\r\n') + after);

    await reconcile(SAFEWORD_SCHEMA, mode, createProjectContext(cwd));

    expect(readFileSync(file, 'utf8')).toBe(before + after);
  });

  it("strips the legacy block while preserving a consumer's own .gitattributes rules", async () => {
    const customerRule = 'docs/tickets/INDEX.md merge=union linguist-generated=true';
    writeFileSync(
      nodePath.join(cwd, '.gitattributes'),
      `*.png binary\n${LEGACY_DEFAULT_BLOCK}${customerRule}\n`,
    );

    await reconcile(SAFEWORD_SCHEMA, 'upgrade', createProjectContext(cwd));

    const content = readFileSync(nodePath.join(cwd, '.gitattributes'), 'utf8');
    expect(content).toContain('*.png binary');
    expect(content).toContain(customerRule);
    expect(content).not.toContain(HEADER);
    expect(content).not.toContain('.project/tickets/INDEX.md');
  });

  it('strips a legacy block even after paths.projectRoot changed', async () => {
    writeFileSync(nodePath.join(cwd, '.gitattributes'), `*.png binary\n${LEGACY_DEFAULT_BLOCK}`);
    mkdirSync(nodePath.join(cwd, '.safeword'), { recursive: true });
    writeFileSync(
      nodePath.join(cwd, '.safeword', 'config.json'),
      JSON.stringify({ paths: { projectRoot: 'team-ns' } }),
    );

    await reconcile(SAFEWORD_SCHEMA, 'upgrade', createProjectContext(cwd));

    const content = readFileSync(nodePath.join(cwd, '.gitattributes'), 'utf8');
    expect(content).toContain('*.png binary');
    expect(content).not.toContain(HEADER);
    expect(content).not.toContain('.project/tickets/INDEX.md');
  });
});
