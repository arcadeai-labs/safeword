import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs, {
  closeSync,
  constants as fsConstants,
  existsSync,
  fstatSync,
  ftruncateSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  renameSync,
  rmdirSync,
  statSync,
  unlinkSync,
} from 'node:fs';
import nodePath from 'node:path';
import process from 'node:process';

import { resolveRunIdentity } from './run-identity.js';
import {
  packageSafewordVersion,
  pinnedSafewordVersion,
  runningPluginVersion,
} from './safeword-cli.js';

export type RetroAgentId =
  'claude' | 'codex' | 'antigravity' | 'grok' | 'cursor' | 'opencode' | 'unknown';

export type RetroFindingType = 'bug' | 'rough-edge' | 'gap';
export type RetroSource = 'auto' | 'agent';

export interface RetroRecord {
  id: string;
  firstSeen: string;
  lastSeen: string;
  occurrences: number;
  source: RetroSource;
  type: RetroFindingType;
  agent: RetroAgentId;
  component: string;
  summary: string;
  evidence?: string;
  version?: string;
}

export interface RetroConfig {
  capture: boolean;
  retro: boolean;
}

const VALID_TYPES = new Set<RetroFindingType>(['bug', 'rough-edge', 'gap']);
const VALID_AGENTS = new Set<RetroAgentId>([
  'claude',
  'codex',
  'antigravity',
  'grok',
  'cursor',
  'opencode',
  'unknown',
]);
const SAFE_SEMVER_PATTERN = /^[vV]?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/u;
export const MAX_RETRO_LEDGER_BYTES = 2 * 1024 * 1024;
/** Redaction runs inside hooks, so its input is bounded before any pattern scans it. */
const MAX_REDACTION_INPUT_CHARS = 4 * 1024;

const PEM_REDACTION_PATTERNS: readonly RegExp[] = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----/gu,
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*/gu,
];

const TOKEN_REDACTION_PATTERNS: readonly RegExp[] = [
  /\b(?:Bearer|Basic)\s+(?!\[REDACTED\])[^\s'",;}\])]{4,}/giu,
  /\beyJ[\w-]{4,}\.eyJ[\w-]{4,}\.[\w-]*/gu,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{24,}\b/gu,
  /\bgithub_pat_\w{24,}\b/gu,
  /\bgl(?:pat|rt|dt|soat|imt)-[\w-]{16,}\b/gu,
  /\bhf_[A-Za-z0-9]{24,}\b/gu,
  /\bnpm_[A-Za-z0-9]{24,}\b/gu,
  /\bpypi-[\w-]{24,}\b/gu,
  /\bAIza[\w-]{30,}\b/gu,
  /\bya29\.[\w-]{24,}\b/gu,
  /\bsk-[\w-]{16,}\b/gu,
  /\b(?:sk|rk|whsec)_(?:live|test)_[A-Za-z0-9]{16,}\b/gu,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/gu,
  /\b(?:xox[baprs]|xapp)-[A-Za-z0-9-]{16,}\b/gu,
  /\b(?:lin_api_[A-Za-z0-9]{24,}|SG\.[\w-]{16,}\.[\w-]{16,}|dop_v1_[a-f0-9]{32,})\b/gu,
];

const URL_CREDENTIAL_PATTERN =
  /\b([a-z][a-z\d+.-]*:\/\/)(?!\[REDACTED\]@[^\s/?#@"'`<>\\]*(?:[\s/?#"'`<>\\]|$))(?:(?!\]\([a-z][a-z\d+.-]*:)[^\s/?#"'`<>\\])+@/giu;
const QUALIFIED_KEY_ROOTS =
  'api|app|account|auth|access|bearer|refresh|session|signing|encryption|decryption|symmetric|shared|deploy|storage|master|client|service|webhook|license|hmac|kms|ssh|tls|ssl|gpg|pgp|anon|openai|anthropic|claude|codex|gemini|google|grok|xai|aws|azure|gcp|github|gitlab|stripe|supabase|cloudflare|vercel|railway|slack|linear|datadog|sendgrid|resend';
const CREDENTIAL_CORE_PATTERN = String.raw`(?:password|passwd|passphrase|secret(?!ary)|private[_.-]?key|priv[_.-]?key|(?:${QUALIFIED_KEY_ROOTS})[_.-]?key|shared[_.-]?access[_.-]?signature|(?:sas|api)[_.-]?sig(?:nature)?|oauth2?[_.-]?bearer|credentials?|authorization|auth[_.-]?header|(?:set[_.-]?)?cookie|connection[_.-]?string|token(?!s(?:$|[^A-Za-z\d])|[_.-]?(?:type|count|limit|usage|budget|length|size)(?:$|[^A-Za-z\d])))`;
const KEY_SUFFIX_PATTERN = String.raw`[A-Za-z\d_-]*(?:\.(?!(?:[mc]?[jt]sx?|py|go|rs|rb|java|json|ya?ml|toml|md|sh)\b)[A-Za-z\d_-]+)*`;
const PWD_IDENTIFIER_PATTERN = String.raw`(?:[A-Za-z\d]+[_.-])*pwd(?:[_.-][A-Za-z\d]+)*`;
const SECRET_KEY_IDENTIFIER = String.raw`(?:[\w.-]*?${CREDENTIAL_CORE_PATTERN}${KEY_SUFFIX_PATTERN}|${PWD_IDENTIFIER_PATTERN})`;

const YAML_SECRET_HEADER_PATTERN = new RegExp(
  String.raw`^([ \t]*)(-\s+)?((?:['"]?)(?=[A-Za-z_])(?:${SECRET_KEY_IDENTIFIER})(?:['"]?)[ \t]*:(?!\/\/)[ \t]*)(.*)$`,
  'iu',
);

const DOTENV_LINE_HEADER_PATTERN = new RegExp(
  String.raw`^([ \t]*(?:export[ \t]+)?(?=[A-Za-z_])(?:${SECRET_KEY_IDENTIFIER})[ \t]*=[ \t]*)(.*)$`,
  'iu',
);

const INLINE_SECRET_ENV_TAIL_PATTERN = new RegExp(
  String.raw`^(?:[ \t]+(?=[A-Za-z_])(?:${SECRET_KEY_IDENTIFIER})=(?:\S+|"[^"]*"|'[^']*'))+[ \t]*$`,
  'iu',
);

const NORMALIZED_REDACTED_ENV_TAIL_PATTERN =
  /^\[REDACTED\](?:[ \t]+(?:(?:export[ \t]+)?[A-Za-z_][\w.-]*=\[REDACTED\]|[A-Za-z_][\w.-]*:[ \t]*\[REDACTED\]|[A-Z_][A-Z0-9_]*=\S+))+[ \t]*$/u;

// Start once per identifier run, at its first letter. Starting at every word boundary
// rescans the rest of a long hyphenated or dotted run and takes quadratic time.
const IDENTIFIER_RUN_START = String.raw`(?<=(?:^|[^\w.-])[\d.-]*)`;

const KEY_PREFIX_PATTERN = new RegExp(
  String.raw`(^|[\s'"` +
    '`' +
    String.raw`{([,;])(--?(?=[A-Za-z_])(?:${SECRET_KEY_IDENTIFIER}))((?:[\s]|\\\r?\n)+|=(?:\\\r?\n)*)|((?:${IDENTIFIER_RUN_START}|(?<=-D))(?=[A-Za-z_])(?:${SECRET_KEY_IDENTIFIER})(?:\\*['"])?(?:\])?[ \t]*([:=])(?:[\s]|\\\r?\n)*)`,
  'giu',
);

function leadingIndentWidth(line: string): number {
  let count = 0;
  while (count < line.length && (line[count] === ' ' || line[count] === '\t')) {
    count += 1;
  }
  return count;
}

function hasClosingSingleQuoteOnLine(text: string, from: number): boolean {
  for (let index = from; index < text.length; index += 1) {
    const ch = text[index];
    if (ch === '\r' || ch === '\n') return false;
    if (ch === "'") return true;
  }
  return false;
}

interface QuotedScanResult {
  end: number;
  closed: boolean;
  nonEmpty: boolean;
}

type SingleQuoteMode = 'posix' | 'ansi' | 'expr';

const MAX_SHELL_EXPANSION_DEPTH = 16;

function scanBacktickSegment(text: string, start: number, depth = 0): QuotedScanResult {
  let cursor = start + 1;
  while (cursor < text.length) {
    if (text[cursor] === '\\') {
      cursor += 2;
      continue;
    }
    if (text[cursor] === '$' && text[cursor + 1] === '(' && depth < MAX_SHELL_EXPANSION_DEPTH) {
      cursor = scanShellExpansionGroup(text, cursor + 1, '(', ')', depth + 1);
      continue;
    }
    if (text[cursor] === '$' && text[cursor + 1] === '{' && depth < MAX_SHELL_EXPANSION_DEPTH) {
      cursor = scanShellExpansionGroup(text, cursor + 1, '{', '}', depth + 1);
      continue;
    }
    if (text[cursor] === '`') {
      return { end: cursor + 1, closed: true, nonEmpty: cursor > start + 1 };
    }
    cursor += 1;
  }
  return { end: text.length, closed: false, nonEmpty: text.length > start + 1 };
}

function scanSingleQuotedSegment(
  text: string,
  start: number,
  mode: SingleQuoteMode,
): QuotedScanResult {
  let cursor = start + 1;
  while (cursor < text.length) {
    if (text[cursor] === '\\') {
      if (mode === 'ansi') {
        cursor += 2;
        continue;
      }
      if (mode === 'expr') {
        if (
          text[cursor + 1] === "'" &&
          hasClosingSingleQuoteOnLine(text, cursor + 2) &&
          !/^[,;}\])\r\n]/u.test(text.slice(cursor + 2))
        ) {
          cursor += 2;
          continue;
        }
        if (text[cursor + 1] === '\\') {
          cursor += 2;
          continue;
        }
      }
    }
    if (text[cursor] === "'") {
      if (mode !== 'ansi' && text[cursor + 1] === "'") {
        cursor += 2;
        continue;
      }
      return { end: cursor + 1, closed: true, nonEmpty: cursor > start + 1 };
    }
    cursor += 1;
  }
  return { end: text.length, closed: false, nonEmpty: text.length > start + 1 };
}

