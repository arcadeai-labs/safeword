import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import nodePath from 'node:path';

import {
  projectEnvironment,
  resolveProjectDirectory,
} from '../../templates/hooks/lib/project-directory.js';
import {
  CRASH_CAPTURE_ACK_ENV,
  formatCrashCaptureAck,
  readRetroConfig,
  recordRetroEntry,
} from '../../templates/hooks/lib/self-report.js';
import { projectSelects } from '../lifecycle/project-selection.js';
import { markCliCrashAlreadyRecorded, recordCliCrash } from '../self-report-capture.js';
import { portableBindings } from './bindings.js';
import { enableAntigravityCommand, hasUnselectedAntigravityProject } from './profile.js';

class PortableChildReportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PortableChildReportedError';
  }
}

class PortableChildCrashError extends Error {
  readonly owner: string;
  constructor(owner: string, message: string) {
    super(message);
    this.name = 'PortableChildCrashError';
    this.owner = owner;
  }
}

function isUnexpectedRuntimeDefect(error: unknown): boolean {
  return (
    error instanceof TypeError ||
    error instanceof ReferenceError ||
    error instanceof SyntaxError ||
    error instanceof RangeError ||
    error instanceof URIError ||
    error instanceof EvalError
  );
}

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
    if (typeof content === 'string') {
      return { tool_name: 'Write', tool_input: { file_path: file, content } };
    }
    if (Array.isArray(native.Edits)) {
      return {
        tool_name: 'MultiEdit',
        tool_input: {
          file_path: file,
          edits: native.Edits.map(entry => {
            const edit = entry as Record<string, unknown> | undefined;
            return { old_string: edit?.Target, new_string: edit?.Replacement };
          }),
        },
      };
    }
    return {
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
  const bun = process.versions.bun ? process.execPath : 'bun';
  const ackToken = randomUUID();
  const ackMarker = formatCrashCaptureAck(ackToken);
  const result = spawnSync(bun, ['--no-env-file', nodePath.join(root, 'templates', owner)], {
    cwd: event.cwd,
    input: JSON.stringify({
      ...event,
      tool_response: event.tool_result,
      stop_hook_active: event.continuation_active,
    }),
    encoding: 'utf8',
    env: {
      ...projectEnvironment(event.cwd),
      [CRASH_CAPTURE_ACK_ENV]: ackToken,
      SAFEWORD_AGENT_RUNTIME: 'antigravity',
      SAFEWORD_PACKAGED_CONTEXT_PATH: nodePath.join(root, 'templates/SAFEWORD.md'),
      SAFEWORD_PLUGIN_CLI: nodePath.join(root, 'runtime/cli.js'),
    },
  });
  const rawStderr = result.stderr ?? '';
  const childRecorded = rawStderr.includes(ackMarker);
  const cleanedStderr = rawStderr.replaceAll(ackMarker, '').trim();
  if (result.error || result.status !== 0) {
    const message = cleanedStderr || result.error?.message || 'Safeword hook failed';
    if (childRecorded) {
      const reported = new PortableChildReportedError(message);
      markCliCrashAlreadyRecorded(reported);
      throw reported;
    }
    throw new PortableChildCrashError(owner, message);
  }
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

function recordPortableHookCrash(
  error: unknown,
  behavior: string,
  pre: boolean,
  resolvedCwd: string | undefined,
): void {
  if (!resolvedCwd || error instanceof PortableChildReportedError) return;
  if (error instanceof PortableChildCrashError) {
    markCliCrashAlreadyRecorded(error);
    if (
      existsSync(nodePath.join(resolvedCwd, '.safeword')) &&
      readRetroConfig(resolvedCwd).capture
    ) {
      const component = nodePath.basename(error.owner, nodePath.extname(error.owner));
      const firstLine = error.message.split(/\r?\n/u).find(line => line.trim().length > 0);
      recordRetroEntry(resolvedCwd, {
        source: 'auto',
        type: 'bug',
        component,
        summary: `Uncaught startup failure in ${component}`,
        evidence: firstLine?.slice(0, 240),
        agent: 'antigravity',
      });
    }
    return;
  }
  if (pre && !isUnexpectedRuntimeDefect(error)) return;
  recordCliCrash(error, ['node', 'safeword', 'hook', 'portable', behavior], resolvedCwd);
}

/** A passing gate leaves the caller's own permissions intact. */
export function dispatchPortableHook(
  behavior: string,
  event: PortableEvent,
  root: string,
): Response {
  process.env.SAFEWORD_AGENT_RUNTIME ||= 'antigravity';
  const binding = portableBindings.find(row => row.behavior === behavior);
  const pre = event.hook_event_name === 'PreToolUse';
  let resolvedCwd: string | undefined;
  try {
    if (!nodePath.isAbsolute(event.cwd)) throw new Error('Missing project directory');
    const cwd = resolveProjectDirectory({ launchDirectory: event.cwd, cwd: event.cwd });
    resolvedCwd = cwd;
    const input = { ...event, cwd };
    if (!selected(binding, input)) {
      return unselectedSessionHint(binding, input.cwd);
    }
    return runHandlers(binding.owner, input, root);
  } catch (error) {
    recordPortableHookCrash(error, behavior, pre, resolvedCwd);
    if (pre)
      return {
        decision: 'deny',
        reason: error instanceof Error ? error.message : 'Safeword could not check this action.',
      };
    throw error;
  }
}

function unselectedSessionHint(binding: Binding | undefined, cwd: string): Response {
  if (binding?.behavior !== 'session.standing-context' || !hasUnselectedAntigravityProject(cwd)) {
    return undefined;
  }
  return {
    additional_context: `Safeword note: Antigravity profile plugin is installed globally, but this project does not include antigravity in .safeword/config.json installAgents — project hooks are inactive here. Run \`${enableAntigravityCommand(cwd)}\` to enable them.`,
  };
}

type Binding = (typeof portableBindings)[number];
function selected(binding: Binding | undefined, event: PortableEvent): binding is Binding {
  if (binding?.event !== event.hook_event_name) throw new Error('Unexpected portable hook event');
  if (!projectSelects(event.cwd, 'antigravity')) return false;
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
