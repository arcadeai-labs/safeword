import { isDeepStrictEqual } from 'node:util';

import { type CliResult, createResult } from '../cli-protocol/result.js';

/** Earlier agents may have taken time to uninstall since we validated the combined plan. */
export function staleProfileRemoval(
  agent: string,
  expected: unknown,
  current: unknown,
): CliResult | undefined {
  if (isDeepStrictEqual(expected, current)) return;
  return createResult({
    state: 'action_required',
    findings: [
      {
        code: 'PLAN_STALE',
        severity: 'warning',
        message: `The ${agent} profile changed during uninstall. Preview removal again.`,
      },
    ],
    nextActions: [
      {
        command: `safeword uninstall --profile --agents=${agent}`,
        mutates: false,
        requiresHuman: true,
      },
    ],
  });
}
