import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { applyUniqueEdit } from '../../templates/hooks/lib/checkbox-transitions.js';
import {
  cursorCliStartupObservation,
  grokProjectSelection,
} from '../lifecycle/cursor-cli-enrollment.js';
import { CURSOR_PLUGIN_LAYOUT } from '../schema.js';
import { cursorPluginBindings, grokRoute, grokShellTools } from './bindings.js';

declare const GROK_CLI: boolean;

function grokInput(raw: string, handler: ReturnType<typeof cursorPluginBindings>[number]): string {
  const route = grokRoute(handler);
  const event = JSON.parse(raw);
  if (!route || event?.hook_event_name !== route.event || !nodePath.isAbsolute(event.cwd))
    throw new Error('Invalid Grok Build hook event');
  requireSelectedProject(event.cwd, route.event);
  if (typeof event.session_id !== 'string' || !event.session_id)
    throw new Error('Missing Grok Build session');
  const base = {
    ...event,
    hook_event_name: handler.event,
    conversation_id: event.session_id,
    workspace_roots: [event.cwd],
  };
  if (route.event === 'SessionStart') return JSON.stringify(base);
  if (!route.tools.includes(event.tool_name)) throw new Error('Unexpected Grok Build tool');
  return JSON.stringify({
    ...base,
    ...grokTool(event.tool_name, event.tool_input, event.cwd, route.event === 'PreToolUse'),
    tool_output: event.tool_response,
  });
}

function requireSelectedProject(workspace: string, eventName: string): void {
  const selection = grokProjectSelection(workspace);
  if (selection !== 'selected') {
    const result =
      selection === 'repair' && eventName === 'PreToolUse'
        ? grokDenial('Restore the Safeword project settings or finish installation and restart.')
        : {};
    process.stdout.write(JSON.stringify(result));
    process.exit(0);
  }
}

// The shared Write gate compares the entire proposed file with the file on disk.
function proposedContent(name: string, tool: Record<string, unknown>, file: string) {
  if (name === 'Write' || name === 'write') return tool.content ?? tool.contents;
  const { old_string: before, new_string: after } = tool;
  let proposed: string | undefined;
  if (typeof before === 'string' && before && typeof after === 'string') {
    const current = readFileSync(file, 'utf8');
    proposed =
      tool.replace_all === true && current.includes(before)
        ? current.replaceAll(before, () => after)
        : applyUniqueEdit(current, before, after);
  }
  return proposed;
}

function grokFilePath(tool: Record<string, unknown>) {
  return tool.file_path ?? tool.path ?? tool.target_file ?? tool.target_notebook;
}

function grokTool(name: string, tool: Record<string, unknown>, cwd: string, before: boolean) {
  const shell = grokShellTools.includes(name);
  const target = shell ? tool.command : grokFilePath(tool);
  if (typeof target !== 'string' || !target.trim())
    throw new Error('Missing Grok Build tool target');
  if (shell) return { tool_name: 'Shell', tool_input: tool, command: target };
  let content = tool.content ?? tool.contents;
  if (before) {
    content = proposedContent(name, tool, nodePath.resolve(cwd, target));
    if (typeof content !== 'string') {
      const file = nodePath.basename(target);
      const denial = grokDenial(`Use one exact replacement or Write the complete ${file} file.`);
      process.stdout.write(JSON.stringify(denial));
      process.exit(0);
    }
  }
  return {
    tool_name: 'Write',
    tool_input: { ...tool, file_path: target, content },
    file_path: target,
  };
}

function grokDenial(reason: string) {
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  };
}

function grokResponse(stdout: string, hookEventName: string) {
  const result = stdout.trim() ? JSON.parse(stdout) : {};
  if (hookEventName === 'PreToolUse') {
    if (result.permission === 'deny')
      return grokDenial(result.user_message ?? 'Safeword denied this action.');
    if (result.permission !== 'allow') throw new Error('Missing Safeword guard decision');
    return {}; // A passing guard must leave the host's own permissions intact.
  }
  return result.additional_context
    ? { hookSpecificOutput: { hookEventName, additionalContext: result.additional_context } }
    : {};
}

const bindings = cursorPluginBindings();
const binding = bindings.find(row => row.id === process.argv[2]);
if (!binding || process.argv.length !== 3) throw new Error('Unknown canonical Cursor hook binding');
const root = nodePath.resolve(import.meta.dirname, '..');
const raw = readFileSync(0, 'utf8');
const input = GROK_CLI ? grokInput(raw, binding) : raw;
const confirmStartup =
  binding.id === bindings.find(row => row.event === 'sessionStart')?.id
    ? cursorCliStartupObservation(raw, root)
    : undefined;
function inputWorkspace(payloadText: string): string | undefined {
  try {
    const payload = JSON.parse(payloadText) as { workspace_roots?: unknown[] };
    const workspace = payload.workspace_roots?.[0];
    return typeof workspace === 'string' ? workspace : undefined;
  } catch {
    return undefined;
  }
}
// Decode only the working directory. The shared adapter still owns malformed
// input policy and receives the original bytes, unchanged.
const workspace = inputWorkspace(input);
const cwd = workspace && nodePath.isAbsolute(workspace) ? workspace : process.cwd();
const result = spawnSync(
  process.execPath,
  [nodePath.join(root, CURSOR_PLUGIN_LAYOUT.templates, 'hooks', binding.path), ...binding.args],
  {
    cwd,
    input,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    env: {
      ...process.env,
      CLAUDE_PROJECT_DIR: cwd,
      SAFEWORD_AGENT_RUNTIME: GROK_CLI ? 'grok' : 'cursor',
      SAFEWORD_PLUGIN_CLI: nodePath.join(root, CURSOR_PLUGIN_LAYOUT.runtime),
      CURSOR_PLUGIN_ROOT: root,
      CLAUDE_PLUGIN_ROOT: root,
    },
  },
);
if (result.status === 0 && confirmStartup) {
  try {
    confirmStartup();
  } catch {
    process.stderr.write('Safeword could not record Cursor CLI session enrollment.\n');
  }
}
if (GROK_CLI) {
  const route = grokRoute(binding);
  if (route && result.status === 0)
    process.stdout.write(JSON.stringify(grokResponse(result.stdout, route.event)));
} else {
  process.stdout.write(result.stdout ?? '');
}
process.stderr.write(result.stderr ?? '');
if (result.error) process.stderr.write(`${result.error.message}\n`);
process.exitCode = result.status ?? 1;
