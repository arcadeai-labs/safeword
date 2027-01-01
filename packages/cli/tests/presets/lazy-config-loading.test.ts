/**
 * Test Suite: Lazy & Unbundled Framework ESLint Plugin Loading
 *
 * All 10 framework-specific ESLint plugins (Storybook, Turbo, Playwright,
 * TanStack Query, better-tailwindcss, Next.js, Astro, @eslint-react,
 * react-hooks, and Vitest) are unbundled optional peer dependencies that must
 * NOT be shipped in `packages/cli/package.json` production `dependencies` and
 * must NOT load into Node memory when a consumer simply imports `eslintPlugin`.
 *
 * Three layers of verification:
 *
 * 1. **Package contract test:** none of the 10 framework plugins appear in
 *    `packages/cli/package.json` `dependencies`; all 10 appear in
 *    `peerDependencies` with `peerDependenciesMeta[pkg].optional === true`.
 *
 * 2. **Structural test (deterministic):** each config source file must not have a
 *    top-level static `import xPlugin from '<eslint-plugin-name>'`. The plugin must
 *    be loaded lazily inside a function body via `optionalRequire`.
 *
 * 3. **Behavioral test (subprocess):** spawn a fresh Node process, import the
 *    built `eslintPlugin`, inspect `require.cache` for CJS-detectable plugins.
 */

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { describe, expect, it } from 'vitest';

import { testCliRoot } from '../helpers.js';

const CLI_ROOT = nodePath.resolve(__dirname, '../..');

/** Source file → package name it must lazy-load as an optional peer dependency. */
const STACK_CONFIG_SOURCES: readonly { source: string; pluginPackage: string }[] = [
  {
    source: 'src/presets/typescript/eslint-configs/storybook.ts',
    pluginPackage: 'eslint-plugin-storybook',
  },
  {
    source: 'src/presets/typescript/eslint-configs/turbo.ts',
    pluginPackage: 'eslint-plugin-turbo',
  },
  {
    source: 'src/presets/typescript/eslint-configs/playwright.ts',
    pluginPackage: 'eslint-plugin-playwright',
  },
  {
    source: 'src/presets/typescript/eslint-configs/tanstack-query.ts',
    pluginPackage: '@tanstack/eslint-plugin-query',
  },
  {
    source: 'src/presets/typescript/eslint-configs/tailwind.ts',
    pluginPackage: 'eslint-plugin-better-tailwindcss',
  },
  {
    source: 'src/presets/typescript/eslint-configs/recommended-nextjs.ts',
    pluginPackage: '@next/eslint-plugin-next',
  },
  {
    source: 'src/presets/typescript/eslint-configs/recommended-react.ts',
    pluginPackage: '@eslint-react/eslint-plugin',
  },
  {
    source: 'src/presets/typescript/eslint-configs/recommended-react.ts',
    pluginPackage: 'eslint-plugin-react-hooks',
  },
  {
    source: 'src/presets/typescript/eslint-configs/astro.ts',
    pluginPackage: 'eslint-plugin-astro',
  },
  {
    source: 'src/presets/typescript/eslint-configs/vitest.ts',
    pluginPackage: '@vitest/eslint-plugin',
  },
];

/** CJS-loadable plugins where require.cache inspection is reliable. */
const CJS_DETECTABLE_PLUGINS = [
  'eslint-plugin-turbo',
  'eslint-plugin-playwright',
  '@next/eslint-plugin-next',
  'eslint-plugin-react-hooks',
  '@vitest/eslint-plugin',
];

/**
 * Match every top-level `import ... from '<package>'` statement in a source file
 * and return the captured package names. Static regex (no dynamic construction)
 * so we don't trip `security/detect-non-literal-regexp`.
 */
const TOP_LEVEL_IMPORT_RE = /^[ \t]*import\s[^;]*?\sfrom\s+['"]([^'"]+)['"][ \t]*;?$/gm;

function topLevelImportedPackages(sourceContent: string): string[] {
  const packages: string[] = [];
  for (const match of sourceContent.matchAll(TOP_LEVEL_IMPORT_RE)) {
    if (match[1]) packages.push(match[1]);
  }
  return packages;
}

