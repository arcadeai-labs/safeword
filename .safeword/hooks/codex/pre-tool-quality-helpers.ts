import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';
import process from 'node:process';

import { applyUniqueEdit } from '../lib/checkbox-transitions.js';
import { spawnFailureError } from '../lib/child-exit.js';
import { resolveProjectDirectory } from '../lib/project-directory.js';
import { CRASH_CAPTURE_ACK_ENV, finalizeSpawnedChildHookCapture } from '../lib/self-report.js';

export interface CodexHookInput {
  cwd?: string;
  session_id?: string;
  tool_name?: string;
  tool_input?: {
    command?: string;
    file_path?: string;
    notebook_path?: string;
    old_string?: string;
    new_string?: string;
    content?: string;
    edits?: Array<{ old_string?: string; new_string?: string }>;
  };
}

export interface ClaudeHookInput {
  cwd?: string;
  session_id?: string;
  hook_event_name: 'PreToolUse';
  tool_name: 'Bash' | 'Edit' | 'Write' | 'MultiEdit' | 'NotebookEdit';
  tool_input: NonNullable<CodexHookInput['tool_input']>;
}

/**
 * Spawn a Claude source-of-truth hook with a translated Codex input — shared by
 * all three Codex adapters. `CLAUDE_PROJECT_DIR` is set for the hook's path
 * resolution; `SAFEWORD_AGENT_RUNTIME` is the authoritative agent attribution
 * for the spawned hook (it runs under Codex, not Claude — this same var is what
 * self-report's detectAgent reads and what scopes the per-session state key).
 */
