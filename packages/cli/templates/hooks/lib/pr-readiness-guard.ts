import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { getTicketInfo, readTicketInfo } from './active-ticket.js';
import { checkVerifyArtifact } from './done-gate.js';
import { withoutFencedCode } from './markdown-structure.js';
import { resolveNamespaceRoot } from './namespace-root.js';
import { frontmatterOf } from './phase-provenance.js';
import { readSessionState } from './quality-state.js';
import { askTrustedSafeword } from './safeword-cli.js';
import { analyzeScenarioFormat } from './scenario-format.js';
import {
  commandWords,
  parseShellCommandList,
  type ShellControlOperator,
  splitShellSegments,
} from './shell-segments.js';
import { activeScenarioKey } from './skill-nudge.js';

/** Classification for local pull-request readiness mutations. */
export type PrReadinessCommand = 'ready' | 'draft' | 'other';

const PR_CREATE_VALUE_OPTIONS = new Set([
  '--assignee',
  '--base',
  '--body',
  '--body-file',
  '--head',
  '--label',
  '--milestone',
  '--project',
  '--reviewer',
  '--template',
  '--title',
  '-a',
  '-B',
  '-b',
  '-F',
  '-H',
  '-l',
  '-m',
  '-p',
  '-r',
  '-T',
  '-t',
]);

function hasDraftFlag(arguments_: string[]): boolean {
  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index];
    if (argument !== undefined && PR_CREATE_VALUE_OPTIONS.has(argument)) {
      index += 1;
      continue;
    }
    if (argument === '--draft' || argument === '-d') return true;
    if (argument?.startsWith('-') && !argument.startsWith('--')) {
      for (const shorthand of argument.slice(1)) {
        if (shorthand === 'd') return true;
        if (PR_CREATE_VALUE_OPTIONS.has(`-${shorthand}`)) break;
      }
    }
  }
  return false;
}

function skipRepositoryOptions(words: string[], start: number): number {
  let index = start;
  while (index < words.length) {
    const argument = words[index] ?? '';
    if (argument === '--repo' || argument === '-R') {
      index += 2;
      continue;
    }
    if (argument.startsWith('--repo=') || /^-R.+/u.test(argument)) {
      index += 1;
      continue;
    }
    break;
  }
  return index;
}

function classifyArguments(words: string[]): PrReadinessCommand {
  if (nodePath.basename(words[0] ?? '') !== 'gh') return 'other';
  let index = skipRepositoryOptions(words, 1);
  if (words[index] !== 'pr') return 'other';

  index = skipRepositoryOptions(words, index + 1);
  const operation = words[index];
  const arguments_ = words.slice(index + 1);
  if (operation === 'ready') return arguments_.includes('--undo') ? 'draft' : 'ready';
  if (operation !== 'create' && operation !== 'new') return 'other';
  return hasDraftFlag(arguments_) ? 'draft' : 'ready';
}

/** A segment's words without the parentheses of a `( … )` group around it. */
function ungroupedWords(segment: string): string[] {
  return commandWords(segment.replaceAll(/^\(+|\)+$/gu, ''));
}

export function classifyPrReadinessCommand(command: string): PrReadinessCommand {
  let classification: PrReadinessCommand = 'other';
  for (const segment of splitShellSegments(command)) {
    const segmentClassification = classifyArguments(ungroupedWords(segment));
    if (segmentClassification === 'ready') return 'ready';
    if (segmentClassification === 'draft') classification = 'draft';
  }
  return classification;
}

/** The pull request a `gh pr ready` names, with any repository option to look it up by. */
function readySelector(words: string[]): { selector?: string; repository: string[] } {
  const repository: string[] = [];
  const positionals: string[] = [];
  for (let index = 1; index < words.length; index += 1) {
    const word = words[index] ?? '';
    if (word === '--repo' || word === '-R') {
      repository.push(word, words[index + 1] ?? '');
      index += 1;
    } else if (word.startsWith('--repo=') || /^-R.+/u.test(word)) {
      repository.push(word);
    } else if (!word.startsWith('-')) {
      positionals.push(word);
    }
  }
  // positionals: ['pr', 'ready', <selector>?]. Creating a pull request names none.
  return { selector: positionals[1] === 'ready' ? positionals[2] : undefined, repository };
}

function run(
  command: string,
  arguments_: string[],
  directory: string,
  environment: NodeJS.ProcessEnv,
): string | undefined {
  try {
    return execFileSync(command, arguments_, {
      cwd: directory,
      env: environment,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 10_000,
    }).trim();
  } catch {
    return undefined;
  }
}

