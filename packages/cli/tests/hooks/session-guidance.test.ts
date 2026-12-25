import { readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { describe, expect, it } from 'vitest';

import { SETTINGS_HOOKS } from '../../src/templates/config.js';
import { candidatePlugin } from '../helpers/claude-candidate.js';

describe('Claude session guidance', () => {
  it('configures one phase-neutral context command for every SessionStart source', () => {
    const replyEntries = SETTINGS_HOOKS.SessionStart.filter(entry =>
      entry.hooks.some(hook => hook.command.includes('session-reply-format.ts')),
    );
    const standingEntries = SETTINGS_HOOKS.SessionStart.filter(entry =>
      entry.hooks.some(hook => hook.command.includes('session-safeword-context.ts')),
    );

    expect(replyEntries).toHaveLength(0);
    expect(standingEntries[0]).not.toHaveProperty('matcher');
    expect(standingEntries).toHaveLength(1);
  });

  it('routes generated plugin SessionStart hooks through one verified dispatcher boundary', () => {
    const manifest = JSON.parse(
      readFileSync(nodePath.join(candidatePlugin, 'hooks/hooks.json'), 'utf8'),
    ) as {
      hooks: { SessionStart: { hooks: { command: string }[] }[] };
    };
    const commands = manifest.hooks.SessionStart.flatMap(entry =>
      entry.hooks.map(hook => hook.command),
    );

    expect(commands).toEqual([
      'bun --no-env-file --cwd "${CLAUDE_PLUGIN_ROOT}" "${CLAUDE_PLUGIN_ROOT}"/runtime/dispatch.js SessionStart --event-group',
    ]);
  });
});
