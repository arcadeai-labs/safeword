import { SHARED_BEHAVIOR_BINDINGS } from '../../templates/hooks/lib/behavior-contract.js';

const events = {
  session_start: 'SessionStart',
  prompt_submit: 'UserPromptSubmit',
  pre_tool: 'PreToolUse',
  post_tool: 'PostToolUse',
  stop: 'Stop',
} as const;

export const portableBindings = SHARED_BEHAVIOR_BINDINGS.flatMap(binding => {
  if (binding.scope && !binding.scope.hosts.includes('antigravity')) return [];
  if (binding.trigger === 'session_end') return [];
  const behavior = binding.id;
  const delegate = behavior === 'feedback.lint' ? 'hooks/post-tool-lint.ts' : undefined;
  const handler = {
    command: 'bun',
    args: ['--no-env-file', './runtime/cli.js', 'hook', 'portable', behavior],
  };
  return [
    {
      behavior,
      delegate,
      owner: delegate ?? binding.owner,
      trigger: binding.trigger,
      guarantees: binding.guarantees,
      event: events[binding.trigger],
      handler,
      sourceFamily: 'agent-plugins',
      command: () => JSON.stringify([handler.command, ...handler.args]),
    },
  ];
});

export function portableHooks() {
  const hooks: Record<string, { command: string; args: string[] }[]> = {};
  for (const { event, handler } of portableBindings) {
    hooks[event] ??= [];
    hooks[event].push(handler);
  }
  return hooks;
}
