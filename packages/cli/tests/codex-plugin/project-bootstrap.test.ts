import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { withoutCodexProjectBootstrap } from '../../src/codex-plugin/project-bootstrap.js';

const legacy = readFileSync(
  new URL('../fixtures/legacy-codex-startup.toml', import.meta.url),
  'utf8',
);

describe('retired Codex project startup hooks', () => {
  it('removes only the shipped pair and preserves user hooks and formatting', () => {
    const before =
      '[[hooks.SessionStart]]\n[[hooks.SessionStart.hooks]]\ncommand = "echo keep"\n\n';
    const after = '[mcp_servers.github]\ncommand = "gh-mcp"\n';
    for (const ending of ['\n', '\r\n']) {
      const original = (before + legacy + after).replaceAll('\n', () => ending);
      const cleaned = withoutCodexProjectBootstrap(original);
      expect(cleaned).toBe((before + after).replaceAll('\n', () => ending));
      expect(withoutCodexProjectBootstrap(cleaned)).toBe(cleaned);
    }
    expect(withoutCodexProjectBootstrap(legacy.trimEnd())).toBe('');
  });

  it('never deletes user edits inside the marked block', () => {
    const edited = legacy.replace('timeout = 120', 'timeout = 30');
    expect(() => withoutCodexProjectBootstrap(edited)).toThrow('modified');
  });

  it('refuses malformed markers and unrecognized bootstrap ownership', () => {
    expect(() =>
      withoutCodexProjectBootstrap('# --- safeword codex bootstrap: begin ---\n'),
    ).toThrow('malformed Safeword bootstrap markers');
    expect(() =>
      withoutCodexProjectBootstrap(
        '[[hooks.SessionStart.hooks]]\ncommand = "bunx --bun safeword@latest codex bootstrap"\n',
      ),
    ).toThrow('unrecognized Safeword bootstrap command');
    expect(() =>
      withoutCodexProjectBootstrap(
        "[[hooks.SessionStart.hooks]]\ncommand = 'bun .safeword/hooks/dependency-bootstrap.ts'\n",
      ),
    ).toThrow('unrecognized Safeword bootstrap command');
  });
});