/** The local worktree that has `branch` checked out, among `directory`'s repository's worktrees. */
function worktreeForBranch(
  directory: string,
  branch: string,
  environment: NodeJS.ProcessEnv,
): string | undefined {
  const listing = run('git', ['worktree', 'list', '--porcelain'], directory, environment);
  let worktree: string | undefined;
  for (const line of listing?.split('\n') ?? []) {
    if (line.startsWith('worktree ')) worktree = line.slice('worktree '.length);
    if (line === `branch refs/heads/${branch}`) return worktree;
  }
  return undefined;
}

/**
 * Where the evidence for marking one pull request Ready lives: `directory` is the checkout to
 * evaluate; `missingBranch` names a PR head branch no local worktree has checked out.
 */
export type PrReadinessTarget = { directory: string } | { missingBranch: string };

/**
 * The checkout one `gh pr ready` targets when run in `directory`: the local worktree holding
 * the PR's head branch, else `directory`. The PR is looked up through `gh pr view`. A directory
 * already at the PR's head commit counts even with no branch checked out, as in Codex
 * worktrees. When a number or URL cannot be looked up, `directory` stands.
 */
function readyTarget(
  words: string[],
  directory: string,
  environment: NodeJS.ProcessEnv,
): PrReadinessTarget {
  const { selector, repository } = readySelector(words);
  if (selector === undefined) return { directory };
  const isNumberOrUrl = /^\d+$|\/pull\/\d+/u.test(selector);
  const namedBranch = isNumberOrUrl ? undefined : selector.replace(/^[^:]+:/u, '');
  const fields = ['--json', 'headRefName,headRefOid', '--jq', '.headRefName + " " + .headRefOid'];
  const pullRequest = run(
    'gh',
    ['pr', 'view', selector, ...repository, ...fields],
    directory,
    environment,
  );
  const [branch = namedBranch, head] = pullRequest?.split(' ') ?? [];
  if (!branch) return { directory };
  const worktree = worktreeForBranch(directory, branch, environment);
  if (worktree !== undefined) return { directory: worktree };
  const isAtHead =
    head !== undefined && run('git', ['rev-parse', 'HEAD'], directory, environment) === head;
  return isAtHead ? { directory } : { missingBranch: branch };
}

/**
 * The checkout behind each pull request a command makes Ready, following literal `cd`s as if
 * every step succeeds. A pipeline, background job or `( … )` group runs in its own shell, so a
 * `cd` there doesn't move this one.
 */
