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
  commandWordIndex,
  commandWords,
  parseShellCommandList,
  parseShellWords,
  type ShellControlOperator,
  splitShellSegments,
} from './shell-segments.js';

/** Classification for local pull-request readiness mutations. */
export type PrReadinessCommand = 'ready' | 'draft' | 'other';

/** Options of `gh pr create` and `gh pr ready` that take a value. */
const PR_VALUE_OPTIONS = new Set([
  '--assignee',
  '--attach',
  '--base',
  '--body',
  '--body-file',
  '--head',
  '--label',
  '--milestone',
  '--project',
  '--recover',
  '--repo',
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
  '-R',
  '-r',
  '-T',
  '-t',
]);

/** Options that leave the pull request in Draft. */
const DRAFT_OPTIONS = new Set(['--draft', '-d', '--undo']);

interface PrOptions {
  positionals: string[];
  isDraft: boolean;
  head?: string;
  repository?: string;
}

/** Split `-fHwt` into `-f` and `-H` with the value `wt`, as `gh` reads combined short options. */
function expandShorthands(word: string): string[] {
  if (!/^-[^-]/u.test(word)) return [word];
  const options: string[] = [];
  for (let index = 1; index < word.length; index += 1) {
    const option = `-${word[index]}`;
    const rest = word.slice(index + 1);
    if (rest.startsWith('=') || (rest && PR_VALUE_OPTIONS.has(option))) {
      return [...options, `${option}=${rest.replace(/^=/u, '')}`];
    }
    options.push(option);
  }
  return options;
}

/** Read the words after `gh`, keeping option values apart from flags and positionals. */
function parsePrOptions(words: string[]): PrOptions {
  const options: PrOptions = { positionals: [], isDraft: false };
  for (let index = 0; index < words.length; index += 1) {
    for (const word of expandShorthands(words[index] ?? '')) {
      if (!word.startsWith('-')) {
        options.positionals.push(word);
        continue;
      }
      const [, name = word, attached] = /^([^=]+)=(.*)$/su.exec(word) ?? [];
      if (DRAFT_OPTIONS.has(name)) options.isDraft = (attached ?? 'true') === 'true';
      if (!PR_VALUE_OPTIONS.has(name)) continue;
      if (attached === undefined) index += 1;
      const value = attached ?? words[index];
      if (name === '--head' || name === '-H') options.head = value;
      if (name === '--repo' || name === '-R') options.repository = value;
    }
  }
  return options;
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
  if (!['ready', 'create', 'new'].includes(operation ?? '')) return 'other';
  return parsePrOptions(arguments_).isDraft ? 'draft' : 'ready';
}

const QUOTED = String.raw`'[^']*'|"(?:\\.|[^"\\])*"|\\.`;
const REDIRECTION = new RegExp(
  String.raw`(${QUOTED})|(?:(?<!\S)\d+|&)?(?:>>|>\||<>|<{1,3}|>)&?\s*(?:${QUOTED}|[^\s'"()\\])+`,
  'gsu',
);

/** A segment without its redirections or the parentheses of a `( … )` group around it. */
function bareCommand(segment: string): string {
  const withoutRedirections = segment.replaceAll(
    REDIRECTION,
    (_match, quoted?: string) => quoted ?? ' ',
  );
  return withoutRedirections.replaceAll(/^[(\s]+|[)\s]+$/gu, '');
}

