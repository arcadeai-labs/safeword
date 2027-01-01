/**
 * Unit tests for alternative-formatter and SQL lint-config detection.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  detectAlternativeFormatter,
  hostFormatsSqlWithPrettier,
  projectOwnsAlternativeFormatter,
  sqlFixOptedIn,
} from '../../templates/hooks/lib/lint-config.js';

describe('detectAlternativeFormatter', () => {
  // A non-Prettier JS/TS formatter owns the repo's formatting → the lint hook
  // must skip Prettier rather than fight it (ticket V7GGJZ). Exact-filename
  // match, mirroring ALTERNATIVE_FORMATTER_FILES in presets/typescript/detect.ts.
  it('detects Biome and legacy Rome configs', () => {
    for (const file of ['biome.json', 'biome.jsonc', '.biome.json', '.biome.jsonc', 'rome.json']) {
      expect(detectAlternativeFormatter([file])).toBe(true);
    }
  });

  it('detects dprint configs (with and without leading dot)', () => {
    for (const file of ['dprint.json', '.dprint.json', 'dprint.jsonc', '.dprint.jsonc']) {
      expect(detectAlternativeFormatter([file])).toBe(true);
    }
  });

  it('detects oxfmt configs (rc + all 6 config extensions)', () => {
    for (const file of [
      '.oxfmtrc.json',
      '.oxfmtrc.jsonc',
      'oxfmt.config.js',
      'oxfmt.config.cjs',
      'oxfmt.config.mjs',
      'oxfmt.config.ts',
      'oxfmt.config.cts',
      'oxfmt.config.mts',
    ]) {
      expect(detectAlternativeFormatter([file])).toBe(true);
    }
  });

  it('detects deno configs', () => {
    for (const file of ['deno.json', 'deno.jsonc']) {
      expect(detectAlternativeFormatter([file])).toBe(true);
    }
  });

  it('is false for prettier-only or no formatter', () => {
    expect(detectAlternativeFormatter(['.prettierrc', 'package.json'])).toBe(false);
    expect(detectAlternativeFormatter(['README.md', 'tsconfig.json'])).toBe(false);
  });

  it('ignores disabled/backup alternative-formatter configs', () => {
    expect(detectAlternativeFormatter(['biome.json.bak'])).toBe(false);
    expect(detectAlternativeFormatter(['deno.json.disabled'])).toBe(false);
  });
});

describe('projectOwnsAlternativeFormatter', () => {
  // The gate the lint hook uses to decide whether to skip Prettier: reads the
  // project root and reports whether a non-Prettier formatter owns it (V7GGJZ).
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(path.join(tmpdir(), 'lint-owns-'));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('is true when a non-Prettier formatter owns the repo', () => {
    for (const config of ['biome.json', 'dprint.json', '.oxfmtrc.json', 'deno.json']) {
      const owned = mkdtempSync(path.join(tmpdir(), 'lint-owns-'));
      writeFileSync(path.join(owned, config), '{}');
      expect(projectOwnsAlternativeFormatter(owned)).toBe(true);
      rmSync(owned, { recursive: true, force: true });
    }
  });

  it('is true when an alternative formatter and a Prettier config both exist (alternative wins)', () => {
    writeFileSync(path.join(directory, 'biome.json'), '{}');
    writeFileSync(path.join(directory, '.prettierrc'), '{}');

    expect(projectOwnsAlternativeFormatter(directory)).toBe(true);
  });

  it('is false for a greenfield repo (no formatter)', () => {
    writeFileSync(path.join(directory, 'package.json'), '{}');

    expect(projectOwnsAlternativeFormatter(directory)).toBe(false);
  });

  it('is false when only a Prettier config is present (safeword formats with their config)', () => {
    writeFileSync(path.join(directory, '.prettierrc'), '{}');

    expect(projectOwnsAlternativeFormatter(directory)).toBe(false);
  });

  it('is false (does not throw) for a nonexistent directory', () => {
    expect(projectOwnsAlternativeFormatter(path.join(directory, 'nope'))).toBe(false);
  });
});

describe('hostFormatsSqlWithPrettier', () => {
  // The gate the SQL branch uses to defer to a host that formats SQL itself
  // via prettier-plugin-sql (#636/#638): host prettier runs, sqlfluff doesn't.
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(path.join(tmpdir(), 'sql-owns-'));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('is true when prettier-plugin-sql is installed in node_modules', () => {
    mkdirSync(path.join(directory, 'node_modules', 'prettier-plugin-sql'), { recursive: true });

    expect(hostFormatsSqlWithPrettier(directory)).toBe(true);
  });

  it('is false without the plugin (other node_modules content does not count)', () => {
    mkdirSync(path.join(directory, 'node_modules', 'prettier'), { recursive: true });

    expect(hostFormatsSqlWithPrettier(directory)).toBe(false);
  });

  it.each(['dependencies', 'devDependencies'] as const)(
    'is true when the plugin is declared in %s but not yet installed',
    dependencyField => {
      writeFileSync(
        path.join(directory, 'package.json'),
        JSON.stringify({ [dependencyField]: { 'prettier-plugin-sql': '^0.20.0' } }),
      );

      expect(hostFormatsSqlWithPrettier(directory)).toBe(true);
    },
  );

  it('is false for a malformed package.json', () => {
    writeFileSync(path.join(directory, 'package.json'), '{not json');

    expect(hostFormatsSqlWithPrettier(directory)).toBe(false);
  });

  it('is false (does not throw) for a nonexistent directory', () => {
    expect(hostFormatsSqlWithPrettier(path.join(directory, 'nope'))).toBe(false);
  });
});

describe('sqlFixOptedIn', () => {
  // Edit-time `sqlfluff fix` rewrites files beyond the agent's intended edit,
  // so it's opt-in via `.safeword/config.json` → sql.fix (#638). Anything
  // other than an explicit true reads as "off".
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(path.join(tmpdir(), 'sql-fix-'));
    mkdirSync(path.join(directory, '.safeword'), { recursive: true });
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  const writeConfig = (content: string): void => {
    writeFileSync(path.join(directory, '.safeword', 'config.json'), content);
  };

  it('is true only when sql.fix is explicitly true', () => {
    writeConfig(JSON.stringify({ installedPacks: ['sql'], sql: { fix: true } }));

    expect(sqlFixOptedIn(directory)).toBe(true);
  });

  it('is false when sql.fix is absent, false, or non-boolean', () => {
    writeConfig(JSON.stringify({ installedPacks: ['sql'] }));
    expect(sqlFixOptedIn(directory)).toBe(false);

    writeConfig(JSON.stringify({ sql: { fix: false } }));
    expect(sqlFixOptedIn(directory)).toBe(false);

    writeConfig(JSON.stringify({ sql: { fix: 'yes' } }));
    expect(sqlFixOptedIn(directory)).toBe(false);
  });

  it('is false when config.json is missing or malformed', () => {
    expect(sqlFixOptedIn(path.join(directory, 'nope'))).toBe(false);

    writeConfig('{not json');
    expect(sqlFixOptedIn(directory)).toBe(false);
  });
});
