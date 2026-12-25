import { createHash } from 'node:crypto';
import path from 'node:path';

import { resolveCommitSha } from '../../templates/hooks/lib/ledger-git.js';
import {
  type CheckboxAnnotation,
  classifyAnnotation,
  isValidSha,
  isValidSkipReason,
  parseCheckboxAnnotation,
} from '../../templates/hooks/lib/parse-annotation.js';
import { computeSkipMask, parseHeading } from '../utils/markdown-sections.js';

// Preserve previously checked rows even when scenarios have different starting states.
export function recordedRows(content: string): number[] {
  return content
    .split('\n')
    .flatMap((line, index) => (parseCheckboxAnnotation(line.trimEnd())?.checked ? [index] : []));
}

// test-definitions-feature.md puts this sentence above the cleanup row.
const CLEANUP_GUIDANCE =
  'At implement-exit, record the cross-scenario refactor commit or `skip: <reason>` when the feature has two or more R/G/R loops.';

// TDD.md has the author add this section once the scenarios are finished. Only its open row, with
// or without the template's sentence, may follow the heading. The template's divider may come
// before it. Everything above that still has to match the reviewed ledger.
function withoutAddedCleanup(ledger: string): string[] {
  const lines = ledger.split('\n');
  const skipped = computeSkipMask(lines);
  const start = lines.findLastIndex(
    (line, index) =>
      !skipped.at(index) && parseHeading(line)?.text === 'Feature-level cross-scenario refactor',
  );
  const added = lines.slice(start + 1).filter(line => line.trim() !== CLEANUP_GUIDANCE);
  if (start === -1 || added.join('\n').trim() !== '- [ ] cross-scenario') return [];
  const above = lines.slice(0, start);
  const divider = above.findLastIndex(line => line.trim() !== '');
  const starts = above[divider]?.trim() === '---' ? [start, divider] : [start];
  return starts.flatMap(end => {
    // The author may have added up to two line breaks before the section. Keep any others, which
    // were there when the ledger was reviewed.
    const reviewed = `${lines.slice(0, end).join('\n')}\n`;
    const oneFewer = reviewed.replace(/\r?\n$/u, '');
    return [reviewed, oneFewer, oneFewer.replace(/\r?\n$/u, '')];
  });
}

// Cleanup can be skipped with a reason. RED and GREEN progress needs a commit.
function isRecordedProgress(cwd: string, { step, annotation }: CheckboxAnnotation): boolean {
  const kind = classifyAnnotation(annotation);
  if (kind.kind === 'skip')
    return (step === 'REFACTOR' || step === 'cross-scenario') && isValidSkipReason(kind.reason);
  return isValidSha(annotation) && resolveCommitSha(cwd, annotation) !== undefined;
}

// Reconstruct a candidate for comparison with an existing signed review only.
// Dispatch, execution attestations and the actual ledger keep their original bytes.
export function beforeTestProgress(
  cwd: string,
  content: string,
  keepRed = false,
  recorded: readonly number[] = [],
): string {
  const lines = content.split('\n');
  const skipped = computeSkipMask(lines);
  const prior = new Set(recorded);
  const progressSteps = keepRed ? ['GREEN', 'REFACTOR'] : ['RED', 'GREEN', 'REFACTOR'];
  let inScenario = false;
  return lines
    .map((line, index) => {
      if (skipped.at(index) || prior.has(index)) return line;
      const heading = parseHeading(line);
      if (heading) inScenario = /^Scenario(?: Outline)?: /u.test(heading.text);
      const row = parseCheckboxAnnotation(line.trimEnd());
      if (!row?.checked) return line;
      if (row.step !== 'cross-scenario' && !(inScenario && progressSteps.includes(row.step)))
        return line;
      if (!isRecordedProgress(cwd, row)) return line;
      return line.replace(/\[x\] (RED|GREEN|REFACTOR|cross-scenario) .+/iu, '[ ] $1');
    })
    .join('\n');
}

// A named RED can duplicate the command on the line immediately above its
// checkbox. Only reconstruct that form from proof text that is still present.
// Callers compare the candidate against the entire original signed input.
function withNamedRedCommands(original: string, before: string): string {
  const current = original.split('\n');
  const lines = before.split('\n');
  return lines
    .map((line, index) => {
      if (current[index] === line || !/^- \[ \] RED\r?$/u.test(line)) return line;
      const command = /^- Named RED: `([^`]+)`/u.exec(lines[index - 1] ?? '')?.[1];
      return command ? line.replace('RED', () => `RED — ${command}`) : line;
    })
    .join('\n');
}

// What the ledger may have said when it was reviewed, before the progress recorded since.
export function reviewedLedgerCandidates(
  cwd: string,
  content: string,
  keepRed: boolean,
  recorded: readonly number[] | undefined,
): string[] {
  const before = beforeTestProgress(cwd, content, keepRed, recorded);
  const ledgers = new Set([before, withNamedRedCommands(content, before)]);
  return [...ledgers].flatMap(ledger => [ledger, ...withoutAddedCleanup(ledger)]);
}

// Only the accepted ticket's own test definitions can contain progress rows.
export function acceptedLedger(
  cwd: string,
  ticket: string,
  file: string,
  content: string,
  { digest, recordedRows: recorded }: { digest: string; recordedRows?: readonly number[] },
): string | undefined {
  if (!digest || file !== path.join(path.dirname(ticket), 'test-definitions.md')) return;
  const modes = recorded === undefined ? [false, true] : [false];
  for (const keepRed of modes) {
    const reviewed = reviewedLedgerCandidates(cwd, content, keepRed, recorded).find(
      candidate => createHash('sha256').update(candidate).digest('hex') === digest,
    );
    if (reviewed !== undefined) return reviewed;
  }
  return undefined;
}
