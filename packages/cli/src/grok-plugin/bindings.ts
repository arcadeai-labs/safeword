import { CURSOR_PLUGIN_LAYOUT, SAFEWORD_SCHEMA } from '../schema.js';
import { CURSOR_HOOKS } from '../templates/config.js';

export const GROK_RUNTIME_COMMAND = 'SAFEWORD_AGENT_RUNTIME=grok bun "$SAFEWORD_PLUGIN_RUNTIME"';

/** Projection mechanics only: existing declarations own events and shared policy. */
export function cursorPluginBindings() {
  return Object.entries(CURSOR_HOOKS).flatMap(([event, hooks]) =>
    hooks.map((hook, index) => {
      const match = /^bun \.\/\.safeword\/hooks\/([\w/-]+\.ts)(.*)$/u.exec(hook.command);
      if (!match?.[1]) throw new Error(`Unrecognized canonical Cursor command: ${hook.command}`);
      const template = SAFEWORD_SCHEMA.ownedFiles[`.safeword/hooks/${match[1]}`]?.template;
      if (template !== `hooks/${match[1]}`)
        throw new Error(`Unregistered Cursor hook: ${match[1]}`);
      const tail = match[2]?.trim() ?? '';
      if (tail && !/^[-\w= ]+$/u.test(tail))
        throw new Error(`Unsupported Cursor hook arguments: ${tail}`);
      return {
        id: `${event}:${index}`,
        event,
        path: match[1],
        args: tail ? tail.split(/ +/u) : [],
        configuration: hook,
      };
    }),
  );
}

export function cursorPluginHookCommand(id: string): string {
  return `bun "\${CURSOR_PLUGIN_ROOT}"/${CURSOR_PLUGIN_LAYOUT.dispatcher} ${id}`;
}

export function cursorPluginHookManifest(): string {
  const hooks: Record<string, object[]> = {};
  for (const binding of cursorPluginBindings()) {
    const eventHooks = (hooks[binding.event] ??= []);
    eventHooks.push({
      ...binding.configuration,
      command: cursorPluginHookCommand(binding.id),
    });
  }
  return `${JSON.stringify({ version: 1, hooks }, undefined, 2)}\n`;
}

export const grokShellTools = ['run_terminal_command', 'Shell', 'Bash'];
const grokEditTools = [
  'search_replace',
  'hashline_edit',
  'write',
  'Write',
  'Edit',
  'StrReplace',
  'EditNotebook',
];

export function grokRoute(
  binding: ReturnType<typeof cursorPluginBindings>[number],
): { event: string; tools: string[] } | undefined {
  switch (binding.event) {
    case 'sessionStart': {
      return { event: 'SessionStart', tools: [] };
    }
    case 'beforeShellExecution': {
      return { event: 'PreToolUse', tools: grokShellTools };
    }
    case 'preToolUse': {
      return { event: 'PreToolUse', tools: grokEditTools };
    }
    case 'afterFileEdit': {
      return { event: 'PostToolUse', tools: grokEditTools };
    }
    case 'postToolUse': {
      const hook = binding.configuration;
      const tools =
        'matcher' in hook && hook.matcher === 'Write|Shell'
          ? [...grokEditTools, ...grokShellTools]
          : grokEditTools;
      return { event: 'PostToolUse', tools };
    }
    case 'stop': {
      return undefined; // The editor's follow-up contract does not apply to the CLI.
    }
    default: {
      throw new Error(`Missing Grok Build mapping for ${binding.event}`);
    }
  }
}

export function grokCliHookManifest(): string {
  const hooks: Record<string, object[]> = {};
  for (const binding of cursorPluginBindings()) {
    const route = grokRoute(binding);
    if (!route) continue;
    const hook = binding.configuration;
    const groups = (hooks[route.event] ??= []);
    groups.push({
      matcher: route.tools.join('|') || undefined,
      hooks: [
        {
          type: 'command',
          command: `bun "\${GROK_PLUGIN_ROOT}"/${CURSOR_PLUGIN_LAYOUT.dispatcher} ${binding.id}`,
          timeout: 'timeout' in hook ? hook.timeout : undefined,
          failClosed: 'failClosed' in hook ? hook.failClosed : undefined,
        },
      ],
    });
  }
  return `${JSON.stringify({ hooks }, undefined, 2)}\n`;
}