function scanShellExpansionGroup(
  text: string,
  openIndex: number,
  openChar: '(' | '{',
  closeChar: ')' | '}',
  depth: number,
): number {
  let cursor = openIndex + 1;
  let groupDepth = 1;

  while (cursor < text.length) {
    const ch = text[cursor] ?? '';
    if (ch === '\\') {
      cursor += 2;
      continue;
    }
    if (
      openChar === '(' &&
      ch === '#' &&
      (cursor === openIndex + 1 || /\s/u.test(text[cursor - 1] ?? ''))
    ) {
      const newlineIndex = text.indexOf('\n', cursor);
      cursor = newlineIndex === -1 ? text.length : newlineIndex + 1;
      continue;
    }
    if (ch === '$' && text[cursor + 1] === "'") {
      cursor = scanSingleQuotedSegment(text, cursor + 1, 'ansi').end;
      continue;
    }
    if (ch === "'") {
      cursor = scanSingleQuotedSegment(text, cursor, 'posix').end;
      continue;
    }
    if (ch === '$' && text[cursor + 1] === '"') {
      cursor = scanDoubleQuotedSegment(text, cursor + 1, depth + 1, true).end;
      continue;
    }
    if (ch === '"') {
      cursor = scanDoubleQuotedSegment(text, cursor, depth + 1, true).end;
      continue;
    }
    if (ch === '`') {
      cursor = scanBacktickSegment(text, cursor, depth + 1).end;
      continue;
    }
    if (ch === '$' && text[cursor + 1] === '(' && depth < MAX_SHELL_EXPANSION_DEPTH) {
      cursor = scanShellExpansionGroup(text, cursor + 1, '(', ')', depth + 1);
      continue;
    }
    if (ch === '$' && text[cursor + 1] === '{' && depth < MAX_SHELL_EXPANSION_DEPTH) {
      cursor = scanShellExpansionGroup(text, cursor + 1, '{', '}', depth + 1);
      continue;
    }
    if (ch === openChar) {
      groupDepth += 1;
    } else if (ch === closeChar) {
      groupDepth -= 1;
      if (groupDepth <= 0) return cursor + 1;
    }
    cursor += 1;
  }

  return text.length;
}

function scanDoubleQuotedSegment(
  text: string,
  start: number,
  depth = 0,
  allowBacktickSubstitution = false,
): QuotedScanResult {
  let cursor = start + 1;
  while (cursor < text.length) {
    if (text[cursor] === '\\') {
      cursor += 2;
      continue;
    }
    if (text[cursor] === '$' && text[cursor + 1] === '(' && depth < MAX_SHELL_EXPANSION_DEPTH) {
      cursor = scanShellExpansionGroup(text, cursor + 1, '(', ')', depth + 1);
      continue;
    }
    if (text[cursor] === '$' && text[cursor + 1] === '{' && depth < MAX_SHELL_EXPANSION_DEPTH) {
      cursor = scanShellExpansionGroup(text, cursor + 1, '{', '}', depth + 1);
      continue;
    }
    if (allowBacktickSubstitution && text[cursor] === '`' && depth < MAX_SHELL_EXPANSION_DEPTH) {
      cursor = scanBacktickSegment(text, cursor, depth + 1).end;
      continue;
    }
    if (text[cursor] === '"') {
      return { end: cursor + 1, closed: true, nonEmpty: cursor > start + 1 };
    }
    cursor += 1;
  }
  return { end: text.length, closed: false, nonEmpty: text.length > start + 1 };
}

function countBackslashesAt(text: string, from: number): number {
  let count = 0;
  while (text[from + count] === '\\') count += 1;
  return count;
}

function hasEscapedQuoteAt(text: string, start: number): boolean {
  const backslashes = countBackslashesAt(text, start);
  if (backslashes === 0) return false;
  const quoteChar = text[start + backslashes];
  return quoteChar === '"' || quoteChar === "'";
}

function scanEscapedQuotedSegment(text: string, start: number): QuotedScanResult {
  const openerBackslashes = countBackslashesAt(text, start);
  const quoteChar = text[start + openerBackslashes];
  if (openerBackslashes === 0 || (quoteChar !== '"' && quoteChar !== "'")) {
    return { end: start, closed: false, nonEmpty: false };
  }
  const stride = 2 * (openerBackslashes + 1);
  const contentStart = start + openerBackslashes + 1;
  let cursor = contentStart;

  while (cursor < text.length) {
    if (text[cursor] === '\r' || text[cursor] === '\n') {
      return { end: cursor, closed: false, nonEmpty: cursor > contentStart };
    }
    if (text[cursor] === '\\') {
      const run = countBackslashesAt(text, cursor);
      const afterRun = cursor + run;
      if (text[afterRun] === quoteChar && run % stride === openerBackslashes) {
        return {
          end: afterRun + 1,
          closed: true,
          nonEmpty: afterRun - openerBackslashes > contentStart || run >= stride,
        };
      }
      if (text[afterRun] === '\r' && text[afterRun + 1] === '\n') {
        cursor = afterRun + 2;
        continue;
      }
      if (text[afterRun] === '\n' || text[afterRun] === quoteChar) {
        cursor = afterRun + 1;
        continue;
      }
      cursor = afterRun;
      continue;
    }
    cursor += 1;
  }

  return { end: text.length, closed: false, nonEmpty: text.length > contentStart };
}

function scanQuotedSegment(
  text: string,
  start: number,
  singleQuoteMode: SingleQuoteMode,
  allowBacktickInDoubleQuotes = false,
): QuotedScanResult {
  if (text[start] === '$') {
    if (text[start + 1] === "'") return scanSingleQuotedSegment(text, start + 1, 'ansi');
    if (text[start + 1] === '"') return scanDoubleQuotedSegment(text, start + 1, 0, true);
  }
  if (text.startsWith('"""', start) || text.startsWith("'''", start)) {
    const fence = text.slice(start, start + 3);
    const close = text.indexOf(fence, start + 3);
    if (close !== -1) {
      return { end: close + 3, closed: true, nonEmpty: close > start + 3 };
    }
    if (fence === '"""' || !hasClosingSingleQuoteOnLine(text, start + 3)) {
      return { end: text.length, closed: false, nonEmpty: text.length > start + 3 };
    }
  }
  if (hasEscapedQuoteAt(text, start)) {
    return scanEscapedQuotedSegment(text, start);
  }
  const quote = text[start];
  if (quote === '"') return scanDoubleQuotedSegment(text, start, 0, allowBacktickInDoubleQuotes);
  if (quote === "'") return scanSingleQuotedSegment(text, start, singleQuoteMode);
  if (quote === '`') return scanBacktickSegment(text, start);
  return { end: start, closed: false, nonEmpty: false };
}

function countBacktickRun(text: string, from: number): number {
  let run = 0;
  while (text[from + run] === '`') run += 1;
  return run;
}

function activeMarkdownBacktickFence(linePrefix: string): number {
  let openFence = 0;
  let index = 0;
  while (index < linePrefix.length) {
    if (linePrefix[index] === '\\') {
      index += 2;
      continue;
    }
    if (linePrefix[index] === '`') {
      const run = countBacktickRun(linePrefix, index);
      if (openFence === 0) openFence = run;
      else if (openFence === run) openFence = 0;
      index += run;
      continue;
    }
    index += 1;
  }
  return openFence;
}

function isQuoteStarterAt(text: string, index: number, isStart: boolean): boolean {
  const ch = text[index];
  if (ch === '"' || ch === "'") return true;
  if (ch === '`' && isStart) return true;
  if (ch === '$' && (text[index + 1] === "'" || text[index + 1] === '"')) return true;
  return false;
}

function scanBalancedContainer(text: string, start: number): number {
  const opener = text[start];
  if (opener !== '[' && opener !== '{') return start;
  if (text.startsWith('[REDACTED]', start)) return start;
  let depth = 0;
  let cursor = start;
  while (cursor < text.length) {
    const ch = text[cursor];
    if (isQuoteStarterAt(text, cursor, true) || hasEscapedQuoteAt(text, cursor)) {
      cursor = Math.max(cursor + 1, scanQuotedSegment(text, cursor, 'expr', false).end);
      continue;
    }
    if (ch === '[' || ch === '{') {
      depth += 1;
    } else if (ch === ']' || ch === '}') {
      depth -= 1;
      if (depth <= 0) return cursor + 1;
    }
    cursor += 1;
  }
  return text.length;
}

interface ShellScanOptions {
  singleQuoteMode: SingleQuoteMode;
  inOpenFlowContainer: boolean;
  allowSemicolon?: boolean;
  stopAtColonDelimiters: boolean;
  markdownFenceLength: number;
}

