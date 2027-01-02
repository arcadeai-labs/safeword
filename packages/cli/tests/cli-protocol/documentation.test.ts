import { globSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { describe, expect, it } from 'vitest';

import { compatibilityRoutes } from '../../src/cli-protocol/catalog.js';
import { candidatePlugin, testAsset } from '../helpers/claude-candidate.js';

const REPO_ROOT = nodePath.resolve(import.meta.dirname, '../../../..');
const CUSTOMER_GUIDANCE_SURFACES = [
  ['README.md', ''],
  ['ARCHITECTURE.md', ''],
  ['AGENTS.md', ''],
  ['features/safeword-lane.feature', ''],
  ['plugin', '**/*.{md,mdx}'],
  ['packages/website/src/content/docs', '**/*.{md,mdx}'],
  ['packages/cli/templates', '**/*.{md,mdx,feature,ts,sh,json,yml,yaml}'],
  ['packages/cli/codex-plugin/skills', '**/*.{md,mdx}'],
  ['packages/cli/src/health.ts', ''],
  ['packages/cli/src/utils/test-skeleton.ts', ''],
  ['packages/cli/src/packs', '**/files.ts'],
  ['packages/cli/src/templates/config.ts', ''],
  ['.claude/skills', '**/*.{md,mdx}'],
  ['.safeword/guides', '**/*.{md,mdx}'],
  ['.safeword/templates', '**/*.{md,mdx}'],
  ['.safeword/hooks', '**/*.{ts,sh}'],
] as const;

const DEPRECATED_INVOCATIONS = [
  /\b(?:bunx[ \t]+)?safeword(?:@latest)?[ \t]+(?:check|upgrade|diff|reset|sync-config)(?=$|[^\w-])/g,
  /\b(?:bunx[ \t]+)?safeword(?:@latest)?[ \t]+(?:architecture|sync-learnings|sync-tickets|codify|test-plan)(?=$|[^\w-])/g,
  /\b(?:bunx[ \t]+)?safeword(?:@latest)?[ \t]+(?:lint-gherkin|sync-tracker|connect|self-report|retro-reconcile)(?=$|[^\w-])/g,
  /\b(?:bunx[ \t]+)?safeword(?:@latest)?[ \t]+retro(?=[ \t]+--|`)/g,
] as const;

function surfaceFiles(path: string, pattern: string): string[] {
  const absolute = path === 'plugin' ? candidatePlugin : testAsset(path);
  if (pattern === '') return [absolute];
  return globSync(pattern, { cwd: absolute }).map(file => nodePath.join(absolute, file));
}

describe('public CLI documentation', () => {
  it('teaches canonical v0.70 command names instead of retained aliases', () => {
    const staleInvocations = CUSTOMER_GUIDANCE_SURFACES.flatMap(([path, pattern]) =>
      surfaceFiles(path, pattern),
    ).flatMap(file => {
      const content = readFileSync(file, 'utf8');
      const matches = DEPRECATED_INVOCATIONS.flatMap(pattern =>
        content.matchAll(pattern).toArray(),
      );
      return matches.map(match => ({
        file: nodePath.relative(REPO_ROOT, file),
        invocation: match[0],
      }));
    });

    expect(staleInvocations).toEqual([]);

    const canonicalLifecycleProse = [
      'README.md',
      'AGENTS.md',
      'ARCHITECTURE.md',
      '.claude/skills/versioning/SKILL.md',
      'packages/website/src/content/docs/getting-started/faq.mdx',
      'packages/website/src/content/docs/getting-started/quick-start.mdx',
      'packages/website/src/content/docs/reference/configuration.mdx',
      'packages/website/src/content/docs/reference/hooks-and-skills.mdx',
      'packages/cli/src/lifecycle/project-install.ts',
    ].map(file => ({ file, content: readFileSync(nodePath.join(REPO_ROOT, file), 'utf8') }));
    const staleLifecycleProse = canonicalLifecycleProse.flatMap(({ file, content }) =>
      [
        /safeword(?:@latest)?[ \t]+setup(?=$|[^\w-])/gimu,
        /safeword(?:@latest)?[ \t]+remove(?=$|[^\w-])/gimu,
        /\bSetup (writes|commits|scaffolds|creates|may remove)/gu,
        /(?:before running|retrying|converge) setup/giu,
        /Project setup/gu,
        /### Setup Convergence Flow/gu,
      ].flatMap(pattern =>
        content
          .matchAll(pattern)
          .filter(match => {
            const matchIndex = match.index ?? 0;
            const start = content.lastIndexOf('\n', matchIndex) + 1;
            const end = content.indexOf('\n', matchIndex);
            const line = end === -1 ? content.slice(start) : content.slice(start, end);
            return !/compatib|deprecated|historical|retained/iu.test(line);
          })
          .map(match => ({ file, phrase: match[0] }))
          .toArray(),
      ),
    );

    expect(staleLifecycleProse).toEqual([]);
  });

  it('keeps Claude context guidance aligned with current Claude Code behavior', () => {
    const templateGuide = readFileSync(
      nodePath.join(REPO_ROOT, 'packages/cli/templates/guides/context-files-guide.md'),
      'utf8',
    );
    const installedGuide = readFileSync(
      nodePath.join(REPO_ROOT, '.safeword/guides/context-files-guide.md'),
      'utf8',
    );
    const claudeContext = readFileSync(nodePath.join(REPO_ROOT, 'CLAUDE.md'), 'utf8');
    const sharedContext = readFileSync(nodePath.join(REPO_ROOT, 'AGENTS.md'), 'utf8');

    expect(installedGuide).toBe(templateGuide);
    expect(templateGuide).toContain('Claude Code supports `CLAUDE.local.md`');
    expect(templateGuide).toContain('`@~/.claude/my-project-instructions.md`');
    expect(templateGuide).toContain('max depth: 4 hops');
    expect(templateGuide).not.toContain('`*.local.md` is no longer recommended');
    expect(templateGuide).not.toContain('max depth: 5 hops');
    expect(claudeContext).toBe('@./AGENTS.md\n');
    expect(sharedContext).toContain('## Development and Release');
    expect(sharedContext).toContain('### Version Management');
    expect(sharedContext).toContain('### Test Execution');
    expect(sharedContext).toContain('Publish is CI-driven via OIDC trusted publishing');
  });

  it('keeps website links inside the published base path', () => {
    const config = readFileSync(
      nodePath.join(REPO_ROOT, 'packages/website/astro.config.mjs'),
      'utf8',
    );
    const base = /base: '(?<base>[^']+)'/u.exec(config)?.groups?.base;
    expect(base).toBeDefined();

    const strayLinks = surfaceFiles('packages/website/src/content/docs', '**/*.{md,mdx}').flatMap(
      file =>
        readFileSync(file, 'utf8')
          .matchAll(/(?:\]\(|href=")(?<url>\/[^)"\s]*)/gu)
          .map(match => match.groups?.url ?? '')
          .filter(url => url !== base && !url.startsWith(`${base}/`))
          .map(url => `${nodePath.basename(file)}: ${url}`)
          .toArray(),
    );
    expect(strayLinks).toEqual([]);
  });

  it('publishes the exhaustive lifecycle and compatibility reference', () => {
    const reference = readFileSync(
      nodePath.join(REPO_ROOT, 'packages/website/src/content/docs/reference/cli.mdx'),
      'utf8',
    );
    const compatibilitySection = reference
      .split('## Compatibility routes', 2)[1]
      ?.split('\n## ', 1)[0];

    expect(compatibilitySection).toBeDefined();
    for (const { route, replacement } of compatibilityRoutes) {
      const displayedRoute = route === 'bare safeword' ? 'bare `safeword`' : `\`${route}\``;
      expect(compatibilitySection, route).toContain(`| ${displayedRoute}`);
      expect(compatibilitySection, replacement).toContain(`\`${replacement}\``);
    }
    expect(reference).toContain('safeword review run <kind> <targets...> [--context <paths...>]');
    expect(reference).toContain('safeword retro record --type <bug|rough-edge|gap>');
    expect(reference).not.toMatch(/retro-relay|public-retros|retro run|public collector/u);
    expect(reference).toContain('Selects which user-profile plugins run in this project');
  });
});
