import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { withoutCodexProjectBootstrap } from '../../src/codex-plugin/project-bootstrap.js';

function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8');
}

const legacy = fixture('legacy-codex-startup.toml');

describe('retired Codex project startup hooks', () => {
  it.each([
    { version: '0.78 and later', block: legacy },
    { version: '0.73 to 0.77', block: fixture('legacy-codex-startup-0.77.toml') },
    { version: 'edited by hand', block: legacy.replace('timeout = 120', 'timeout = 30') },
  ])('removes only the marked block ($version) and keeps user settings', ({ block }) => {
    const before =
      '[[hooks.SessionStart]]\n[[hooks.SessionStart.hooks]]\ncommand = "echo keep"\n\n';
    const after = '[mcp_servers.github]\ncommand = "gh-mcp"\n';
    for (const ending of ['\n', '\r\n']) {
      const original = (before + block + after).replaceAll('\n', () => ending);
      const cleaned = withoutCodexProjectBootstrap(original);
      expect(cleaned).toBe((before + after).replaceAll('\n', () => ending));
      expect(withoutCodexProjectBootstrap(cleaned)).toBe(cleaned);
    }
    expect(withoutCodexProjectBootstrap(block.trimEnd())).toBe('');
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
