import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { describe, expect, it } from 'vitest';

import type { ReviewAuthor } from '../../src/review/contract.js';
import {
  builtInReviewRoutes,
  readConfiguredReviewRoutes,
  reviewRoutePlan,
} from '../../src/review/policy.js';

describe('review route policy', () => {
  function project(config: unknown): string {
    const directory = mkdtempSync(nodePath.join(tmpdir(), 'safeword-routes-'));
    mkdirSync(nodePath.join(directory, '.safeword'));
    writeFileSync(nodePath.join(directory, '.safeword', 'config.json'), JSON.stringify(config));
    return directory;
  }

  it('keeps preferred pairs and adds one independent OpenCode fallback', () => {
    expect(reviewRoutePlan('claude')).toEqual({
      author: 'claude',
      preferred: 'codex',
      independentFallback: 'opencode',
      degradedFallback: 'claude',
    });
    expect(reviewRoutePlan('codex')).toEqual({
      author: 'codex',
      preferred: 'claude',
      independentFallback: 'opencode',
      degradedFallback: 'codex',
    });
    expect(reviewRoutePlan('opencode')).toEqual({
      author: 'opencode',
      preferred: 'codex',
      independentFallback: 'claude',
      degradedFallback: 'opencode',
    });
  });

  it.each<ReviewAuthor>(['unknown'])(
    'keeps unsupported author %s outside review routing',
    author => {
      expect(reviewRoutePlan(author)).toBeUndefined();
    },
  );

  it('routes Cursor and Antigravity through Codex first then Claude without a same-host CLI', () => {
    for (const author of ['cursor', 'antigravity'] as const) {
      expect(reviewRoutePlan(author)).toEqual({
        author,
        preferred: 'codex',
        independentFallback: 'claude',
      });
      const routes = builtInReviewRoutes(project({}), author);
      expect(routes.every(route => route.independence === 'cross-agent')).toBe(true);
      expect(routes[0]?.reviewer).toBe('codex');
      expect(routes.at(-1)?.reviewer).toBe('claude');
    }
    expect(reviewRoutePlan('unknown')).toBeUndefined();
  });

  it('uses an ordered reviewer and model list as the complete route authority', () => {
    const cwd = project({
      crossAgentReviewRoutes: {
        claude: [
          { reviewer: 'opencode', model: 'vendor/model-b' },
          { reviewer: 'codex', model: 'model-a' },
          { reviewer: 'claude' },
        ],
      },
      crossAgentReviewPrimaryModel: { codex: 'legacy-primary' },
    });

    expect(readConfiguredReviewRoutes(cwd, 'claude')).toEqual([
      { reviewer: 'opencode', model: 'vendor/model-b', independence: 'cross-agent' },
      { reviewer: 'codex', model: 'model-a', independence: 'cross-agent' },
      { reviewer: 'claude', independence: 'degraded' },
    ]);
  });

  it('excludes legacy model settings when an ordered route list is configured', () => {
    const cwd = project({
      crossAgentReviewRoutes: { claude: [{ reviewer: 'opencode', model: 'vendor/model-b' }] },
      crossAgentReviewPrimaryModel: { codex: 'legacy-primary' },
      crossAgentReviewAlternateModel: { codex: 'legacy-alternate' },
    });

    expect(readConfiguredReviewRoutes(cwd, 'claude')).toEqual([
      { reviewer: 'opencode', model: 'vendor/model-b', independence: 'cross-agent' },
    ]);
  });

  it.each([
    { crossAgentReviewRoutes: { claude: [] } },
    { crossAgentReviewRoutes: { claude: [{ reviewer: 'codex', model: '--quiet' }] } },
    { crossAgentReviewRoutes: { claude: [{ reviewer: 'cursor' }] } },
  ])('rejects invalid ordered route configuration %#', config => {
    expect(() => readConfiguredReviewRoutes(project(config), 'claude')).toThrow(
      'crossAgentReviewRoutes',
    );
  });

  it('rejects unknown author keys instead of silently ignoring a typo', () => {
    const cwd = project({
      crossAgentReviewRoutes: {
        claude: [{ reviewer: 'codex' }],
        future: [{ reviewer: 'opencode' }],
      },
    });

    expect(() => readConfiguredReviewRoutes(cwd, 'claude')).toThrow(
      'contains an unsupported author key',
    );
  });

  it('leaves the existing plan in authority when ordered routes are absent', () => {
    const cwd = project({ crossAgentReviewAlternateModel: { codex: 'alternate' } });
    expect(readConfiguredReviewRoutes(cwd, 'claude')).toBeUndefined();
  });

  it('rejects malformed project configuration instead of silently falling back', () => {
    const cwd = project({});
    writeFileSync(nodePath.join(cwd, '.safeword', 'config.json'), '{ malformed');

    expect(() => readConfiguredReviewRoutes(cwd, 'claude')).toThrow('expected valid JSON');
  });
});