/** How many `( … )` groups a segment opens and closes, ignoring quotes and `$( … )`. */
function groupBoundaries(segment: string): { opened: number; closed: number } {
  const unquoted = segment.replaceAll(new RegExp(QUOTED, 'gsu'), '');
  const count = (text: string, parenthesis: string) => text.split(parenthesis).length - 1;
  const opened = count(/^[(\s]*/u.exec(unquoted)?.[0] ?? '', '(');
  return { opened, closed: Math.max(0, opened + count(unquoted, ')') - count(unquoted, '(')) };
}

export function classifyPrReadinessCommand(command: string): PrReadinessCommand {
  let classification: PrReadinessCommand = 'other';
  for (const segment of splitShellSegments(command)) {
    const segmentClassification = classifyArguments(commandWords(bareCommand(segment)));
    if (segmentClassification === 'ready') return 'ready';
    if (segmentClassification === 'draft') classification = 'draft';
  }
  return classification;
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
      timeout: 5000,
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

/** Stands in for a pull request commit GitHub could not report. */
const UNKNOWN_HEAD = 'unknown';

/**
 * Where the evidence for marking one pull request Ready lives: `directory` is the checkout to
 * evaluate, and `pullRequestHead` the commit it must be at (`UNKNOWN_HEAD` when GitHub could not
 * report it, absent when `gh` pushes the checkout itself);
 * `missingBranch` names a PR head branch no local worktree has checked out;
 * `unknownPullRequest` is a number or URL GitHub could not be asked about.
 */
export interface PrReadinessTarget {
  directory: string;
  pullRequestHead?: string;
  missingBranch?: string;
  unknownPullRequest?: string;
}

/** The branch and head commit of the pull request `gh pr ready` names, as GitHub reports them. */
function readyPullRequest(
  { positionals, repository }: PrOptions,
  directory: string,
  environment: NodeJS.ProcessEnv,
): { selector?: string; branch?: string; head?: string } {
  // positionals: ['pr', 'ready', <selector>?]
  const selector = positionals[2];
  const view = [
    ...(selector === undefined ? [] : [selector]),
    ...(repository === undefined ? [] : ['--repo', repository]),
    ...['--json', 'headRefName,headRefOid', '--jq', '.headRefName + " " + .headRefOid'],
  ];
  const [branch, head] =
    run('gh', ['pr', 'view', ...view], directory, environment)?.split(' ') ?? [];
  return { selector, branch, head };
}

/** The commit GitHub has for a `gh pr create --head [<owner>:]<branch>`, which pushes nothing. */
function pushedHead(
  { head = '', repository }: PrOptions,
  directory: string,
  environment: NodeJS.ProcessEnv,
): string | undefined {
  const [, owner = '{owner}', branch = ''] = /^(?:([^:]+):)?(.+)$/u.exec(head) ?? [];
  const reference = branch.split('/').map(encodeURIComponent).join('/');
  return run(
    'gh',
    ['api', `repos/${owner}/{repo}/git/ref/heads/${reference}`, '--jq', '.object.sha'],
    directory,
    repository === undefined ? environment : { ...environment, GH_REPO: repository },
  );
}

/**
 * The checkout one Ready-making `gh pr` command targets when run in `directory`: the local
 * worktree holding the PR's head branch, else `directory`. A directory already at the PR's head
 * commit counts even with no branch checked out, as in Codex worktrees. A number or URL that
 * cannot be looked up names no checkout to judge. With no PR or `--head` named, `gh` uses the
 * branch checked out in `directory`.
 */
function readyTarget(
  words: string[],
  directory: string,
  environment: NodeJS.ProcessEnv,
): PrReadinessTarget {
  const options = parsePrOptions(words.slice(1));
  const isReady = options.positionals[1] === 'ready';
  let named = options.head;
  let branch: string | undefined;
  let head: string | undefined;
  if (isReady) {
    ({ selector: named, branch, head } = readyPullRequest(options, directory, environment));
    const isNumberOrUrl = named !== undefined && /^\d+$|\/pull\/\d+/u.test(named);
    if (isNumberOrUrl && !branch) return { directory, unknownPullRequest: named };
  } else if (named) {
    head = pushedHead(options, directory, environment);
  }
  const pullRequestHead = head ?? (isReady || named ? UNKNOWN_HEAD : undefined);
  if (!named) return { directory, pullRequestHead };
  branch ??= named.replace(/^[^:]+:/u, '');
  const worktree = worktreeForBranch(directory, branch, environment);
  if (worktree !== undefined) return { directory: worktree, pullRequestHead };
  const isAtHead =
    head !== undefined && run('git', ['rev-parse', 'HEAD'], directory, environment) === head;
  return isAtHead ? { directory } : { directory, missingBranch: branch };
}

/** Resolve a directory argument; a computed or home-relative one is unknown, so use `fallback`. */
function resolveLiteral(directory: string, target: string | undefined, fallback: string): string {
  const isLiteral = target !== undefined && !/^[~-]|[$`]/u.test(target);
  return isLiteral ? nodePath.resolve(directory, target) : fallback;
}

/** The repository variables an `env` option removes. `-i` keeps the rest, which `gh` needs to run. */
function removedVariables(option: string, next = ''): string[] {
  if (['-', '-i', '--ignore-environment'].includes(option)) return ['GH_REPO', 'GH_HOST'];
  if (option === '-u' || option === '--unset') return [next];
  return [option.replace(/^(?:-u|--unset=)/u, '')];
}

/** Where, and against which GitHub repository, a command runs given its `env -C` and `GH_*=` prefix. */
function prefixContext(
  segment: string,
  directory: string,
  cwd: string,
  environment: NodeJS.ProcessEnv,
): { directory: string; environment: NodeJS.ProcessEnv } {
  const words = parseShellWords(bareCommand(segment));
  const prefix = words.slice(0, commandWordIndex(words));
  const context = { directory, environment };
  for (const [index, word] of prefix.entries()) {
    const [, attached] = /^(?:-C|--chdir=)(.+)$/su.exec(word) ?? [];
    const target = word === '-C' || word === '--chdir' ? prefix[index + 1] : attached;
    if (target !== undefined) context.directory = resolveLiteral(context.directory, target, cwd);
    const [, name, value] = /^(GH_REPO|GH_HOST)=(.*)$/su.exec(word) ?? [];
    if (name) context.environment = { ...context.environment, [name]: value };
    const unset = removedVariables(word, prefix[index + 1]);
    context.environment = Object.fromEntries(
      Object.entries(context.environment).filter(([variable]) => !unset.includes(variable)),
    );
  }
  return context;
}

/** Where the shell may be after a command, by whether that command succeeded. */
interface ShellDirectories {
  succeeded: string[];
  failed: string[];
}

function union(...lists: string[][]): string[] {
  return [...new Set(lists.flat())];
}

/** Where a command runs, given the operator joining it to what came before. */
function directoriesAt(before: ShellDirectories, operator: ShellControlOperator): string[] {
  if (operator === '&&') return before.succeeded;
  if (operator === '||') return before.failed;
  return union(before.succeeded, before.failed);
}

/** Where the shell may be after a command, counting the chance that `&&` or `||` skipped it. */
function directoriesAfter(
  before: ShellDirectories,
  operator: ShellControlOperator,
  result: ShellDirectories,
): ShellDirectories {
  if (operator === '&&') return { ...result, failed: union(before.failed, result.failed) };
  if (operator === '||') return { ...result, succeeded: union(before.succeeded, result.succeeded) };
  return result;
}

/**
 * The checkouts behind each pull request a command makes Ready. Follows literal `cd`s through
 * `&&`, `||` and `;`, and returns every checkout the command may run in when that depends on an
 * earlier result. A `cd` is assumed to succeed unless `||` handles its failure. A pipeline,
 * background job or `( … )` group runs in its own shell, so a `cd` there doesn't move this one.
 */
export function prReadinessTargets(
  command: string,
  cwd: string,
  environment: NodeJS.ProcessEnv = process.env,
): PrReadinessTarget[] {
  const targets: PrReadinessTarget[] = [];
  let state: ShellDirectories = { succeeded: [cwd], failed: [] };
  // What the current pipeline follows, and where it runs.
  let pipeline = { before: state, operator: ';' as ShellControlOperator, directories: [cwd] };
  let listStart = [cwd];
  let operatorBefore: ShellControlOperator = ';';
  const groups: { pipeline: typeof pipeline; listStart: string[] }[] = [];
  for (const { command: segment, operatorAfter = ';' } of parseShellCommandList(command)) {
    const isPipe = (operator: ShellControlOperator) => /^\|&?$/u.test(operator);
    if (!isPipe(operatorBefore)) {
      const directories = directoriesAt(state, operatorBefore);
      pipeline = { before: state, operator: operatorBefore, directories };
    }
    const { opened, closed } = groupBoundaries(segment);
    for (let group = 0; group < opened; group += 1) {
      groups.push({ pipeline, listStart });
      listStart = pipeline.directories;
      pipeline = { ...pipeline, operator: ';' };
    }
    const { directories } = pipeline;
    const words = commandWords(bareCommand(segment));
    // A pipe into a group feeds the group's shell, not its first command alone.
    const isPiped = (isPipe(operatorBefore) && opened === 0) || isPipe(operatorAfter);
    let result: ShellDirectories = { succeeded: directories, failed: directories };
    if (words[0] === 'cd' && !isPiped) {
      const operands = words.slice(1).filter(word => !['--', '-L', '-P'].includes(word));
      const target = operands.length === 1 ? operands[0] : undefined;
      result = {
        succeeded: union(directories.map(directory => resolveLiteral(directory, target, cwd))),
        failed: operatorAfter === '||' ? directories : [],
      };
    } else if ((words[0] === 'exit' || words[0] === 'return') && !isPiped) {
      result = { succeeded: [], failed: [] };
    } else if (classifyArguments(words) === 'ready') {
      for (const directory of directories) {
        const context = prefixContext(segment, directory, cwd, environment);
        targets.push(readyTarget(words, context.directory, context.environment));
      }
    }
    state = directoriesAfter(pipeline.before, pipeline.operator, result);
    for (const closedGroup of groups.splice(Math.max(0, groups.length - closed)).toReversed()) {
      ({ pipeline, listStart } = closedGroup);
      const { before, operator, directories: outside } = pipeline;
      state = directoriesAfter(before, operator, { succeeded: outside, failed: outside });
    }
    if (operatorAfter === '&') state = { succeeded: listStart, failed: [] };
    if (operatorAfter === ';') listStart = union(state.succeeded, state.failed);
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
  if (pullRequestHead === UNKNOWN_HEAD) {
    return unfinished(
      `GitHub could not report which commit this pull request would ship, so the delivery evidence in ${projectDirectory} cannot be matched to it. Check that the branch is pushed and \`gh auth status\` passes, then retry.`,
    );
  }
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
