import { describe, expect, it } from 'vitest';

import {
  type AutoUpgradeOutcome,
  toClaudeAutoUpgradeResponse,
  toCodexSessionStartResponse,
} from '../../templates/hooks/lib/auto-upgrade.js';

describe('auto-upgrade hook response mapping', () => {
  it('keeps Claude major-version notices on the asyncRewake exit-2 path', () => {
    const outcome: AutoUpgradeOutcome = {
      kind: 'notify',
      message: 'v2.0.0 available (major) - run `bunx safeword@2.0.0 install` to update',
    };

    expect(toClaudeAutoUpgradeResponse(outcome)).toEqual({
      exitCode: 2,
      stderr: `${outcome.message}\n`,
    });
  });

  it('keeps Codex major-version notices successful and visible in SessionStart output', () => {
    const outcome: AutoUpgradeOutcome = {
      kind: 'notify',
      message: 'v2.0.0 available (major) - run `bunx safeword@2.0.0 install` to update',
    };

    const response = toCodexSessionStartResponse({
      outcome,
      additionalContext: 'SAFEWORD.md standing instructions',
    });

    expect(response.exitCode).toBe(0);
    expect(response.stderr).toBeUndefined();

    const output = JSON.parse(response.stdout ?? '{}') as {
      systemMessage?: string;
      hookSpecificOutput?: { hookEventName?: string; additionalContext?: string };
    };
    expect(output.systemMessage).toBe(outcome.message);
    expect(output.hookSpecificOutput).toEqual({
      hookEventName: 'SessionStart',
      additionalContext: 'SAFEWORD.md standing instructions',
    });
  });
});
