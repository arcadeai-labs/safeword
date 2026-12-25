import type { Finding } from '../cli-protocol/result.js';
import { cursorPluginBindings, grokRoute } from '../cursor-plugin/bindings.js';
import { CURSOR_PLUGIN_LAYOUT } from '../schema.js';

interface Command {
  command: string;
  type: string;
  failClosed?: boolean;
  timeout?: number;
}
interface HookGroup {
  matcher?: string;
  hooks: Command[];
}

function matchesBinding(
  row: { event: string; matcher?: string; hook: Command },
  binding: ReturnType<typeof cursorPluginBindings>[number],
  event: string,
): boolean {
  const config: Omit<Command, 'type'> = binding.configuration;
  const route = grokRoute(binding);
  return (
    route !== undefined &&
    row.event === event &&
    row.hook.type === 'command' &&
    row.matcher === (route.tools.join('|') || undefined) &&
    row.hook.failClosed === config.failClosed &&
    row.hook.timeout === config.timeout
  );
}

// Check the manifest at the CLI boundary. Stop only exists in the editor.
const cliEvents: Record<string, string> = {
  sessionStart: 'SessionStart',
  beforeShellExecution: 'PreToolUse',
  preToolUse: 'PreToolUse',
  afterFileEdit: 'PostToolUse',
  postToolUse: 'PostToolUse',
};

export function grokDeliveryFindings(manifest: string): Finding[] {
  const { hooks } = JSON.parse(manifest) as { hooks: Record<string, HookGroup[]> };
  const actual = Object.entries(hooks).flatMap(([event, groups]) =>
    groups.flatMap(group => group.hooks.map(hook => ({ event, matcher: group.matcher, hook }))),
  );
  const findings: Finding[] = [];
  const fail = (message: string) => {
    findings.push({ code: 'HOST_CONTRACT_GROK_DELIVERY_MISMATCH', severity: 'error', message });
  };
  for (const binding of cursorPluginBindings()) {
    if (binding.event === 'stop') continue;
    const event = cliEvents[binding.event];
    const command = `bun "\${GROK_PLUGIN_ROOT}"/${CURSOR_PLUGIN_LAYOUT.dispatcher} ${binding.id}`;
    const index = actual.findIndex(row => row.hook.command === command);
    const row = index === -1 ? undefined : actual.splice(index, 1)[0];
    if (!event || !row || !matchesBinding(row, binding, event))
      fail(
        `Grok Build CLI: restore ${event ?? binding.event} for ${binding.id} in the generated hook manifest.`,
      );
  }
  for (const row of actual)
    fail(`Grok Build CLI: unexpected ${row.event} command ${row.hook.command}.`);
  return findings;
}