function scanShellLikeValue(text: string, start: number, options: ShellScanOptions): number {
  let cursor = start;
  let hasNonEmptyContent = false;
  let openBrackets = 0;
  let openBraces = 0;

  while (cursor < text.length) {
    const ch = text[cursor] ?? '';

    if (ch === '`') {
      const run = countBacktickRun(text, cursor);
      if (options.markdownFenceLength > 0 && run === options.markdownFenceLength) {
        break;
      }
      if (cursor === start || !options.stopAtColonDelimiters) {
        const backtick = scanBacktickSegment(text, cursor);
        if (
          cursor > start &&
          !backtick.closed &&
          (cursor + 1 >= text.length || /[\s,;}\])]/u.test(text[cursor + 1] ?? ''))
        ) {
          break;
        }
        if (backtick.nonEmpty) hasNonEmptyContent = true;
        cursor = backtick.end;
        continue;
      }
      break;
    }

    if (isQuoteStarterAt(text, cursor, false)) {
      const quoted = scanQuotedSegment(
        text,
        cursor,
        options.singleQuoteMode,
        !options.stopAtColonDelimiters,
      );
      if (
        cursor > start &&
        !quoted.closed &&
        (cursor + 1 >= text.length || /[\s,;}\])]/u.test(text[cursor + 1] ?? ''))
      ) {
        break;
      }
      if (quoted.nonEmpty) hasNonEmptyContent = true;
      cursor = quoted.end;
      continue;
    }

    if (hasEscapedQuoteAt(text, cursor)) {
      const escaped = scanEscapedQuotedSegment(text, cursor);
      if (cursor > start && !escaped.closed) {
        const backslashes = countBackslashesAt(text, cursor);
        const afterQuote = cursor + backslashes + 1;
        if (afterQuote >= text.length || /[\s,;}\])]/u.test(text[afterQuote] ?? '')) {
          break;
        }
        hasNonEmptyContent = true;
        cursor = afterQuote;
        continue;
      }
      if (escaped.nonEmpty) hasNonEmptyContent = true;
      cursor = escaped.end;
      continue;
    }

    if (!options.stopAtColonDelimiters) {
      if (ch === '$' && text[cursor + 1] === '(') {
        cursor = scanShellExpansionGroup(text, cursor + 1, '(', ')', 0);
        hasNonEmptyContent = true;
        continue;
      }
      if (ch === '$' && text[cursor + 1] === '{') {
        cursor = scanShellExpansionGroup(text, cursor + 1, '{', '}', 0);
        hasNonEmptyContent = true;
        continue;
      }
      if (
        (ch === '<' ||
          ch === '>' ||
          ch === '@' ||
          ch === '*' ||
          ch === '+' ||
          ch === '?' ||
          ch === '!') &&
        text[cursor + 1] === '('
      ) {
        cursor = scanShellExpansionGroup(text, cursor + 1, '(', ')', 0);
        hasNonEmptyContent = true;
        continue;
      }
    }

    if (cursor === start && (ch === '[' || ch === '{')) {
      const containerEnd = scanBalancedContainer(text, cursor);
      if (containerEnd > cursor) {
        hasNonEmptyContent = containerEnd > cursor + 2;
        cursor = containerEnd;
        if (options.stopAtColonDelimiters) break;
        continue;
      }
    }

    if (ch === '\\' && !options.stopAtColonDelimiters) {
      if (text[cursor + 1] === '\r' && text[cursor + 2] === '\n') {
        cursor += 3;
        continue;
      }
      if (text[cursor + 1] === '\n') {
        cursor += 2;
        continue;
      }
      if (cursor + 1 < text.length) {
        hasNonEmptyContent = true;
        cursor += 2;
        continue;
      }
    }

    if (ch === '[') {
      openBrackets += 1;
      hasNonEmptyContent = true;
      cursor += 1;
      continue;
    }
    if (ch === ']') {
      if (openBrackets > 0) {
        openBrackets -= 1;
        hasNonEmptyContent = true;
        cursor += 1;
        continue;
      }
      break;
    }
    if (ch === '{') {
      openBraces += 1;
      hasNonEmptyContent = true;
      cursor += 1;
      continue;
    }
    if (ch === '}') {
      if (openBraces > 0) {
        openBraces -= 1;
        hasNonEmptyContent = true;
        cursor += 1;
        continue;
      }
      break;
    }

    if (
      /\s/u.test(ch) ||
      (ch === ';' && !options.allowSemicolon) ||
      ch === '|' ||
      ch === '&' ||
      ch === '<' ||
      ch === '>' ||
      ch === '(' ||
      ch === ')'
    ) {
      break;
    }

    if (
      ch === ',' &&
      openBraces === 0 &&
      openBrackets === 0 &&
      isCommaValueBoundary(text, cursor, options.inOpenFlowContainer)
    ) {
      break;
    }

    hasNonEmptyContent = true;
    cursor += 1;
  }

  return hasNonEmptyContent && cursor > start ? cursor : start;
}

type SecretSeparator = ':' | '=' | 'flag-space' | 'flag-eq';

const COMPOSITE_COLON_KEY_PATTERN =
  /(?:cookie|authorization|auth[_.-]?header|connection[_.-]?string)/iu;
