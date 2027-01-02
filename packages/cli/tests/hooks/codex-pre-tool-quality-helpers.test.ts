import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';

import { describe, expect, it } from 'vitest';

import { translateCodexInputToClaudeInputs } from '../../templates/hooks/codex/pre-tool-quality-helpers.js';

describe('Codex pre-tool quality translation', () => {
  it.each(['Bash', 'apply_patch'])('preserves the host cwd for %s policy evaluation', tool_name => {
    const input = {
      cwd: '/project/nested',
      tool_name,
      tool_input: {
        command:
          '*** Begin Patch\n*** Add File: source.ts\n+export const value = 1;\n*** End Patch',
      },
    };
    expect(translateCodexInputToClaudeInputs(input)[0]).toMatchObject({ cwd: '/project/nested' });
  });

  it('preserves apply_patch context around a GREEN checkbox transition', () => {
    const [translated] = translateCodexInputToClaudeInputs({
      tool_name: 'apply_patch',
      tool_input: {
        command: [
          '*** Begin Patch',
          '*** Update File: .project/tickets/T1/test-definitions.md',
          '@@',
          '### Scenario: exact boundary',
          '',
          '-- [ ] GREEN',
          '+- [x] GREEN abc1234',
          '*** End Patch',
        ].join('\n'),
      },
    });

    expect(translated).toMatchObject({
      tool_name: 'Edit',
      tool_input: {
        old_string: '### Scenario: exact boundary\n\n- [ ] GREEN',
        new_string: '### Scenario: exact boundary\n\n- [x] GREEN abc1234',
      },
    });
  });
});

describe('Codex pre-tool gate that cannot give a verdict', () => {
  it.each([
    ['is killed', "process.kill(process.pid, 'SIGKILL');\nsetInterval(() => {}, 1000);\n"],
    ['fails to load', "await import('./missing.ts');\n"],
  ])('refuses the patch at the first file, with a reason, when the gate %s', (_, gate) => {
    const root = mkdtempSync(nodePath.join(tmpdir(), 'codex-gate-'));
    try {
      const hooks = nodePath.join(root, 'hooks');
      cpSync(nodePath.resolve(import.meta.dirname, '../../templates/hooks'), hooks, {
        recursive: true,
      });
      const runs = nodePath.join(root, 'runs');
      writeFileSync(
        nodePath.join(hooks, 'pre-tool-quality.ts'),
        `(await import('node:fs')).appendFileSync(${JSON.stringify(runs)}, 'x');\n${gate}`,
      );

      const result = spawnSync('bun', [nodePath.join(hooks, 'codex/pre-tool-quality.ts')], {
        cwd: root,
        env: { ...process.env, CLAUDE_PROJECT_DIR: root },
        encoding: 'utf8',
        input: JSON.stringify({
          session_id: 'gate',
          tool_name: 'apply_patch',
          tool_input: {
            command:
              '*** Begin Patch\n*** Add File: a.ts\n+a\n*** Add File: b.ts\n+b\n*** End Patch',
          },
        }),
      });

      // Exit 2 with a reason on stderr is the only exit Codex documents as a refusal.
      expect(result.status).toBe(2);
      expect(result.stderr).toContain('so this action was blocked');
      // Checking the rest could overrun Codex's time limit, which would let the patch through.
      expect(readFileSync(runs, 'utf8')).toBe('x');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
