import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { testAsset } from '../helpers/claude-candidate.js';

const readRepoFile = (relativePath: string): string =>
  readFileSync(testAsset(relativePath), 'utf8');

const expectNoHardcodedStableYear = (content: string): void => {
  expect(content).not.toContain('latest stable version 2025');
};

describe('dependency freshness instructions', () => {
  it.each([
    ['canonical SAFEWORD template', 'packages/cli/templates/SAFEWORD.md'],
    ['dogfood SAFEWORD copy', '.safeword/SAFEWORD.md'],
  ])('%s uses the current session date rather than a hardcoded year', (_label, path) => {
    const content = readRepoFile(path);

    expect(content).toContain('Adding a dependency');
    expect(content).toContain('current system date');
    expect(content).toContain('verify the current version for that date');
    expect(content).toContain('Pin what the registry reports today');
    expectNoHardcodedStableYear(content);
  });

  it.each([
    ['canonical quality-review skill', 'packages/cli/templates/skills/quality-review/SKILL.md'],
    ['dogfood Claude quality-review skill', '.claude/skills/quality-review/SKILL.md'],
    [
      'Codex plugin quality-review skill',
      'packages/cli/codex-plugin/skills/quality-review/SKILL.md',
    ],
  ])('%s uses the host-provided date rather than a hardcoded year', (_label, path) => {
    const content = readRepoFile(path);

    expect(content).toContain('host-provided current date');
    expectNoHardcodedStableYear(content);
  });

  it.each([
    [
      'canonical Cursor quality-review rule',
      'packages/cli/templates/cursor/rules/safeword-quality-reviewing.mdc',
    ],
    ['dogfood Cursor quality-review rule', '.cursor/rules/safeword-quality-reviewing.mdc'],
  ])('%s is a thin @reference, inheriting the skill freshness instruction', (_label, path) => {
    const content = readRepoFile(path);

    expect(content).toContain('@.safeword/skills/quality-review/SKILL.md');
  });

  it('the Codex plugin wires packaged UserPromptSubmit context through its bundled runtime', () => {
    const content = readRepoFile('packages/cli/codex-plugin/hooks.json');
    const manifest = JSON.parse(content) as {
      hooks: { UserPromptSubmit: { hooks: { command: string }[] }[] };
    };
    const commands = manifest.hooks.UserPromptSubmit.flatMap(entry =>
      entry.hooks.map(hook => hook.command),
    );

    expect(commands).toEqual([
      'bun --no-env-file --cwd "${PLUGIN_ROOT}" "${PLUGIN_ROOT}/runtime/cli.js" hook codex user-prompt-submit --plugin-hook',
    ]);
    expect(content).not.toContain('bunx');
    expect(content).not.toContain('npx');
    expect(content).not.toContain('.safeword/hooks/prompt-timestamp.ts');
  });
});