const COMPOSITE_ASSIGN_KEY_PATTERN = /connection[_.-]?string/iu;
const CONDITIONAL_CLI_FLAG_PATTERN =
  /(^|[\s'"`{([,;])(?:(-[sSkLfIvqiN]*[uUb])((?:[\s]|\\\r?\n)*)|(--(?:proxy-)?user)((?:[\s]|\\\r?\n)+|=(?:\\\r?\n)*))/gu;

interface EnclosingQuote {
  openerStart: number;
  quoteChar: '"' | "'";
  backslashes: number;
  ansi: boolean;
}

function countBackslashesBounded(text: string, from: number, limit: number): number {
  let count = 0;
  while (from + count < limit && text[from + count] === '\\') count += 1;
  return count;
}

function stepOutsideEnclosingQuote(
  text: string,
  cursor: number,
  limit: number,
): { next: number; quote?: EnclosingQuote } {
  const ch = text[cursor] ?? '';
  if (
    ch === '$' &&
    cursor + 1 < limit &&
    (text[cursor + 1] === '"' || text[cursor + 1] === "'") &&
    isEnclosingQuotePosition(text, cursor)
  ) {
    const quoteChar = text[cursor + 1] as '"' | "'";
    return {
      next: cursor + 2,
      quote: { openerStart: cursor, quoteChar, backslashes: 0, ansi: quoteChar === "'" },
    };
  }
  if (ch === '\\') {
    const run = countBackslashesBounded(text, cursor, limit);
    const afterIndex = cursor + run;
    const after = afterIndex < limit ? text[afterIndex] : undefined;
    if ((after === '"' || after === "'") && isEnclosingQuotePosition(text, cursor)) {
      return {
        next: afterIndex + 1,
        quote: { openerStart: cursor, quoteChar: after, backslashes: run, ansi: false },
      };
    }
    return { next: afterIndex + (afterIndex < limit ? 1 : 0) };
  }
  if ((ch === '"' || ch === "'") && isEnclosingQuotePosition(text, cursor)) {
    return {
      next: cursor + 1,
      quote: { openerStart: cursor, quoteChar: ch, backslashes: 0, ansi: false },
    };
  }
  return { next: cursor + 1 };
}

function stepInsideEnclosingQuote(
  current: EnclosingQuote,
  text: string,
  cursor: number,
  limit: number,
): { next: number; quote?: EnclosingQuote } {
  const ch = text[cursor] ?? '';
  if (ch === '\n' || ch === '\r') return { next: cursor + 1 };
  if (current.backslashes === 0) {
    if (ch === '\\') {
      const step = current.quoteChar === '"' || current.ansi ? 2 : 1;
      return { next: Math.min(limit, cursor + step), quote: current };
    }
    if (ch === current.quoteChar) {
      if (ch === "'" && !current.ansi && cursor + 1 < limit && text[cursor + 1] === "'") {
        return { next: cursor + 2, quote: current };
      }
      return { next: cursor + 1 };
    }
    return { next: cursor + 1, quote: current };
  }
  if (ch === '\\') {
    const run = countBackslashesBounded(text, cursor, limit);
    const afterIndex = cursor + run;
    const after = afterIndex < limit ? text[afterIndex] : undefined;
    const stride = 2 * (current.backslashes + 1);
    if (after === current.quoteChar && run % stride === current.backslashes) {
      return { next: afterIndex + 1 };
    }
    return {
      next: afterIndex + (after === current.quoteChar ? 1 : 0),
      quote: current,
    };
  }
  return { next: cursor + 1, quote: current };
}

function advanceEnclosingQuote(
  initial: EnclosingQuote | undefined,
  text: string,
  from: number,
  to: number,
): EnclosingQuote | undefined {
  let current = initial;
  let cursor = from;
  while (cursor < to) {
    const stepped =
      current === undefined
        ? stepOutsideEnclosingQuote(text, cursor, to)
        : stepInsideEnclosingQuote(current, text, cursor, to);
    cursor = stepped.next;
    current = stepped.quote;
  }
  return current;
}

function resolveEnclosingContentEnd(
  text: string,
  enclosing: EnclosingQuote | undefined,
  valueStart: number,
): number | undefined {
  if (!enclosing) return undefined;
  const scanned =
    enclosing.backslashes > 0
      ? scanEscapedQuotedSegment(text, enclosing.openerStart)
      : scanQuotedSegment(text, enclosing.openerStart, enclosing.ansi ? 'ansi' : 'expr', true);
  if (scanned.end <= valueStart) return undefined;
  return scanned.closed ? scanned.end - (enclosing.backslashes + 1) : scanned.end;
}

function isEnclosingQuotePosition(text: string, openerStart: number): boolean {
  if (openerStart <= 0) return true;
  const before = text[openerStart - 1] ?? '';
  if (/[\s([{,;=:`]/u.test(before)) return true;
  return /(?:^|[\s([{,;=`])-[A-Za-z]+$/u.test(text.slice(0, openerStart));
}

function findEnclosingHeaderValueEnd(
  text: string,
  keyIndex: number,
  valueStart: number,
): number | undefined {
  let quotePos = keyIndex - 1;
  while (quotePos >= 0 && (text[quotePos] === ' ' || text[quotePos] === '\t')) {
    quotePos -= 1;
  }
  if (quotePos < 0) return undefined;

  const quoteChar = text[quotePos];
  if (quoteChar !== '"' && quoteChar !== "'") return undefined;

  let backslashStart = quotePos;
  while (backslashStart > 0 && text[backslashStart - 1] === '\\') {
    backslashStart -= 1;
  }
  const escapedCount = quotePos - backslashStart;
  if (escapedCount > 0) {
    if (!isEnclosingQuotePosition(text, backslashStart)) return undefined;
    const scanned = scanEscapedQuotedSegment(text, backslashStart);
    if (scanned.end <= valueStart) return undefined;
    return scanned.closed ? scanned.end - (escapedCount + 1) : scanned.end;
  }

  const openerStart = quotePos >= 1 && text[quotePos - 1] === '$' ? quotePos - 1 : quotePos;
  if (!isEnclosingQuotePosition(text, openerStart)) return undefined;
  const scanned = scanQuotedSegment(text, openerStart, 'expr', true);
  if (scanned.end <= valueStart) return undefined;
  return scanned.closed ? scanned.end - 1 : scanned.end;
}

function scanUrlParameterValue(text: string, start: number): number {
  let cursor = start;
  let openParens = 0;
  let openBrackets = 0;
  let openBraces = 0;

  while (cursor < text.length) {
    const ch = text[cursor] ?? '';
    if (
      /\s/u.test(ch) ||
      ch === '&' ||
      ch === '#' ||
      ch === '"' ||
      ch === "'" ||
      ch === '`' ||
      ch === '<' ||
      ch === '>' ||
      ch === '\\'
    ) {
      break;
    }
    if (ch === '(') {
      openParens += 1;
      cursor += 1;
      continue;
    }
    if (ch === ')') {
      if (openParens > 0) {
        openParens -= 1;
        cursor += 1;
        continue;
      }
      break;
    }
    if (ch === '[') {
      openBrackets += 1;
      cursor += 1;
      continue;
    }
    if (ch === ']') {
      if (openBrackets > 0) {
        openBrackets -= 1;
        cursor += 1;
        continue;
      }
      break;
    }
    if (ch === '{') {
      openBraces += 1;
      cursor += 1;
      continue;
    }
    if (ch === '}') {
      if (openBraces > 0) {
        openBraces -= 1;
        cursor += 1;
        continue;
      }
      break;
    }
    if (ch === ',' && (cursor + 1 >= text.length || /\s/u.test(text[cursor + 1] ?? ''))) {
      break;
    }
    cursor += 1;
  }

  return cursor;
}

const NEWLINE_STRUCTURED_VALUE_PREFIX = /^(?:\r?\n[ \t]*)+(?=(?:\\*['"`[{]|\$['"({]|[<>]\())/u;

function tryFindEnclosingHeaderEnd(
  fullText: string,
  rawStart: number,
  separator: SecretSeparator,
  keyIndex: number,
  keyPrefix: string,
): number | undefined {
  if (separator !== ':' || /['"]/u.test(keyPrefix)) return undefined;
  const lineStart =
    Math.max(fullText.lastIndexOf('\n', rawStart - 1), fullText.lastIndexOf('\r', rawStart - 1)) +
    1;
  if (/[a-z][a-z\d+.-]*:\/\/[^\s/?#]*$/iu.test(fullText.slice(lineStart, rawStart))) {
    return undefined;
  }
  const headerStart =
    rawStart + (NEWLINE_STRUCTURED_VALUE_PREFIX.exec(fullText.slice(rawStart))?.[0].length ?? 0);
  const enclosingEnd = findEnclosingHeaderValueEnd(fullText, keyIndex, headerStart);
  if (enclosingEnd === undefined) return undefined;
  return fullText.slice(headerStart, enclosingEnd).trim() === '[REDACTED]'
    ? rawStart
    : enclosingEnd;
}

function countOpenFlowContainers(prefix: string): { braces: number; brackets: number } {
  let braces = 0;
  let brackets = 0;
  let cursor = 0;
  while (cursor < prefix.length) {
    if (isQuoteStarterAt(prefix, cursor, true) || hasEscapedQuoteAt(prefix, cursor)) {
      cursor = Math.max(cursor + 1, scanQuotedSegment(prefix, cursor, 'expr', false).end);
      continue;
    }
    const ch = prefix[cursor];
    if (ch === '{') braces += 1;
    else if (ch === '}' && braces > 0) braces -= 1;
    else if (ch === '[') brackets += 1;
    else if (ch === ']' && brackets > 0) brackets -= 1;
    cursor += 1;
  }
  return { braces, brackets };
}

function isOuterFlowCloser(
  ch: string,
  open: { braces: number; brackets: number },
  inner: { braces: number; brackets: number },
): boolean {
  if (ch === '[') {
    inner.brackets += 1;
    return false;
  }
  if (ch === '{') {
    inner.braces += 1;
    return false;
  }
  if (ch === ']') {
    if (inner.brackets > 0) {
      inner.brackets -= 1;
      return false;
    }
    return open.brackets > 0;
  }
  if (ch === '}') {
    if (inner.braces > 0) {
      inner.braces -= 1;
      return false;
    }
    return open.braces > 0;
  }
  return false;
}

const JSON_QUOTED_PROPERTY_AHEAD = /^[ \t]*\\*["'][A-Za-z_][\w.-]*\\*["'][ \t]*:/u;

function isCommaValueBoundary(
  text: string,
  commaIndex: number,
  inOpenFlowContainer: boolean,
): boolean {
  if (inOpenFlowContainer) return true;
  const nextChar = text[commaIndex + 1];
  if (nextChar === undefined || /\s/u.test(nextChar)) return true;
  return JSON_QUOTED_PROPERTY_AHEAD.test(text.slice(commaIndex + 1));
}

function isPlainColonStoppingChar(
  ch: string,
  inner: { braces: number; brackets: number },
): boolean {
  if (ch === '\r' || ch === '\n' || ch === ';') return true;
  if (ch === '[') {
    inner.brackets += 1;
    return false;
  }
  if (ch === '{') {
    inner.braces += 1;
    return false;
  }
  if (ch === ']') {
    if (inner.brackets > 0) {
      inner.brackets -= 1;
      return false;
    }
    return true;
  }
  if (ch === '}') {
    if (inner.braces > 0) {
      inner.braces -= 1;
      return false;
    }
    return true;
  }
  return false;
}

function scanPlainColonScalarEnd(
  text: string,
  start: number,
  rawStart: number,
  tokenPrefix: string,
  markdownFenceLength: number,
): number {
  const open = countOpenFlowContainers(tokenPrefix);
  const inOpenFlowContainer = open.braces > 0 || open.brackets > 0;
  const inner = { braces: 0, brackets: 0 };
  let cursor = text.startsWith('[REDACTED]', start) ? start + '[REDACTED]'.length : start;
  while (cursor < text.length) {
    const ch = text[cursor] ?? '';
    if (isPlainColonStoppingChar(ch, inner)) {
      break;
    }
    if (
      markdownFenceLength > 0 &&
      ch === '`' &&
      countBacktickRun(text, cursor) === markdownFenceLength
    ) {
      break;
    }
    if (
      ch === ',' &&
      isCommaValueBoundary(
        text,
        cursor,
        inOpenFlowContainer && inner.braces === 0 && inner.brackets === 0,
      )
    ) {
      break;
    }
    cursor += 1;
  }
  const trimmed = text.slice(start, cursor).trimEnd();
  return trimmed.length > 0 && trimmed !== '[REDACTED]' ? start + trimmed.length : rawStart;
}

function scanCompositeColonScalarEnd(
  text: string,
  start: number,
  rawStart: number,
  tokenPrefix: string,
  markdownFenceLength: number,
): number {
  const open = countOpenFlowContainers(tokenPrefix);
  const inner = { braces: 0, brackets: 0 };
  let cursor = start;
  while (cursor < text.length) {
    const ch = text[cursor] ?? '';
    if (ch === '\r' || ch === '\n') break;
    if (
      markdownFenceLength > 0 &&
      ch === '`' &&
      countBacktickRun(text, cursor) === markdownFenceLength
    ) {
      break;
    }
    if ((open.braces > 0 || open.brackets > 0) && isOuterFlowCloser(ch, open, inner)) {
      break;
    }
    cursor += 1;
  }
  const trimmed = text.slice(start, cursor).trimEnd();
  return trimmed.length > 0 && trimmed !== '[REDACTED]' ? start + trimmed.length : rawStart;
}

function scanSecretValueEnd(
  fullText: string,
  rawStart: number,
  separator: SecretSeparator,
  keyIndex: number,
  keyPrefix: string,
  enclosingContentEnd?: number,
): number {
  const headerEnd = tryFindEnclosingHeaderEnd(fullText, rawStart, separator, keyIndex, keyPrefix);
  if (headerEnd !== undefined) return headerEnd;

  const text =
    enclosingContentEnd !== undefined && enclosingContentEnd < fullText.length
      ? fullText.slice(0, enclosingContentEnd)
      : fullText;
  let start = rawStart;
  const newlineStructured = NEWLINE_STRUCTURED_VALUE_PREFIX.exec(text.slice(start));
  if (newlineStructured?.[0]) {
    start += newlineStructured[0].length;
  }
  if (separator === ':') {
    const modifier = /^(?:(?:&\S+|![!\w/-]*)[ \t]+)+/u.exec(text.slice(start));
    if (modifier?.[0]) start += modifier[0].length;
  }

  const lineStart =
    Math.max(text.lastIndexOf('\n', rawStart - 1), text.lastIndexOf('\r', rawStart - 1)) + 1;
  const tokenPrefix = text.slice(lineStart, rawStart);

  if (separator === ':' && /[a-z][a-z\d+.-]*:\/\/[^\s/?#]*$/iu.test(tokenPrefix)) {
    return rawStart;
  }

  const inUrlQuery =
    separator === '=' && /[a-z][a-z\d+.-]*:\/\/[^\s"'`<>]*[?#;][^\s"'`<>]*$/iu.test(tokenPrefix);
  const isCompositeColon = separator === ':' && COMPOSITE_COLON_KEY_PATTERN.test(keyPrefix);
  const isCompositeAssign = separator === '=' && COMPOSITE_ASSIGN_KEY_PATTERN.test(keyPrefix);
  const afterRedactedIndex = start + '[REDACTED]'.length;
  const afterRedacted = text[afterRedactedIndex];
  const openFlowForRedacted = countOpenFlowContainers(tokenPrefix);
  const isRedactedCommaTerminated =
    afterRedacted === ',' &&
    isCommaValueBoundary(
      text,
      afterRedactedIndex,
      openFlowForRedacted.braces > 0 || openFlowForRedacted.brackets > 0,
    );
  if (
    text.startsWith('[REDACTED]', start) &&
    (afterRedacted === undefined ||
      (inUrlQuery
        ? /[\s,&#)}\]<>]/u.test(afterRedacted)
        : isCompositeColon || isCompositeAssign
          ? /[\s}\]]/u.test(afterRedacted) || (isCompositeAssign && afterRedacted === ',')
          : /[\s;}\])&]/u.test(afterRedacted) || isRedactedCommaTerminated))
  ) {
    return rawStart;
  }

  const hasSpaceAfterSeparator = /\s$/u.test(keyPrefix);
  if (
    separator === ':' &&
    hasSpaceAfterSeparator &&
    /^[A-Za-z_][\w.-]*:[ \t]+\S/u.test(text.slice(start))
  ) {
    return rawStart;
  }
  const hasNoSpaceBeforeEquals = separator === '=' && !/[ \t]=(?:[\s]|\\\r?\n)*$/u.test(keyPrefix);
  if (
    hasNoSpaceBeforeEquals &&
    hasSpaceAfterSeparator &&
    /^(?:[A-Z_][A-Z0-9_]*=(?!=)|--?[A-Za-z])/u.test(text.slice(start))
  ) {
    return rawStart;
  }

  if (separator === 'flag-space' && text[start] === '-') return rawStart;
  if (separator === 'flag-eq' && (start >= text.length || /\s/u.test(text[start] ?? ''))) {
    return rawStart;
  }

  const markdownFenceLength = activeMarkdownBacktickFence(tokenPrefix);
  const inOpenFlowContainer = openFlowForRedacted.braces > 0 || openFlowForRedacted.brackets > 0;

  if (separator === ':') {
    const containerEnd = scanBalancedContainer(text, start);
    if (containerEnd > start) {
      return text.slice(start, containerEnd) !== '[REDACTED]' ? containerEnd : rawStart;
    }
    if (isQuoteStarterAt(text, start, true) || hasEscapedQuoteAt(text, start)) {
      const quotedCompoundEnd = scanShellLikeValue(text, start, {
        singleQuoteMode: 'expr',
        inOpenFlowContainer,
        stopAtColonDelimiters: true,
        markdownFenceLength,
      });
      return quotedCompoundEnd > start && text.slice(start, quotedCompoundEnd) !== '[REDACTED]'
        ? quotedCompoundEnd
        : rawStart;
    }
    if (isCompositeColon) {
      return scanCompositeColonScalarEnd(text, start, rawStart, tokenPrefix, markdownFenceLength);
    }
    return scanPlainColonScalarEnd(text, start, rawStart, tokenPrefix, markdownFenceLength);
  }

  if (separator === 'flag-space' || separator === 'flag-eq') {
    const flagEnd = scanShellLikeValue(text, start, {
      singleQuoteMode: 'posix',
      inOpenFlowContainer: false,
      stopAtColonDelimiters: false,
      markdownFenceLength,
    });
    return flagEnd > start && text.slice(start, flagEnd) !== '[REDACTED]' ? flagEnd : rawStart;
  }

  if (inUrlQuery) {
    const urlValueEnd = scanUrlParameterValue(text, start);
    return urlValueEnd > start && text.slice(start, urlValueEnd) !== '[REDACTED]'
      ? urlValueEnd
      : rawStart;
  }

  const assignEnd = scanShellLikeValue(text, start, {
    singleQuoteMode: 'expr',
    inOpenFlowContainer,
    allowSemicolon: isCompositeAssign,
    stopAtColonDelimiters: false,
    markdownFenceLength,
  });
  return assignEnd > start && text.slice(start, assignEnd) !== '[REDACTED]' ? assignEnd : rawStart;
}

function replaceConditionalCliFlags(text: string): string {
  let result = '';
  let lastIndex = 0;
  let enclosingQuote: EnclosingQuote | undefined;
  let quoteScannedTo = 0;
  CONDITIONAL_CLI_FLAG_PATTERN.lastIndex = 0;

  let match = CONDITIONAL_CLI_FLAG_PATTERN.exec(text);
  while (match !== null) {
    const leading = match[1] ?? '';
    const isShort = match[2] !== undefined;
    const flagName = isShort ? (match[2] ?? '') : (match[4] ?? '');
    const sep = isShort ? (match[3] ?? '') : (match[5] ?? '');
    const prefix = `${leading}${flagName}${sep}`;
    const valueStart = match.index + prefix.length;
    enclosingQuote = advanceEnclosingQuote(enclosingQuote, text, quoteScannedTo, valueStart);
    quoteScannedTo = valueStart;
    const enclosingEnd = resolveEnclosingContentEnd(text, enclosingQuote, valueStart);
    const boundedText =
      enclosingEnd !== undefined && enclosingEnd < text.length ? text.slice(0, enclosingEnd) : text;
    const isEquals = !isShort && sep.startsWith('=');
    const hasWhitespaceSep = sep.length > 0 && !isEquals;
    if (
      valueStart >= boundedText.length ||
      /\s/u.test(boundedText[valueStart] ?? '') ||
      (hasWhitespaceSep && boundedText[valueStart] === '-')
    ) {
      CONDITIONAL_CLI_FLAG_PATTERN.lastIndex = Math.max(valueStart, match.index + 1);
      match = CONDITIONAL_CLI_FLAG_PATTERN.exec(text);
      continue;
    }
    const lineStart =
      Math.max(
        boundedText.lastIndexOf('\n', valueStart - 1),
        boundedText.lastIndexOf('\r', valueStart - 1),
      ) + 1;
    const markdownFenceLength = activeMarkdownBacktickFence(
      boundedText.slice(lineStart, valueStart),
    );
    const valueEnd = scanShellLikeValue(boundedText, valueStart, {
      singleQuoteMode: 'posix',
      inOpenFlowContainer: false,
      stopAtColonDelimiters: false,
      markdownFenceLength,
    });
    const rawValue = boundedText.slice(valueStart, valueEnd);
    const isCookieShortFlag = isShort && flagName.endsWith('b');
    const hasCredentialShape = isCookieShortFlag
      ? rawValue.includes('=')
      : /:(?!\/\/)/u.test(rawValue);
    if (valueEnd > valueStart && rawValue !== '[REDACTED]' && hasCredentialShape) {
      result += `${text.slice(lastIndex, match.index)}${prefix}[REDACTED]`;
      lastIndex = valueEnd;
      quoteScannedTo = valueEnd;
      CONDITIONAL_CLI_FLAG_PATTERN.lastIndex = valueEnd;
    } else {
      CONDITIONAL_CLI_FLAG_PATTERN.lastIndex = Math.max(valueStart, match.index + 1);
    }
    match = CONDITIONAL_CLI_FLAG_PATTERN.exec(text);
  }

  return lastIndex === 0 ? text : `${result}${text.slice(lastIndex)}`;
}

function replaceKeyedSecrets(text: string): string {
  let result = '';
  let lastIndex = 0;
  let enclosingQuote: EnclosingQuote | undefined;
  let quoteScannedTo = 0;
  KEY_PREFIX_PATTERN.lastIndex = 0;

  let match = KEY_PREFIX_PATTERN.exec(text);
  while (match !== null) {
    const isFlag = match[2] !== undefined;
    const prefix = isFlag
      ? `${match[1] ?? ''}${match[2] ?? ''}${match[3] ?? ''}`
      : (match[4] ?? '');
    const separator: SecretSeparator = isFlag
      ? match[3]?.startsWith('=')
        ? 'flag-eq'
        : 'flag-space'
      : match[5] === ':'
        ? ':'
        : '=';
    const valueStart = match.index + prefix.length;
    enclosingQuote = advanceEnclosingQuote(enclosingQuote, text, quoteScannedTo, valueStart);
    quoteScannedTo = valueStart;
    const enclosingEnd = resolveEnclosingContentEnd(text, enclosingQuote, valueStart);
    const valueEnd = scanSecretValueEnd(
      text,
      valueStart,
      separator,
      match.index,
      prefix,
      enclosingEnd,
    );

    if (valueEnd > valueStart) {
      result += `${text.slice(lastIndex, match.index)}${prefix}[REDACTED]`;
      lastIndex = valueEnd;
      quoteScannedTo = valueEnd;
      KEY_PREFIX_PATTERN.lastIndex = valueEnd;
    } else {
      KEY_PREFIX_PATTERN.lastIndex = Math.max(valueStart, match.index + 1);
    }
    match = KEY_PREFIX_PATTERN.exec(text);
  }

  return lastIndex === 0 ? text : `${result}${text.slice(lastIndex)}`;
}

function redactYamlSecretBlocks(text: string): string {
  if (!text.includes(':')) return text;
  const lines = text.split('\n');
  const output: string[] = [];
  let index = 0;

  while (index < lines.length) {
    const rawLine = lines[index] ?? '';
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    const match = YAML_SECRET_HEADER_PATTERN.exec(line);
    if (!match) {
      output.push(rawLine);
      index += 1;
      continue;
    }

    const indent = match[1] ?? '';
    const listPrefix = match[2] ?? '';
    const keyColon = match[3] ?? '';
    const rest = (match[4] ?? '').trim();
    const strippedRest = rest.replace(/^(?:(?:&\S+|![!\w/-]*)[ \t]+)+/u, '');
    const baseIndent = indent.length + listPrefix.length;
    const isBlockScalarIndicator = /^[|>][+-0-9]*(?:[ \t]+#.*)?$/u.test(strippedRest);
    const hasUnclosedFlowOpener =
      !strippedRest.startsWith('[REDACTED]') &&
      ((strippedRest.startsWith('[') && !strippedRest.includes(']')) ||
        (strippedRest.startsWith('{') && !strippedRest.includes('}')));
    const isPlainYamlScalarStart =
      strippedRest !== '' &&
      !/^\[REDACTED\](?:$|[\s,;}\])])/u.test(strippedRest) &&
      !/^[A-Za-z_][\w.-]*:[ \t]+\S/u.test(strippedRest) &&
      !/^(?!\[REDACTED\])(?:\\*['"`[{]|\$['"({]|[<>]\()/u.test(strippedRest);
    const canHaveIndentedContinuation =
      strippedRest === '' || isBlockScalarIndicator || isPlainYamlScalarStart;
    const canRedactSingleLine =
      isBlockScalarIndicator || (isPlainYamlScalarStart && !hasUnclosedFlowOpener);

    if (canHaveIndentedContinuation) {
      let cursor = index + 1;
      let lastContentLine = -1;
      while (cursor < lines.length) {
        const candidateRaw = lines[cursor] ?? '';
        const candidate = candidateRaw.endsWith('\r') ? candidateRaw.slice(0, -1) : candidateRaw;
        if (candidate.trim() === '') {
          cursor += 1;
          continue;
        }
        const candidateIndent = leadingIndentWidth(candidate);
        const isSameIndentSequenceItem =
          listPrefix === '' &&
          (strippedRest === '' || isBlockScalarIndicator) &&
          candidateIndent === baseIndent &&
          /^[ \t]*-(?:[ \t]|$)/u.test(candidate);
        if (candidateIndent > baseIndent || isSameIndentSequenceItem) {
          lastContentLine = cursor;
          cursor += 1;
          continue;
        }
        break;
      }

      if (lastContentLine !== -1 || canRedactSingleLine) {
        const lineEnding = rawLine.endsWith('\r') ? '\r' : '';
        output.push(`${indent}${listPrefix}${keyColon}[REDACTED]${lineEnding}`);
        index = lastContentLine !== -1 ? lastContentLine + 1 : index + 1;
        continue;
      }
    }

    output.push(rawLine);
    index += 1;
  }

  return output.join('\n');
}

export function isRetroFindingType(value: unknown): value is RetroFindingType {
  return typeof value === 'string' && VALID_TYPES.has(value as RetroFindingType);
}

function detectFallbackHostFromEnv(env: Record<string, string | undefined>): RetroAgentId {
  if (Boolean(env.ANTIGRAVITY_AGENT) || Boolean(env.ANTIGRAVITY_CLI_ALIAS)) return 'antigravity';
  if (Boolean(env.OPENCODE) || Boolean(env.OPENCODE_CONFIG_DIR)) return 'opencode';
  if (Boolean(env.CURSOR_PLUGIN_ROOT) || Boolean(env.CURSOR_TRACE_ID)) return 'cursor';
  if (env.CODEX_CI !== undefined && env.CODEX_CI !== '') return 'codex';
  if (
    Boolean(env.CLAUDECODE) ||
    Boolean(env.CLAUDE_CODE_ENTRYPOINT) ||
    Boolean(env.CLAUDE_PLUGIN_ROOT) ||
    Boolean(env.CLAUDE_PROJECT_DIR)
  ) {
    return 'claude';
  }
  return 'unknown';
}

export function detectAgent(
  env: Record<string, string | undefined> = process.env,
  rawInput: unknown = {},
): RetroAgentId {
  // The adapter's declaration wins over inherited host variables. GROK_HOME only
  // names a profile directory, so it never identifies the running host.
  const declared = env.SAFEWORD_AGENT_RUNTIME as RetroAgentId | undefined;
  if (declared && declared !== 'unknown' && VALID_AGENTS.has(declared)) return declared;
  if (
    Boolean(env.GROK_PLUGIN_ROOT) ||
    env.CURSOR_PLUGIN_ROOT?.includes(`${nodePath.sep}.grok${nodePath.sep}`) === true
  ) {
    return 'grok';
  }
  const resolved = resolveRunIdentity(rawInput, { env }).runtime;
  return resolved === 'unknown' ? detectFallbackHostFromEnv(env) : resolved;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readRetroConfig(projectDirectory: string): RetroConfig {
  try {
    const raw = readFileSync(nodePath.join(projectDirectory, '.safeword', 'config.json'), 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainRecord(parsed)) return { capture: true, retro: false };
    const retroField = parsed.retro;
    const selfReportField = parsed.selfReport;
    const retro = retroField === true || (isPlainRecord(retroField) && retroField.enabled === true);
    const captureDisabled =
      (isPlainRecord(selfReportField) && selfReportField.capture === false) ||
      (isPlainRecord(retroField) && retroField.capture === false);
    return { capture: !captureDisabled, retro };
  } catch {
    return { capture: true, retro: false };
  }
}

export const readSelfReportConfig = readRetroConfig;

function canonicalPath(targetPath: string): string {
  try {
    return nodePath.resolve(process.cwd(), targetPath);
  } catch {
    return targetPath;
  }
}

function samePhysicalDirectory(left: string, right: string): boolean {
  try {
    const leftStats = statSync(left);
    const rightStats = statSync(right);
    return leftStats.dev === rightStats.dev && leftStats.ino === rightStats.ino;
  } catch {
    return canonicalPath(left) === canonicalPath(right);
  }
}

function ownsGitLedger(projectDirectory: string, toplevel: string): boolean {
  if (samePhysicalDirectory(toplevel, projectDirectory)) return true;
  const projectConfigured = existsSync(nodePath.join(projectDirectory, '.safeword'));
  const toplevelConfigured = existsSync(nodePath.join(toplevel, '.safeword'));
  return !projectConfigured && toplevelConfigured;
}

export function resolveRetrosPath(projectDirectory: string): string {
  const dotGit = nodePath.join(projectDirectory, '.git');
  const dotGitStats = lstatSync(dotGit, { throwIfNoEntry: false });
  if (
    dotGitStats?.isDirectory() &&
    !dotGitStats.isSymbolicLink() &&
    existsSync(nodePath.join(dotGit, 'HEAD'))
  ) {
    return nodePath.join(dotGit, 'safeword', 'retros.jsonl');
  }
  const result = spawnSync('git', ['rev-parse', '--show-toplevel', '--git-common-dir'], {
    cwd: projectDirectory,
    encoding: 'utf8',
    timeout: 5000,
  });
  if (result.status === 0) {
    const lines = result.stdout
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean);
    const [toplevel, common] = lines;
    if (toplevel && common && ownsGitLedger(projectDirectory, toplevel)) {
      const resolvedCommon = nodePath.isAbsolute(common)
        ? common
        : nodePath.resolve(projectDirectory, common);
      return nodePath.join(resolvedCommon, 'safeword', 'retros.jsonl');
    }
  }
  return nodePath.join(projectDirectory, '.safeword', 'retros.jsonl');
}

function shouldDeferDotenvLineToScanner(trimmedRest: string): boolean {
  if (
    trimmedRest === '' ||
    /^\[REDACTED\](?:$|[\s,;}\])])/u.test(trimmedRest) ||
    NORMALIZED_REDACTED_ENV_TAIL_PATTERN.test(trimmedRest)
  ) {
    return true;
  }
  if (/^(?!\[REDACTED\])(?:\\*['"`[{]|\$['"({]|[<>]\()/u.test(trimmedRest)) {
    return true;
  }
  const firstSpace = /[ \t]/u.exec(trimmedRest)?.index;
  if (firstSpace === undefined) {
    return !trimmedRest.startsWith('[REDACTED]') && /\$[({]|['"`]|[<>]\(/u.test(trimmedRest);
  }
  const tail = trimmedRest.slice(firstSpace);
  return INLINE_SECRET_ENV_TAIL_PATTERN.test(tail);
}

function redactDotenvSecretLines(text: string): string {
  const lines = text.split('\n');
  const output: string[] = [];
  let index = 0;

  while (index < lines.length) {
    const rawLine = lines[index] ?? '';
    const lineEnding = rawLine.endsWith('\r') ? '\r' : '';
    const line = lineEnding ? rawLine.slice(0, -1) : rawLine;
    const match = DOTENV_LINE_HEADER_PATTERN.exec(line);
    if (!match) {
      output.push(rawLine);
      index += 1;
      continue;
    }

    const prefix = match[1] ?? '';
    const rest = match[2] ?? '';
    const trimmedRest = rest.trim();
    if (shouldDeferDotenvLineToScanner(trimmedRest)) {
      output.push(rawLine);
      index += 1;
      continue;
    }

    let endIndex = index;
    while (endIndex < lines.length) {
      const currentRaw = lines[endIndex] ?? '';
      const currentClean = currentRaw.endsWith('\r') ? currentRaw.slice(0, -1) : currentRaw;
      if (!currentClean.endsWith('\\') || endIndex + 1 >= lines.length) break;
      endIndex += 1;
    }

    output.push(`${prefix}[REDACTED]${lineEnding}`);
    index = endIndex + 1;
  }

  return output.join('\n');
}

export function redactSecrets(value: string): string {
  let sanitized = value.replaceAll(URL_CREDENTIAL_PATTERN, '$1[REDACTED]@');
  for (const pattern of PEM_REDACTION_PATTERNS) {
    sanitized = sanitized.replaceAll(pattern, '[REDACTED]');
  }
  sanitized = redactYamlSecretBlocks(sanitized);
  sanitized = redactDotenvSecretLines(sanitized);
  sanitized = replaceConditionalCliFlags(sanitized);
  sanitized = replaceKeyedSecrets(sanitized);
  for (const pattern of TOKEN_REDACTION_PATTERNS) {
    sanitized = sanitized.replaceAll(pattern, '[REDACTED]');
  }
  return sanitized;
}

/** Cut at whitespace so a split credential never survives as an unrecognized fragment. */
function boundRedactionInput(value: string): string {
  if (value.length <= MAX_REDACTION_INPUT_CHARS) return value;
  const head = value.slice(0, MAX_REDACTION_INPUT_CHARS);
  const lastWhitespace = head.search(/\s\S*$/u);
  return lastWhitespace <= 0 ? '[oversized value omitted]' : head.slice(0, lastWhitespace);
}

function normalizeField(value: string, maxLength: number): string {
  return redactSecrets(boundRedactionInput(value))
    .replaceAll(/\s+/gu, ' ')
    .trim()
    .slice(0, maxLength)
    .trimEnd();
}

export function retroFingerprint(
  type: RetroFindingType,
  component: string,
  summary: string,
): string {
  const normalizedComponent = normalizeField(component || 'safeword', 80).toLowerCase();
  const normalizedSummary = normalizeField(summary, 240).toLowerCase();
  const key = `${type}|${normalizedComponent}|${normalizedSummary}`;
  return createHash('sha256').update(key).digest('hex').slice(0, 12);
}

function isSafeParentDirectory(directory: string, createIfMissing: boolean): boolean {
  const stats = lstatSync(directory, { throwIfNoEntry: false });
  if (stats === undefined) {
    if (!createIfMissing) return false;
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const created = lstatSync(directory, { throwIfNoEntry: false });
    return Boolean(created?.isDirectory() && !created.isSymbolicLink());
  }
  return stats.isDirectory() && !stats.isSymbolicLink();
}

function isSafeLedgerEntry(filePath: string): boolean {
  const stats = lstatSync(filePath, { throwIfNoEntry: false });
  if (stats === undefined) return true;
  return stats.isFile() && !stats.isSymbolicLink() && stats.nlink === 1;
}

function readExactBytes(descriptor: number, byteLength: number): Buffer | undefined {
  if (byteLength === 0) return Buffer.alloc(0);
  const buffer = Buffer.alloc(byteLength);
  let offset = 0;
  while (offset < byteLength) {
    const chunk = readSync(descriptor, buffer, offset, byteLength - offset, offset);
    if (chunk <= 0) return undefined;
    offset += chunk;
  }
  return buffer;
}

function writeAllBytes(descriptor: number, buffer: Buffer): boolean {
  let offset = 0;
  try {
    while (offset < buffer.length) {
      const written = fs.writeSync(descriptor, buffer, offset, buffer.length - offset);
      if (written <= 0) return false;
      offset += written;
    }
    return true;
  } catch {
    return false;
  }
}

function readSafeLedgerText(filePath: string): string | undefined {
  const directory = nodePath.dirname(filePath);
  if (!isSafeParentDirectory(directory, false) || !isSafeLedgerEntry(filePath)) return undefined;
  if (!existsSync(filePath)) return undefined;
  let descriptor: number | undefined;
  try {
    descriptor = openSync(filePath, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    const opened = fstatSync(descriptor);
    if (!opened.isFile() || opened.nlink !== 1) return undefined;
    return readExactBytes(descriptor, opened.size)?.toString('utf8');
  } catch {
    return undefined;
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

function mergeRetroRow(existing: RetroRecord, incoming: RetroRecord, count: number): void {
  existing.occurrences += count;
  if (incoming.firstSeen < existing.firstSeen) existing.firstSeen = incoming.firstSeen;
  if (incoming.lastSeen >= existing.lastSeen) existing.lastSeen = incoming.lastSeen;
  existing.agent = incoming.agent;
  if (incoming.evidence) existing.evidence = incoming.evidence;
  if (incoming.version) existing.version = incoming.version;
}

function parseLedgerLine(line: string): RetroRecord | undefined {
  try {
    const record = JSON.parse(line) as RetroRecord;
    if (!isRetroFindingType(record?.type) || typeof record.id !== 'string') return undefined;
    if (typeof record.component !== 'string' || typeof record.summary !== 'string') {
      return undefined;
    }
    const firstSeen = typeof record.firstSeen === 'string' ? record.firstSeen : '';
    const lastSeen = typeof record.lastSeen === 'string' ? record.lastSeen : firstSeen;
    const source: RetroSource = record.source === 'auto' ? 'auto' : 'agent';
    const agent: RetroAgentId = typeof record.agent === 'string' ? record.agent : 'unknown';
    return { ...record, firstSeen, lastSeen, source, agent };
  } catch {
    return undefined;
  }
}

function foldRetroText(content: string): RetroRecord[] {
  const folded = new Map<string, RetroRecord>();
  for (const line of content.split('\n')) {
    if (line.trim().length === 0) continue;
    const record = parseLedgerLine(line);
    if (!record) continue;
    const count =
      typeof record.occurrences === 'number' &&
      Number.isInteger(record.occurrences) &&
      record.occurrences >= 1
        ? record.occurrences
        : 1;
    const existing = folded.get(record.id);
    if (existing) {
      mergeRetroRow(existing, record, count);
    } else {
      folded.set(record.id, { ...record, occurrences: count });
    }
  }
  return [...folded.values()];
}

/** One row per finding. Lines this version cannot parse are kept verbatim. */
function compactRetroText(content: string): string {
  const unparsed = content
    .split('\n')
    .filter(line => line.trim().length > 0 && parseLedgerLine(line) === undefined);
  const rows = foldRetroText(content).map(row => JSON.stringify(row));
  return `${[...unparsed, ...rows].join('\n')}\n`;
}

function readRetroRecordsFromPath(filePath: string): RetroRecord[] {
  const content = readSafeLedgerText(filePath);
  if (content === undefined) return [];
  return foldRetroText(content);
}

export function readRetroRecords(projectDirectory: string): RetroRecord[] {
  return readRetroRecordsFromPath(resolveRetrosPath(projectDirectory));
}

export const readReports = readRetroRecords;

const LOCK_WAIT_BUFFER = new Int32Array(new SharedArrayBuffer(4));
const LOCK_ACQUIRE_TIMEOUT_MS = 4000;
const STALE_LOCK_CHECK_MS = 250;

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException)?.code === 'EPERM';
  }
}

const OWNER_TOKEN_PATTERN = /^owner-(\d+)-/u;

function parseOwnerTokenPid(entryName: string): number | undefined {
  const match = OWNER_TOKEN_PATTERN.exec(entryName);
  if (!match?.[1]) return undefined;
  const pid = Number(match[1]);
  return Number.isInteger(pid) && pid > 0 ? pid : undefined;
}

function cleanupLockDirectory(directoryPath: string, tokenName: string): void {
  try {
    unlinkSync(nodePath.join(directoryPath, tokenName));
  } catch {
    // Token was already removed.
  }
  try {
    rmdirSync(directoryPath);
  } catch {
    // Non-empty (already replaced by a new live owner) or already removed.
  }
}

function tryBreakStaleLedgerLock(lockPath: string): boolean {
  const stats = lstatSync(lockPath, { throwIfNoEntry: false });
  if (stats === undefined) return true;
  if (stats.isSymbolicLink() || !stats.isDirectory()) return false;

  let entries: string[];
  try {
    entries = readdirSync(lockPath);
  } catch (error) {
    return (error as NodeJS.ErrnoException)?.code === 'ENOENT';
  }

  const now = Date.now();
  if (entries.length === 0) {
    if (now - stats.mtimeMs >= STALE_LOCK_CHECK_MS) {
      try {
        rmdirSync(lockPath);
      } catch {
        // Another contender already replaced or removed the empty directory.
      }
    }
    return true;
  }

  let removedDeadToken = false;
  for (const entryName of entries) {
    const pid = parseOwnerTokenPid(entryName);
    if (pid === undefined) return false;
    const entryPath = nodePath.join(lockPath, entryName);
    const entryStats = lstatSync(entryPath, { throwIfNoEntry: false });
    if (entryStats === undefined) continue;
    if (entryStats.isSymbolicLink() || !entryStats.isFile()) return false;
    if (now - entryStats.mtimeMs < STALE_LOCK_CHECK_MS) continue;
    if (!isProcessAlive(pid)) {
      try {
        unlinkSync(entryPath);
        removedDeadToken = true;
      } catch {
        // Another reclaimer already removed this exact dead owner token.
      }
    }
  }

  if (removedDeadToken) {
    try {
      rmdirSync(lockPath);
    } catch {
      // Non-empty (a live contender already published its replacement lock) or already removed.
    }
  }
  return true;
}

function createStagedLockDirectory(
  parentDirectory: string,
): { stagingPath: string; tokenName: string } | undefined {
  const suffix = `${String(process.pid)}-${randomUUID()}`;
  const stagingPath = nodePath.join(parentDirectory, `.retros-lock-stage-${suffix}`);
  const tokenName = `owner-${suffix}`;
  let tokenFd: number | undefined;
  try {
    mkdirSync(stagingPath, { mode: 0o700 });
    const dirStats = lstatSync(stagingPath, { throwIfNoEntry: false });
    if (!dirStats?.isDirectory() || dirStats.isSymbolicLink()) return undefined;
    tokenFd = openSync(
      nodePath.join(stagingPath, tokenName),
      fsConstants.O_CREAT |
        fsConstants.O_EXCL |
        fsConstants.O_WRONLY |
        (fsConstants.O_NOFOLLOW ?? 0),
      0o600,
    );
    if (!writeAllBytes(tokenFd, Buffer.from(`${String(process.pid)}\n`, 'utf8'))) {
      cleanupLockDirectory(stagingPath, tokenName);
      return undefined;
    }
    return { stagingPath, tokenName };
  } catch {
    cleanupLockDirectory(stagingPath, tokenName);
    return undefined;
  } finally {
    if (tokenFd !== undefined) closeSync(tokenFd);
  }
}

function withRetroLedgerLock<T>(
  filePath: string,
  createDirectory: boolean,
  action: () => T,
): T | undefined {
  const directory = nodePath.dirname(filePath);
  if (!isSafeParentDirectory(directory, createDirectory)) return undefined;
  const staged = createStagedLockDirectory(directory);
  if (!staged) return undefined;

  const lockPath = `${filePath}.lock`;
  const deadline = Date.now() + LOCK_ACQUIRE_TIMEOUT_MS;
  let acquired = false;

  try {
    while (!acquired) {
      try {
        const existing = lstatSync(lockPath, { throwIfNoEntry: false });
        if (existing !== undefined && (existing.isSymbolicLink() || !existing.isDirectory())) {
          return undefined;
        }
        renameSync(staged.stagingPath, lockPath);
        acquired = true;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException)?.code;
        if (code !== 'EEXIST' && code !== 'ENOTEMPTY' && code !== 'EBUSY') {
          return undefined;
        }
        if (!tryBreakStaleLedgerLock(lockPath) || Date.now() >= deadline) {
          return undefined;
        }
        Atomics.wait(LOCK_WAIT_BUFFER, 0, 0, 2);
      }
    }
    return action();
  } finally {
    if (acquired) {
      cleanupLockDirectory(lockPath, staged.tokenName);
    } else {
      cleanupLockDirectory(staged.stagingPath, staged.tokenName);
    }
  }
}

export const withExclusivePathLock = withRetroLedgerLock;

/**
 * Replace a full ledger with its folded rows plus the new event. The caller holds the
 * lock; the rename keeps unlocked readers on either the old or the new complete file.
 */
function compactLedgerWithEvent(
  filePath: string,
  original: string,
  payload: string,
  eventId: string,
): RetroRecord | undefined {
  const compacted = compactRetroText(`${original}\n${payload}`);
  const buffer = Buffer.from(compacted, 'utf8');
  if (buffer.length > MAX_RETRO_LEDGER_BYTES) return undefined;
  const temporaryPath = `${filePath}.compact-${String(process.pid)}-${randomUUID()}`;
  let descriptor: number | undefined;
  try {
    descriptor = openSync(
      temporaryPath,
      fsConstants.O_CREAT |
        fsConstants.O_EXCL |
        fsConstants.O_WRONLY |
        (fsConstants.O_NOFOLLOW ?? 0),
      0o600,
    );
    if (!writeAllBytes(descriptor, buffer)) return undefined;
    renameSync(temporaryPath, filePath);
    return foldRetroText(compacted).find(row => row.id === eventId);
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
    try {
      unlinkSync(temporaryPath);
    } catch {
      // Already renamed into place, or never created.
    }
  }
}

function appendAndVerifyRetroEvent(filePath: string, event: RetroRecord): RetroRecord | undefined {
  const payload = `${JSON.stringify(event)}\n`;
  if (Buffer.byteLength(payload, 'utf8') > MAX_RETRO_LEDGER_BYTES) return undefined;

  return withRetroLedgerLock(filePath, true, () => {
    if (!isSafeLedgerEntry(filePath)) return undefined;
    let descriptor: number | undefined;
    try {
      descriptor = fs.openSync(
        filePath,
        fsConstants.O_RDWR |
          fsConstants.O_CREAT |
          fsConstants.O_APPEND |
          (fsConstants.O_NOFOLLOW ?? 0),
        0o600,
      );
      const opened = fstatSync(descriptor);
      if (!opened.isFile() || opened.nlink !== 1) {
        return undefined;
      }
      const originalBytes = readExactBytes(descriptor, opened.size);
      if (!originalBytes) return undefined;
      const beforeCount =
        foldRetroText(originalBytes.toString('utf8')).find(row => row.id === event.id)
          ?.occurrences ?? 0;
      const needsLeadingNewline =
        originalBytes.length > 0 && originalBytes[originalBytes.length - 1] !== 0x0a;
      const framedBuffer = Buffer.from(needsLeadingNewline ? `\n${payload}` : payload, 'utf8');
      if (originalBytes.length + framedBuffer.length > MAX_RETRO_LEDGER_BYTES) {
        return compactLedgerWithEvent(filePath, originalBytes.toString('utf8'), payload, event.id);
      }
      if (!writeAllBytes(descriptor, framedBuffer)) {
        try {
          ftruncateSync(descriptor, originalBytes.length);
        } catch {
          // Best-effort rollback of partial trailing bytes.
        }
        return undefined;
      }
      const updatedBytes = readExactBytes(descriptor, originalBytes.length + framedBuffer.length);
      const stored = updatedBytes
        ? foldRetroText(updatedBytes.toString('utf8')).find(row => row.id === event.id)
        : undefined;
      if (stored?.occurrences !== beforeCount + 1) {
        try {
          ftruncateSync(descriptor, originalBytes.length);
        } catch {
          // Best-effort rollback when verified readback does not match.
        }
        return undefined;
      }
      return stored;
    } catch {
      return undefined;
    } finally {
      if (descriptor !== undefined) closeSync(descriptor);
    }
  });
}

function sanitizeVersionField(candidate: unknown): string | undefined {
  if (typeof candidate !== 'string') return undefined;
  const trimmed = candidate.trim();
  if (trimmed.length === 0 || trimmed.length > 64) return undefined;
  if (!SAFE_SEMVER_PATTERN.test(trimmed)) return undefined;
  if (redactSecrets(trimmed) !== trimmed) return undefined;
  return trimmed;
}

function resolveCurrentVersion(
  projectDirectory: string,
  explicitVersion: string | undefined,
): string | undefined {
  const candidates = [
    explicitVersion,
    runningPluginVersion(),
    pinnedSafewordVersion(projectDirectory),
    packageSafewordVersion(projectDirectory),
  ];
  for (const candidate of candidates) {
    const valid = sanitizeVersionField(candidate);
    if (valid !== undefined) return valid;
  }
  return undefined;
}

export function recordRetroEntry(
  projectDirectory: string,
  entry: {
    source: RetroSource;
    type: RetroFindingType;
    component: string;
    summary: string;
    evidence?: string;
    agent?: RetroAgentId;
    version?: string;
  },
): RetroRecord | undefined {
  try {
    if (!isRetroFindingType(entry.type)) return undefined;
    const source: RetroSource = entry.source === 'auto' ? 'auto' : 'agent';
    if (source === 'auto' && !readRetroConfig(projectDirectory).capture) return undefined;
    const component = normalizeField(entry.component || 'safeword', 80);
    const summary = normalizeField(entry.summary, 240);
    if (!summary) return undefined;
    const evidence = entry.evidence ? normalizeField(entry.evidence, 400) : undefined;
    const id = retroFingerprint(entry.type, component, summary);
    const now = new Date().toISOString();
    const agent =
      entry.agent !== undefined && VALID_AGENTS.has(entry.agent) ? entry.agent : detectAgent();
    const version = resolveCurrentVersion(projectDirectory, entry.version);
    const event: RetroRecord = {
      id,
      firstSeen: now,
      lastSeen: now,
      occurrences: 1,
      source,
      type: entry.type,
      agent,
      component,
      summary,
      ...(evidence && { evidence }),
      ...(version && { version }),
    };
    const filePath = resolveRetrosPath(projectDirectory);
    return appendAndVerifyRetroEvent(filePath, event);
  } catch {
    return undefined;
  }
}

export type ClearRetroOutcome = 'cleared' | 'absent' | 'failed';

export function clearRetroLedger(projectDirectory: string): ClearRetroOutcome {
  const filePath = resolveRetrosPath(projectDirectory);
  const directory = nodePath.dirname(filePath);
  const directoryStats = lstatSync(directory, { throwIfNoEntry: false });
  if (directoryStats === undefined) return 'absent';
  if (!directoryStats.isDirectory() || directoryStats.isSymbolicLink()) return 'failed';

  return (
    withRetroLedgerLock<ClearRetroOutcome>(filePath, false, () => {
      const stats = lstatSync(filePath, { throwIfNoEntry: false });
      if (stats === undefined) return 'absent';
      if (!isSafeLedgerEntry(filePath)) return 'failed';
      try {
        unlinkSync(filePath);
        return 'cleared';
      } catch (error) {
        return (error as NodeJS.ErrnoException)?.code === 'ENOENT' ? 'absent' : 'failed';
      }
    }) ?? 'failed'
  );
}

export function clearRetroRecords(projectDirectory: string): boolean {
  return clearRetroLedger(projectDirectory) === 'cleared';
}

export function sanitizeInternalStack(stack: string | undefined): string | undefined {
  if (!stack) return undefined;
  const frames = stack
    .split('\n')
    .slice(1)
    .map(line => line.trim().replaceAll('\\', '/'))
    .filter(line =>
      /(?:\/\.safeword\/|\/templates\/hooks\/|\/packages\/cli\/|\/runtime\/|\/safeword\/dist\/)/u.test(
        line,
      ),
    )
    .slice(0, 3)
    .map(line =>
      redactSecrets(
        line.replace(
          /^.*?(?=(?:\.safeword|templates\/hooks|packages\/cli|runtime|safeword\/dist)\/)/u,
          '',
        ),
      ),
    );
  return frames.length > 0 ? frames.join(' <- ') : undefined;
}

export const CRASH_CAPTURE_ACK_ENV = 'SAFEWORD_CRASH_CAPTURE_ACK_TOKEN';

export function formatCrashCaptureAck(token: string): string {
  return `[safeword-crash-captured:${token}]`;
}

export function formatPolicyDenialAck(token: string): string {
  return `[safeword-policy-denied:${token}]`;
}

export function installCrashCapture(
  source: string,
  initialProjectDirectory?: string,
  runtime?: RetroAgentId,
  exitCode = 0,
): {
  setProject(directory: string): void;
  capture(reason: unknown): void;
  readonly ackToken: string | undefined;
} {
  const ackToken = process.env[CRASH_CAPTURE_ACK_ENV];
  if (ackToken !== undefined) {
    delete process.env[CRASH_CAPTURE_ACK_ENV];
  }
  let hasExplicitProject = initialProjectDirectory !== undefined;
  let projectDirectory = initialProjectDirectory ?? process.env.CLAUDE_PROJECT_DIR;
  const captureWithReceipt = (reason: unknown): boolean => {
    const target = projectDirectory ?? process.cwd();
    if (hasExplicitProject || existsSync(nodePath.join(target, '.safeword'))) {
      const thrown = reason instanceof Error ? reason : new Error(String(reason));
      const agent = runtime ?? detectAgent();
      const recorded = recordRetroEntry(target, {
        source: 'auto',
        type: 'bug',
        component: source,
        summary: `Uncaught ${thrown.name || 'Error'} in ${source}`,
        evidence: sanitizeInternalStack(thrown.stack),
        agent,
      });
      return recorded !== undefined;
    }
    return false;
  };
  const capture = (reason: unknown): void => {
    captureWithReceipt(reason);
  };
  const onFatal = (reason: unknown): void => {
    const recorded = captureWithReceipt(reason);
    if (recorded && ackToken) {
      process.stderr.write(`${formatCrashCaptureAck(ackToken)}\n`);
    }
    if (exitCode !== 0) {
      const detail = reason instanceof Error ? reason.message : String(reason);
      process.stderr.write(`Safeword ${source} failed: ${detail}\n`);
    }
    process.exit(exitCode);
  };
  process.on('uncaughtException', onFatal);
  process.on('unhandledRejection', onFatal);
  return {
    setProject(directory: string): void {
      hasExplicitProject = true;
      projectDirectory = directory;
    },
    capture,
    ackToken,
  };
}

export function captureGateEscalation(
  projectDirectory: string,
  _sessionId: string | undefined,
  pattern: string,
): void {
  recordRetroEntry(projectDirectory, {
    source: 'auto',
    type: 'rough-edge',
    component: 'quality-gate',
    summary: `Repeated gate block in one session: ${pattern}`,
  });
}

export function captureSkipOverride(
  projectDirectory: string,
  component: string,
  reason: string,
): void {
  if (!existsSync(nodePath.join(projectDirectory, '.safeword'))) return;
  recordRetroEntry(projectDirectory, {
    source: 'auto',
    type: 'rough-edge',
    component,
    summary: `Used skip override on ${component}`,
    evidence: `skip: ${reason}`,
  });
}

export function extractRedactedCrashEvidence(rawDetail: string): string | undefined {
  return redactSecrets(boundRedactionInput(rawDetail))
    .split(/\r?\n/u)
    .find(line => line.trim().length > 0);
}

export function finalizeSpawnedChildHookCapture(options: {
  hookPath: string;
  projectDirectory: string;
  childAckToken: string;
  outerAckToken?: string;
  agent: RetroAgentId;
  rawStderr: string;
  status: number | undefined;
  error: Error | undefined;
}): { stderr: string; handledCrash: boolean } {
  const {
    hookPath,
    projectDirectory,
    childAckToken,
    outerAckToken,
    agent,
    rawStderr,
    status,
    error,
  } = options;
  const childCrashMarker = formatCrashCaptureAck(childAckToken);
  const childPolicyMarker = formatPolicyDenialAck(childAckToken);
  const childRecorded = rawStderr.includes(childCrashMarker);
  const policyDenied = rawStderr.includes(childPolicyMarker) || status === 3 || status === 4;
  const cleanedStderr = rawStderr
    .replaceAll(`${childCrashMarker}\n`, '')
    .replaceAll(childCrashMarker, '')
    .replaceAll(`${childPolicyMarker}\n`, '')
    .replaceAll(childPolicyMarker, '');

  let handledCrash = childRecorded;
  if ((error !== undefined || (status ?? 0) !== 0) && !childRecorded && !policyDenied) {
    if (
      existsSync(nodePath.join(projectDirectory, '.safeword')) &&
      readRetroConfig(projectDirectory).capture
    ) {
      const parentDirectory = nodePath.basename(nodePath.dirname(hookPath));
      const stem = nodePath.basename(hookPath, nodePath.extname(hookPath));
      const component =
        parentDirectory === 'codex' || parentDirectory === 'grok'
          ? `${parentDirectory}-${stem}`
          : stem;
      const rawDetail =
        cleanedStderr.trim() || error?.message || `exit ${String(status ?? 'signal')}`;
      recordRetroEntry(projectDirectory, {
        source: 'auto',
        type: 'bug',
        component,
        summary: `Uncaught startup failure in ${component}`,
        evidence: extractRedactedCrashEvidence(rawDetail),
        agent,
      });
    }
    handledCrash = true;
  }

  const needsTrailingNewline = cleanedStderr !== '' && !cleanedStderr.endsWith('\n');
  const stderrWithOuterAck =
    handledCrash && outerAckToken
      ? `${cleanedStderr}${needsTrailingNewline ? '\n' : ''}${formatCrashCaptureAck(outerAckToken)}\n`
      : cleanedStderr;
  return { stderr: stderrWithOuterAck, handledCrash };
}

export function buildRetroFrictionNudge(projectDirectory: string): string | undefined {
  if (!readRetroConfig(projectDirectory).retro) return undefined;
  return 'Safeword retro (opt-in): after helping the user, if this turn exposed a Safeword bug, rough-edge, or gap, record it once via `safeword retro record --type <bug|rough-edge|gap> --component <name> --summary "<1 line>" --evidence "<quote or command>"`.';
}
