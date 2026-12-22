import { spawnSync } from 'node:child_process';
import nodePath from 'node:path';

import {
  projectEnvironment,
  resolveProjectDirectory,
} from '../../templates/hooks/lib/project-directory.js';
import { parseAgentSelection } from '../cli-protocol/agent-selection.js';
import { projectInstallAgents } from '../packs/config.js';
import { hasSafewordProjectMarker } from '../utils/configured-paths.js';
import { portableBindings } from './bindings.js';

interface PortableEvent {
  cwd: string;
  session_id: string;
  hook_event_name: string;
  continuation_active?: boolean;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  tool_result?: unknown;
  tool_profile?: {
    name: string;
    input: {
      command?: string;
      operations?: { kind: string; path?: string; from?: string; to?: string }[];
    };
  };
}

function shellCommand(event: PortableEvent) {
  return (
    event.tool_profile?.input.command ?? event.tool_input?.CommandLine ?? event.tool_input?.command
  );
}

function toolCalls(event: PortableEvent) {
  const profile = event.tool_profile;
  if (profile?.name === 'shell' || event.tool_name === 'run_command') return shellCalls(event);
  if (
    profile?.name !== 'file.modify' &&
    !['write_file', 'edit_file'].includes(event.tool_name ?? '')
  )
    return [];
  return fileCalls(profile, event.tool_input ?? {});
}
function shellCalls(event: PortableEvent) {
  const command = shellCommand(event);
  if (typeof command !== 'string' || !command.trim()) throw new Error('Missing shell command');
  return [{ tool_name: 'Bash', tool_input: { command } }];
}

function fileCalls(profile: PortableEvent['tool_profile'], native: Record<string, unknown>) {
  const paths =
    profile?.name === 'file.modify'
      ? profile.input.operations?.flatMap(op => (op.kind === 'move' ? [op.from, op.to] : [op.path]))
      : [native.Path ?? native.path ?? native.file_path];
  if (!paths?.length) throw new Error('Missing file targets');
  return [...new Set(paths)].map(file => {
    if (typeof file !== 'string' || !file.trim()) throw new Error('Missing file target');
    const content = native.Content ?? native.content;
    return typeof content === 'string'
      ? { tool_name: 'Write', tool_input: { file_path: file, content } }
      : {
          tool_name: 'Edit',
          tool_input: {
            file_path: file,
            old_string: native.Target,
            new_string: native.Replacement,
          },
        };
  });
}

function execute(owner: string, root: string, event: PortableEvent) {
  const result = spawnSync('bun', ['--no-env-file', nodePath.join(root, 'templates', owner)], {
    cwd: event.cwd,
    input: JSON.stringify({
      ...event,
      tool_response: event.tool_result,
      stop_hook_active: event.continuation_active,
    }),
    encoding: 'utf8',
    env: {
      ...projectEnvironment(event.cwd),
      SAFEWORD_AGENT_RUNTIME: 'antigravity',
      SAFEWORD_PACKAGED_CONTEXT_PATH: nodePath.join(root, 'templates/SAFEWORD.md'),
      SAFEWORD_PLUGIN_CLI: nodePath.join(root, 'runtime/cli.js'),
    },
  });
  if (result.status !== 0) throw new Error(result.stderr?.trim() || 'Safeword hook failed');
  return translate(result.stdout.trim(), event.hook_event_name);
}
type Response = { decision?: string; reason?: string; additional_context?: string } | undefined;
function translate(output: string, event: string): Response {
  if (!output) return undefined;
  if (!output.startsWith('{')) return { additional_context: output };
  const value = JSON.parse(output);
  const hook = value.hookSpecificOutput;
  if (hook?.permissionDecision === 'deny')
    return { decision: 'deny', reason: hook.permissionDecisionReason };
  if (value.decision === 'block')
    return {
      decision: event === 'Stop' ? 'continue' : 'deny',
      reason: value.reason,
    };
  if (hook?.additionalContext) return { additional_context: hook.additionalContext };
  return undefined;
}

/** A passing gate leaves the caller's own permissions intact. */
export function dispatchPortableHook(
  behavior: string,
  event: PortableEvent,
  root: string,
): Response {
  const binding = portableBindings.find(row => row.behavior === behavior);
  const pre = event.hook_event_name === 'PreToolUse';
  try {
    if (!nodePath.isAbsolute(event.cwd)) throw new Error('Missing project directory');
    const cwd = resolveProjectDirectory({ launchDirectory: event.cwd, cwd: event.cwd });
    const input = { ...event, cwd };
    if (!selected(binding, input)) return undefined;
    return runHandlers(binding.owner, input, root);
  } catch (error) {
    if (pre)
      return {
        decision: 'deny',
        reason: error instanceof Error ? error.message : 'Safeword could not check this action.',
      };
    throw error;
  }
}

type Binding = (typeof portableBindings)[number];
function selected(binding: Binding | undefined, event: PortableEvent): binding is Binding {
  if (binding?.event !== event.hook_event_name) throw new Error('Unexpected portable hook event');
  if (!hasSafewordProjectMarker(event.cwd)) return false;
  const selection = parseAgentSelection(projectInstallAgents(event.cwd));
  if (!selection.ok) throw new Error('Repair Safeword project selection.');
  if (!selection.selection.agents.includes('antigravity')) return false;
  if (binding.event === 'Stop' && event.continuation_active !== false) return false;
  if (!event.session_id) throw new Error('Missing session identifier');
  return true;
}

function runHandlers(owner: string, event: PortableEvent, root: string): Response {
  const pre = event.hook_event_name === 'PreToolUse';
  const calls = pre || event.hook_event_name === 'PostToolUse' ? toolCalls(event) : [{}];
  const contexts: string[] = [];
  for (const call of calls) {
    const response = execute(owner, root, { ...event, ...call });
    if (response?.decision) return response;
    if (response?.additional_context && !pre) contexts.push(response.additional_context);
  }
  if (contexts.length > 0) return { additional_context: contexts.join('\n') };
  return undefined;
}
