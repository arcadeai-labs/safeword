import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { getTicketInfo, readTicketInfo } from './active-ticket.js';
import { checkVerifyArtifact } from './done-gate.js';
import { atomicWriteFile } from './jsonl-spool.js';
import { resolveNamespaceRoot } from './namespace-root.js';
import { ensureTransientStateIgnore } from './project-state.js';
import { readSessionState } from './quality-state.js';
import type { RunIdentity } from './run-identity.js';
import {
  commandWords,
  parseShellCommandList,
  type ShellControlOperator,
  splitShellSegments,
} from './shell-segments.js';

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
function readySelector(words: string[]): {
  isCreation: boolean;
  selector?: string;
  repository: string[];
} {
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
  const isCreation = positionals[1] !== 'ready';
  return { isCreation, selector: isCreation ? undefined : positionals[2], repository };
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
 * evaluate, and `pullRequestHead` the commit it must be at, when GitHub reported one;
 * `missingBranch` names a PR head branch no local worktree has checked out;
 * `unknownPullRequest` is a number or URL GitHub could not be asked about.
 */
export type PrReadinessTarget =
  | { directory: string; pullRequestHead?: string }
  | { missingBranch: string }
  | { unknownPullRequest: string };

/**
 * The checkout one `gh pr ready` targets when run in `directory`: the local worktree holding
 * the PR's head branch, else `directory`. The PR is looked up through `gh pr view`. A directory
 * already at the PR's head commit counts even with no branch checked out, as in Codex
 * worktrees. A number or URL that cannot be looked up names no checkout to judge. With no PR named,
 * `gh` uses the one for the branch checked out in `directory`.
 */
function readyTarget(
  words: string[],
  directory: string,
  environment: NodeJS.ProcessEnv,
): PrReadinessTarget {
  const { isCreation, selector, repository } = readySelector(words);
  if (isCreation) return { directory };
  const fields = ['--json', 'headRefName,headRefOid', '--jq', '.headRefName + " " + .headRefOid'];
  const pullRequest = run(
    'gh',
    ['pr', 'view', ...(selector === undefined ? [] : [selector]), ...repository, ...fields],
    directory,
    environment,
  );
  const [pullRequestBranch, head] = pullRequest?.split(' ') ?? [];
  if (selector === undefined) return { directory, pullRequestHead: head };
  const isNumberOrUrl = /^\d+$|\/pull\/\d+/u.test(selector);
  const branch =
    pullRequestBranch ?? (isNumberOrUrl ? undefined : selector.replace(/^[^:]+:/u, ''));
  if (!branch) return { unknownPullRequest: selector };
  const worktree = worktreeForBranch(directory, branch, environment);
  if (worktree !== undefined) return { directory: worktree, pullRequestHead: head };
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
  schema_version: 1;
  ticket_id: string;
  head_sha: string;
}

function readReceipt(projectDirectory: string): ReadinessReceipt | undefined {
  try {
    const parsed = JSON.parse(
      readFileSync(
        nodePath.join(resolveNamespaceRoot(projectDirectory), 'readiness-ticket.json'),
        'utf8',
      ),
    ) as Partial<ReadinessReceipt>;
    return parsed.schema_version === 1 &&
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

function currentHead(
  projectDirectory: string,
  environment: NodeJS.ProcessEnv = process.env,
): string | undefined {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: projectDirectory,
      env: environment,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return undefined;
  }
}

/** Evidence covers one commit, so the checkout it came from must be at the PR's head. */
export function checkPullRequestHead(
  projectDirectory: string,
  pullRequestHead: string,
): PrReadinessVerdict {
  const head = currentHead(projectDirectory);
  if (head === pullRequestHead) return { ok: true };
  const local = head?.slice(0, 8) ?? 'an unreadable commit';
  return unfinished(
    `The pull request is at ${pullRequestHead.slice(0, 8)}, but the checkout with its delivery evidence, ${projectDirectory}, is at ${local}. Push or pull so both are at the same verified commit, then run the Ready command again on its own.`,
  );
}

/** Publish exact-HEAD readiness evidence after verified ticket completion. */
export function finalizeReadinessReceipt(projectDirectory: string, ticketId: string): boolean {
  const ticket = getTicketInfo(projectDirectory, ticketId);
  if (!ticket.folder || ticket.status !== 'done') return false;
  const verifyPath = nodePath.join(
    resolveNamespaceRoot(projectDirectory),
    'tickets',
    ticket.folder,
    'verify.md',
  );
  let verifyContent: string;
  try {
    verifyContent = readFileSync(verifyPath, 'utf8');
  } catch {
    return false;
  }
  if (!checkVerifyArtifact(verifyContent).ok) return false;
  const head = currentHead(projectDirectory);
  if (!head) return false;

  const receiptPath = nodePath.join(
    resolveNamespaceRoot(projectDirectory),
    'readiness-ticket.json',
  );
  try {
    ensureTransientStateIgnore(projectDirectory, 'readiness-ticket.json');
    atomicWriteFile(
      receiptPath,
      `${JSON.stringify({ schema_version: 1, ticket_id: ticketId, head_sha: head })}\n`,
    );
    return true;
  } catch {
    return false;
  }
}

function unfinished(reason: string): PrReadinessVerdict {
  return { ok: false, reason: `This change is not finished. ${reason}` };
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
    implement: { label: 'implementation', action: 'complete the current scenario' },
    verify: { label: 'verification', action: 'finish verifying the change' },
  };
  return (
    recoveries[phase] ?? {
      label: 'delivery',
      action: 'finish the current delivery step',
    }
  );
}

function evaluateTicket(
  projectDirectory: string,
  ticketId: string,
  receipt: ReadinessReceipt | undefined,
  environment: NodeJS.ProcessEnv,
): PrReadinessVerdict {
  const ticket = getTicketInfo(projectDirectory, ticketId);
  if (!ticket.folder) {
    return unfinished(`Repair ticket ${ticketId} so Safeword can read it, then retry.`);
  }
  if (!ticket.phase || !ticket.status) {
    return unfinished(
      `repair the ticket state for ${ticketId}, then retry making the pull request Ready.`,
    );
  }

  if (ticket.status !== 'done') {
    if (ticket.phase === 'done') {
      return unfinished(
        `Ticket ${ticketId} is at ticket closure; close the verified ticket before making the pull request Ready.`,
      );
    }
    const { label: phaseLabel, action: nextAction } = phaseRecovery(ticket.phase);
    return unfinished(
      `Ticket ${ticketId} is at ${phaseLabel}; ${nextAction} before making the pull request Ready.`,
    );
  }

  const verifyPath = nodePath.join(
    resolveNamespaceRoot(projectDirectory),
    'tickets',
    ticket.folder,
    'verify.md',
  );
  if (!existsSync(verifyPath)) {
    return unfinished(
      `Ticket ${ticketId} has no verification evidence; run verification before making the pull request Ready.`,
    );
  }
  let verifyContent: string;
  try {
    verifyContent = readFileSync(verifyPath, 'utf8');
  } catch {
    return unfinished(
      `Ticket ${ticketId} verification evidence cannot be read; restore verify.md, then run verification again.`,
    );
  }
  if (!checkVerifyArtifact(verifyContent).ok) {
    return unfinished(
      `Ticket ${ticketId} has invalid verification evidence; run verification again before making the pull request Ready.`,
    );
  }

  const head = currentHead(projectDirectory, environment);
  if (!receipt || receipt.ticket_id !== ticketId || !head || receipt.head_sha !== head) {
    return unfinished(
      `Ticket ${ticketId} is verified, but ticket closure is not recorded at the current commit; close the verified ticket or run verification again.`,
    );
  }
  return { ok: true };
}

/** A ticket that is here but unreadable still counts, so the check asks for its repair. */
function isTicketHere(projectDirectory: string, ticketId: string): boolean {
  try {
    return readTicketInfo(projectDirectory, ticketId).folder !== undefined;
  } catch {
    // evaluateTicket reads the ticket again and reports why it failed.
    return true;
  }
}

export function evaluatePrReadiness(
  projectDirectory: string,
  sessionId: string | RunIdentity | undefined,
  environment: NodeJS.ProcessEnv = process.env,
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
  return evaluateTicket(projectDirectory, ticketId, receipt, environment);
}
