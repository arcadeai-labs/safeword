import { readdirSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  assertCursorRuntimeAuthority,
  type RuntimeAuthorityAsset,
} from '../../src/plugin-runtime-authority.js';
import { createTemporaryDirectory, removeTemporaryDirectory } from '../helpers.js';
import { prepareLegacyProject } from '../helpers/legacy-project.js';

const project = createTemporaryDirectory();
const catalogue: RuntimeAuthorityAsset[] = [];

beforeAll(() => {
  prepareLegacyProject(project);
  catalogue.push(
    ...['.safeword/skills', '.cursor'].flatMap(root =>
      readdirSync(nodePath.join(project, root), { recursive: true, encoding: 'utf8' })
        .filter(path => /\.mdc?$/u.test(path))
        .map(path => ({
          relativePath: `${root}/${path}`,
          content: readFileSync(nodePath.join(project, root, path), 'utf8'),
        })),
    ),
  );
});

afterAll(() => {
  removeTemporaryDirectory(project);
});

describe('Cursor runtime authority', () => {
  it("accepts the generated Cursor catalogue's project authority", () => {
    expect(() => {
      assertCursorRuntimeAuthority(catalogue);
    }).not.toThrow();
  });

  it.each([
    'bun "${CLAUDE_PLUGIN_ROOT}/runtime/cli.js" project runtime audit',
    'npx tsx "${CLAUDE_PLUGIN_ROOT}/runtime/cli.js"',
    'bunx safeword --config "$CODEX_HOME/config.toml"',
    'python3 .codex/helper.py',
    'deno run .opencode/helper.ts',
    '. "$CODEX_HOME/lib.sh"',
    'CLI="${CLAUDE_PLUGIN_ROOT}/runtime/cli.js"\nbun "$CLI"',
    '.claude/skills/helper.sh',
    'ls ~/.claude/projects/; python3 .codex/helper.py',
    'bun .claude/projects/helper.ts',
    'bun "${CODEX_HOME:-$HOME/.codex}/sessions/../plugins/cache/helper.ts"',
  ])('rejects cross-host runtime regardless of command shape: %s', command => {
    const assets = catalogue.map(asset =>
      asset.relativePath === '.safeword/skills/audit/SKILL.md'
        ? {
            ...asset,
            content: `${asset.content}\n${command}\n`,
          }
        : asset,
    );
    expect(() => {
      assertCursorRuntimeAuthority(assets);
    }).toThrow('.safeword/skills/audit/SKILL.md');
  });
});
