#!/usr/bin/env bun
import { claudeScenarioEvent, type ScenarioEvent } from './lib/scenario-handoff.ts';
const event = (await Bun.stdin.json()) as ScenarioEvent;
const result = claudeScenarioEvent(event);
if (result.status === 'withheld') {
  const denial =
    event.hook_event_name === 'PreToolUse'
      ? {
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'deny',
            permissionDecisionReason: result.context,
          },
        }
      : {};
  console.log(JSON.stringify({ continue: false, stopReason: result.context, ...denial }));
} else if (result.status === 'unbound') {
  process.stderr.write(
    'That approval does not match a current scenario request in this session. Ask the agent to present the scenarios again, then reply with the approval line it gives.\n',
  );
  process.exitCode = 2;
} else if (result.context) {
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: event.hook_event_name,
        additionalContext: result.context,
      },
    }),
  );
}