describe('Unbundled framework ESLint plugins (package contract)', () => {
  const packageJson = JSON.parse(readFileSync(nodePath.join(CLI_ROOT, 'package.json'), 'utf8')) as {
    dependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    peerDependenciesMeta?: Record<string, { optional?: boolean }>;
  };

  for (const { pluginPackage } of STACK_CONFIG_SOURCES) {
    it(`${pluginPackage} is an optional peerDependency and not a production dependency`, () => {
      expect(packageJson.dependencies?.[pluginPackage]).toBeUndefined();
      expect(packageJson.peerDependencies?.[pluginPackage]).toBeDefined();
      expect(packageJson.peerDependenciesMeta?.[pluginPackage]).toEqual({ optional: true });
    });
  }
});

describe('Lazy ESLint plugin loading (structural)', () => {
  for (const { source, pluginPackage } of STACK_CONFIG_SOURCES) {
    it(`${nodePath.basename(source)} does not statically import ${pluginPackage} at top level`, () => {
      const content = readFileSync(nodePath.join(CLI_ROOT, source), 'utf8');
      const topLevelImports = topLevelImportedPackages(content);
      expect(topLevelImports).not.toContain(pluginPackage);
    });
  }
});

describe('Lazy config array semantics (Proxy preserves array shape)', () => {
  it('configs.storybook still returns a spreadable array with rules', async () => {
    const { eslintPlugin } = await import('../../src/presets/typescript/index.js');
    const config = eslintPlugin.configs.storybook;
    expect(Array.isArray([...config])).toBe(true);
    expect(config.length).toBeGreaterThan(0);
    const rulesEntry = config.find(c => c && typeof c === 'object' && 'rules' in c);
    expect(rulesEntry).toBeDefined();
  });

  it('configs.tanstackQuery returns a spreadable array', async () => {
    const { eslintPlugin } = await import('../../src/presets/typescript/index.js');
    const config = eslintPlugin.configs.tanstackQuery;
    const spread = [...config];
    expect(spread.length).toBeGreaterThan(0);
    expect(spread[0]).toMatchObject({ name: 'safeword/tanstack-query' });
  });

  it('configs.tailwind returns a spreadable array', async () => {
    const { eslintPlugin } = await import('../../src/presets/typescript/index.js');
    const config = eslintPlugin.configs.tailwind;
    const spread = [...config];
    expect(spread.length).toBeGreaterThan(0);
    expect(spread[0]).toMatchObject({ name: 'safeword/tailwind' });
  });

  it('configs.vitest returns a spreadable array', async () => {
    const { eslintPlugin } = await import('../../src/presets/typescript/index.js');
    const config = eslintPlugin.configs.vitest;
    const spread = [...config];
    expect(spread.length).toBeGreaterThan(0);
    expect(spread[0]).toMatchObject({ name: 'safeword/vitest' });
  });
});

describe('Lazy ESLint plugin loading (behavioral)', () => {
  it('does not eagerly load CJS-detectable plugins when eslintPlugin is imported', () => {
    const distributionEntry = nodePath.join(testCliRoot, 'dist/presets/typescript/index.js');
    const script = `
      import { eslintPlugin } from ${JSON.stringify(distributionEntry)};
      if (!eslintPlugin) throw new Error('eslintPlugin import failed');
      const { createRequire } = await import('node:module');
      const require = createRequire(import.meta.url);
      const targets = ${JSON.stringify(CJS_DETECTABLE_PLUGINS)};
      const loaded = targets.filter(name =>
        Object.keys(require.cache).some(cachedPath =>
          cachedPath.includes('/node_modules/' + name + '/')
        )
      );
      process.stdout.write(JSON.stringify(loaded));
    `;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      encoding: 'utf8',
      cwd: CLI_ROOT,
      timeout: 30_000,
    });
    if (result.status !== 0) {
      throw new Error(
        `Subprocess failed (status=${result.status}): ${result.stderr || result.stdout}`,
      );
    }
    const loaded = JSON.parse(result.stdout) as string[];
    expect(loaded).toEqual([]);
  });
});