export function prReadinessTargets(
  command: string,
  cwd: string,
  environment: NodeJS.ProcessEnv = process.env,
): PrReadinessTarget[] {
  const targets: PrReadinessTarget[] = [];
  let directory = cwd;
  let listDirectory = cwd;
  let operatorBefore: ShellControlOperator = ';';
  const groups: { directory: string; listDirectory: string }[] = [];
  for (const { command: segment, operatorAfter = ';' } of parseShellCommandList(command)) {
    if (segment.startsWith('(')) groups.push({ directory, listDirectory });
    const closedGroup = segment.endsWith(')') ? groups.pop() : undefined;
    const words = ungroupedWords(segment);
    const isPiped = [operatorBefore, operatorAfter].some(operator => /^\|&?$/u.test(operator));
    if (words[0] === 'cd' && !isPiped && operatorBefore !== '||') {
      const target = words[1];
      // A computed or home-relative target is not knowable here; fall back to the shell cwd.
      const isLiteral = words.length === 2 && target !== undefined && !/^[~-]|[$`]/u.test(target);
      directory = isLiteral ? nodePath.resolve(directory, target) : cwd;
    } else if (classifyArguments(words) === 'ready') {
      targets.push(readyTarget(words, directory, environment));
    }
    if (closedGroup) ({ directory, listDirectory } = closedGroup);
    if (operatorAfter === '&') directory = listDirectory;
    if (operatorAfter === ';') listDirectory = directory;
    operatorBefore = operatorAfter;
  }
  return targets;
}

export interface PrReadinessVerdict {
  ok: boolean;
  reason?: string;
}

interface ReadinessReceipt {
  schema_version: number;
  ticket_id: string;
  head_sha: string;
}

export function readReceipt(projectDirectory: string): ReadinessReceipt | undefined {
  try {
    const parsed = JSON.parse(
      readFileSync(receiptPath(projectDirectory), 'utf8'),
    ) as Partial<ReadinessReceipt>;
    return typeof parsed.schema_version === 'number' &&
      typeof parsed.ticket_id === 'string' &&
      parsed.ticket_id.length > 0 &&
      typeof parsed.head_sha === 'string' &&
      parsed.head_sha.length > 0
      ? (parsed as ReadinessReceipt)
      : undefined;
  } catch {
    return undefined;
  }
}

export function receiptPath(root: string) {
  return nodePath.join(resolveNamespaceRoot(root), 'readiness-ticket.json');
}

export function deliveryGit(
  cwd: string,
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): string {
  return execFileSync('git', ['--no-optional-locks', ...args], {
    cwd,
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trimEnd();
}

function phaseRecovery(phase: string): { label: string; action: string } {
  const recoveries: Record<string, { label: string; action: string }> = {
    intake: { label: 'planning', action: 'finish clarifying the requested outcome' },
    'define-behavior': {
      label: 'behavior definition',
      action: 'finish defining the expected behavior',
    },
    'scenario-gate': {
      label: 'acceptance-scenario review',
      action: 'finish reviewing the acceptance scenarios',
    },
    'plan-implementation': {
      label: 'implementation planning',
      action: 'finish planning the implementation',
    },
    'plan-execution': {
      label: 'execution planning',
      action: 'finish reviewing the execution plan',
    },
    implement: { label: 'implementation', action: 'complete the current scenario' },
    verify: {
      label: 'verification',
      action: 'confirm /verify saved passing results in verify.md before any required /audit',
    },
  };
  return (
    recoveries[phase] ?? {
      label: 'delivery',
      action: 'finish the current delivery step',
    }
  );
}

export function inspectDelivery(
  projectDirectory: string,
  ticketId: string,
  environment: NodeJS.ProcessEnv = process.env,
) {
  const ticket = getTicketInfo(projectDirectory, ticketId);
  const directory = nodePath.join(
    resolveNamespaceRoot(projectDirectory),
    'tickets',
    ticket.folder ?? '',
  );
  const git = (...args: string[]) => deliveryGit(projectDirectory, args, environment);
  let head: string | undefined;
  function result(
    closure: 'open' | 'verified' | 'stale' | 'unverified',
    reason?: string,
    canVerify = false,
  ) {
    return { ticket, directory, head, closure, reason, canVerify };
  }
  try {
    head = git('rev-parse', '--verify', 'HEAD');
  } catch {
    return result('open', 'Select the delivery checkout and commit the change first.');
  }
  if (!ticket.folder)
    return result('open', `Repair ticket ${ticketId} so Safeword can read it, then retry.`);
  if (!ticket.phase || !ticket.status || !ticket.type) {
    return result(
      'open',
      `Confirm one matching ticket and repair the ticket state for ${ticketId}.`,
    );
  }
  if (ticket.status !== 'done' || ticket.phase !== 'done') {
    if (ticket.phase === 'done')
      return result(
        'open',
        `Ticket ${ticketId} is at ticket closure. Please close the verified ticket.`,
      );
    if (ticket.type === 'task' && ticket.phase === 'implement')
      return result('open', `Verify the fix for task ${ticketId} with its regression check.`);
    const ledger = nodePath.join(directory, 'test-definitions.md');
    if (ticket.phase === 'implement' && existsSync(ledger)) {
      let content: string;
      try {
        content = withoutFencedCode(readFileSync(ledger, 'utf8'));
      } catch {
        return result('open', 'Restore the unreadable scenario record before continuing.');
      }
      const scenario = activeScenarioKey(content);
      if (scenario)
        return result(
          'open',
          `Ticket ${ticketId} is at implementation. Please complete the current scenario “${scenario.replace(/^Scenario:\s*/iu, '')}”.`,
        );
      const { checked, unchecked } = analyzeScenarioFormat(content);
      if (checked && !unchecked)
        return {
          ...result(
            'open',
            'Scenarios are checked off. Check the whole-change review before verification.',
          ),
          scenariosRecorded: true,
        };
      return result('open', 'Check the remaining entries in test-definitions.md before review.');
    }
    const { label, action } = phaseRecovery(ticket.phase);
    return result('open', `Ticket ${ticketId} is at ${label}. Please ${action}.`);
  }
  const verifyPath = nodePath.join(directory, 'verify.md');
  if (!existsSync(verifyPath))
    return result(
      'unverified',
      `Ticket ${ticketId} has no verification evidence. Please run verification.`,
    );
  try {
    const evidence = checkVerifyArtifact(readFileSync(verifyPath, 'utf8'));
    if (!evidence.ok)
      return result(
        'unverified',
        `Ticket ${ticketId} has invalid verification evidence. ${evidence.reason ?? 'Check verify.md.'}`,
      );
  } catch {
    return result(
      'unverified',
      `Ticket ${ticketId} verification evidence cannot be read. Please restore verify.md.`,
    );
  }
  const receipt = readReceipt(projectDirectory);
  try {
    if (git('status', '--porcelain', '--untracked-files=normal', '--ignore-submodules=none')) {
      return result(
        'stale',
        'The delivery checkout has uncommitted changes. Review them before verifying the current commit.',
      );
    }
    const ticketFile = nodePath.join(directory, 'ticket.md');
    git('ls-files', '--error-unmatch', '--', ticketFile, verifyPath);
    const id = frontmatterOf(readFileSync(ticketFile, 'utf8').replaceAll('\r\n', '\n'))?.id;
    if (id !== ticketId)
      return result('unverified', 'The ticket ID and folder disagree. Check the delivery ticket.');
  } catch {
    return result(
      'unverified',
      'Confirm the ticket and verification report are committed in this checkout.',
    );
  }
  if (receipt?.schema_version === 2 && receipt.ticket_id === ticketId && receipt.head_sha === head)
    return result('verified', undefined, true);
  return result(
    receipt ? 'stale' : 'unverified',
    `Ticket ${ticketId} lacks final checks on the current commit. Please run verification again with safeword ticket verify-closure ${ticketId}.`,
    true,
  );
}

// Installed hooks cannot import the CLI's review engine. Ask the same read-only
// question the CLI answers in-process, without running tests or fetching packages.
function deliveryStatus(project: string, ticket: string, environment: NodeJS.ProcessEnv): unknown {
  const answer = askTrustedSafeword(
    project,
    ['ticket', 'delivery-status', ticket, '--offline'],
    ({ stdout }) => {
      try {
        return (JSON.parse(stdout) as { data?: unknown }).data;
      } catch {
        return undefined;
      }
    },
    environment,
  );
  return answer.kind === 'answered' ? answer.value : undefined;
}

/** A ticket that is here but unreadable still counts, so the check asks for its repair. */
function isTicketHere(projectDirectory: string, ticketId: string): boolean {
  try {
    return readTicketInfo(projectDirectory, ticketId).folder !== undefined;
  } catch {
    // inspectDelivery reads the ticket again and reports why it failed.
    return true;
  }
}

export function evaluatePrReadiness(
  projectDirectory: string,
  sessionId: string | undefined,
  environment: NodeJS.ProcessEnv = process.env,
  statusFor: (project: string, ticket: string, env: NodeJS.ProcessEnv) => unknown = deliveryStatus,
): PrReadinessVerdict {
  const state = readSessionState(projectDirectory, sessionId);
  const receipt = readReceipt(projectDirectory);
  // Session state and receipts can name another checkout's ticket. Only a ticket that
  // exists here can be this change's delivery ticket.
  const ticketId = [state?.activeTicket, state?.recentCompletedTicket, receipt?.ticket_id].find(
    id => id && isTicketHere(projectDirectory, id),
  );
  if (!ticketId) {
    return {
      ok: false,
      reason:
        'This change is not finished. Open or resume the delivery ticket, then complete its next action before making the pull request Ready.',
    };
  }
  const status = inspectDelivery(projectDirectory, ticketId, environment);
  if (status.closure !== 'verified')
    return { ok: false, reason: `This change is not finished. ${status.reason}` };
  if (status.ticket.type === 'feature') {
    const current = statusFor(projectDirectory, ticketId, environment) as
      Record<string, unknown> | undefined;
    if (
      current?.command !== 'ticket delivery-status' ||
      current.ticket_id !== ticketId ||
      current.head_sha !== status.head
    )
      return {
        ok: false,
        reason: `Could not confirm the current review. Run safeword ticket delivery-status ${ticketId} in this checkout.`,
      };
    if (current.closure !== 'verified')
      return {
        ok: false,
        reason:
          typeof current.gap === 'string'
            ? current.gap
            : 'Recheck the feature before making the pull request Ready.',
      };
  }
  return { ok: true };
}