function spawnClaudeHookProcess(
  claudeHookPath: string,
  translated: ClaudeHookInput,
  launchDirectory: string,
  childAckToken: string,
) {
  return spawnSync('bun', [claudeHookPath], {
    cwd: process.cwd(),
    input: JSON.stringify({ cwd: launchDirectory, ...translated }),
    encoding: 'utf8',
    env: {
      ...process.env,
      [CRASH_CAPTURE_ACK_ENV]: childAckToken,
      CLAUDE_PROJECT_DIR: launchDirectory,
      SAFEWORD_AGENT_RUNTIME: 'codex',
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

/** Codex documents exit 2 with a reason on stderr as the way a hook refuses an action. */
const CODEX_REFUSAL_EXIT_CODE = 2;
/** What a hook exits with when it crashes before its own crash handling loads. */
const STARTUP_FAILURE_EXIT_CODE = 1;

/**
 * Run a Claude hook for Codex. A hook that never reached a verdict (killed, not
 * started or failed to load) reports a refusal, so no caller can read it as a pass.
 */
export function runClaudeHookAsCodex(claudeHookPath: string, translated: ClaudeHookInput) {
  const launchDirectory = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
  const targetProjectDirectory = resolveProjectDirectory({
    launchDirectory,
    cwd: translated.cwd,
  });
  const childAckToken = randomUUID();
  const outerAckToken = process.env[CRASH_CAPTURE_ACK_ENV];
  const result = spawnClaudeHookProcess(claudeHookPath, translated, launchDirectory, childAckToken);
  const finalized = finalizeSpawnedChildHookCapture({
    hookPath: claudeHookPath,
    projectDirectory: targetProjectDirectory,
    childAckToken,
    outerAckToken,
    agent: process.env.SAFEWORD_AGENT_RUNTIME === 'opencode' ? 'opencode' : 'codex',
    rawStderr: result.stderr ?? '',
    status: result.status ?? undefined,
    error: spawnFailureError(result),
  });
  if (result.status !== null && result.status !== STARTUP_FAILURE_EXIT_CODE) {
    return { ...result, status: result.status, stderr: finalized.stderr };
  }
  const cause = result.signal ?? result.error?.message ?? 'it failed to start';
  return {
    ...result,
    status: CODEX_REFUSAL_EXIT_CODE,
    stderr: `Safeword could not finish its check (${cause}), so this action was blocked. Retry it once the check runs cleanly.\n${finalized.stderr}`,
  };
}

interface PatchHunk {
  old_string: string;
  new_string: string;
}

interface PatchTarget {
  filePath: string;
  toolName: 'Edit' | 'MultiEdit' | 'Write';
  content?: string;
  oldString?: string;
  newString?: string;
  edits?: PatchHunk[];
}

const DIRECT_TOOLS = new Set(['Bash', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

export function translateCodexInputToClaudeInputs(input: CodexHookInput): ClaudeHookInput[] {
  const toolName = input.tool_name ?? '';

  if (DIRECT_TOOLS.has(toolName)) {
    return [
      {
        session_id: input.session_id,
        ...(input.cwd && { cwd: input.cwd }),
        hook_event_name: 'PreToolUse',
        tool_name: toolName as ClaudeHookInput['tool_name'],
        tool_input: input.tool_input ?? {},
      },
    ];
  }

  if (toolName !== 'apply_patch') return [];

  const launchDirectory = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const baseDirectory = input.cwd ? nodePath.resolve(launchDirectory, input.cwd) : launchDirectory;

  return extractPatchTargets(input.tool_input?.command ?? '', baseDirectory).map(patchTarget => ({
    session_id: input.session_id,
    ...(input.cwd && { cwd: input.cwd }),
    hook_event_name: 'PreToolUse',
    tool_name: patchTarget.toolName,
    tool_input: {
      file_path: patchTarget.filePath,
      ...(patchTarget.content === undefined ? {} : { content: patchTarget.content }),
      ...(patchTarget.oldString === undefined ? {} : { old_string: patchTarget.oldString }),
      ...(patchTarget.newString === undefined ? {} : { new_string: patchTarget.newString }),
      ...(patchTarget.edits === undefined ? {} : { edits: patchTarget.edits }),
    },
  }));
}

export function denialReasonFromHookOutput(stdout: string): string | undefined {
  if (stdout.trim() === '') return undefined;

  try {
    const parsed = JSON.parse(stdout) as {
      hookSpecificOutput?: {
        permissionDecision?: unknown;
        permissionDecisionReason?: unknown;
      };
    };
    if (parsed.hookSpecificOutput?.permissionDecision !== 'deny') return undefined;

    const reason = parsed.hookSpecificOutput.permissionDecisionReason;
    return typeof reason === 'string' ? reason : 'Safeword denied this action.';
  } catch {
    return undefined;
  }
}

function readVirtualOrDisk(
  resolvedPath: string,
  virtualFiles: ReadonlyMap<string, string | undefined>,
): string | undefined {
  if (virtualFiles.has(resolvedPath)) return virtualFiles.get(resolvedPath);
  if (!existsSync(resolvedPath)) return undefined;
  try {
    return readFileSync(resolvedPath, 'utf8');
  } catch {
    return undefined;
  }
}

function applyHunksToContent(
  priorContent: string,
  hunks: readonly PatchHunk[],
): string | undefined {
  if (hunks.length === 0) return priorContent;
  if (priorContent === '' && hunks.length === 1 && hunks[0]?.old_string === '') {
    return hunks[0].new_string;
  }

  let current = priorContent;
  for (const hunk of hunks) {
    let next = applyUniqueEdit(current, hunk.old_string, hunk.new_string);
    if (next === undefined && current.includes('\r\n')) {
      next = applyUniqueEdit(current.replaceAll('\r\n', '\n'), hunk.old_string, hunk.new_string);
    }
    if (next === undefined) return undefined;
    current = next;
  }
  return current;
}

function extractPatchTargets(command: string, baseDirectory: string): PatchTarget[] {
  const lines = command.split(/\r?\n/);
  const targets: PatchTarget[] = [];
  const virtualFiles = new Map<string, string | undefined>();

  for (const [index, line] of lines.entries()) {
    const match = /^\*\*\* (Add|Update|Delete) File: (.+)$/.exec(line.trim());
    if (!match) continue;

    const operation = match[1];
    const filePath = match[2]?.trim();
    if (!filePath) continue;
    const resolvedSource = nodePath.resolve(baseDirectory, filePath);

    if (operation === 'Add') {
      const content = extractAddedFileContent(lines.slice(index + 1));
      virtualFiles.set(resolvedSource, content);
      targets.push({
        filePath,
        toolName: 'Write',
        content,
      });
      continue;
    }

    if (operation === 'Update') {
      const moveMatch = /^\*\*\* Move to: (.+)$/u.exec(lines[index + 1] ?? '');
      const moveDestination = moveMatch?.[1]?.trim();
      const hunks = extractUpdateHunks(lines.slice(moveMatch ? index + 2 : index + 1));
      if (hunks.length > 1) {
        targets.push({ filePath, toolName: 'MultiEdit', edits: hunks });
      } else {
        targets.push({
          filePath,
          toolName: 'Edit',
          oldString: hunks[0]?.old_string ?? '',
          newString: hunks[0]?.new_string ?? '',
        });
      }

      const priorSource = readVirtualOrDisk(resolvedSource, virtualFiles);
      const updatedSource =
        priorSource === undefined ? undefined : applyHunksToContent(priorSource, hunks);

      if (moveDestination) {
        const resolvedDestination = nodePath.resolve(baseDirectory, moveDestination);
        virtualFiles.set(resolvedSource, undefined);
        virtualFiles.set(resolvedDestination, updatedSource);
        if (updatedSource === undefined) {
          targets.push({
            filePath: moveDestination,
            toolName: 'MultiEdit',
            edits: [{ old_string: '', new_string: '' }],
          });
        } else {
          targets.push({
            filePath: moveDestination,
            toolName: 'Write',
            content: updatedSource,
          });
        }
      } else {
        virtualFiles.set(resolvedSource, updatedSource);
      }
    } else {
      virtualFiles.set(resolvedSource, undefined);
      targets.push({ filePath, toolName: 'Edit' });
    }
  }

  return targets;
}

function extractUpdateHunks(linesAfterHeader: string[]): PatchHunk[] {
  const hunks: Array<{ oldLines: string[]; newLines: string[] }> = [];
  let current: { oldLines: string[]; newLines: string[] } | undefined;

  const ensureHunk = () => {
    current ??= { oldLines: [], newLines: [] };
    if (!hunks.includes(current)) hunks.push(current);
    return current;
  };

  for (const line of linesAfterHeader) {
    if (line.startsWith('*** ')) break;
    if (line.startsWith('@@')) {
      if (current && (current.oldLines.length > 0 || current.newLines.length > 0)) {
        current = { oldLines: [], newLines: [] };
        hunks.push(current);
      } else {
        ensureHunk();
      }
      continue;
    }
    const active = ensureHunk();
    if (line.startsWith('+')) {
      active.newLines.push(line.slice(1));
      continue;
    }
    if (line.startsWith('-')) {
      active.oldLines.push(line.slice(1));
      continue;
    }
    const context = line.startsWith(' ') ? line.slice(1) : line;
    active.oldLines.push(context);
    active.newLines.push(context);
  }

  return hunks.map(hunk => ({
    old_string: hunk.oldLines.join('\n'),
    new_string: hunk.newLines.join('\n'),
  }));
}

function extractAddedFileContent(linesAfterHeader: string[]): string {
  const contentLines: string[] = [];
  for (const line of linesAfterHeader) {
    if (line.startsWith('*** ')) break;
    if (line.startsWith('+')) {
      contentLines.push(line.slice(1));
    }
  }
  return contentLines.join('\n');
}
