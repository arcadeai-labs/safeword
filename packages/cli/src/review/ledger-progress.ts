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

function hasProgressEvidence(cwd: string, { step, annotation }: CheckboxAnnotation): boolean {
  const proof = classifyAnnotation(annotation);
  if (proof.kind === 'skip') {
    // An assessment can conclude no refactor is needed. It cannot replace test evidence.
    return (step === 'REFACTOR' || step === 'cross-scenario') && isValidSkipReason(proof.reason);
  }
  return isValidSha(annotation) && Boolean(resolveCommitSha(cwd, annotation));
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
      // The whole-feature refactor has its own row outside the scenario headings.
      if (row.step !== 'cross-scenario' && (!inScenario || !progressSteps.includes(row.step)))
        return line;
      if (!hasProgressEvidence(cwd, row)) return line;
      return line.replace(/\[x\] (\S+) .+(?=\r?$)/iu, '[ ] $1');
    })
    .join('\n');
}

// A named RED can duplicate the command on the line immediately above its
// checkbox. Only reconstruct that form from proof text that is still present.
// Callers compare the candidate against the entire original signed input.
export function withNamedRedCommands(original: string, before: string): string {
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
    const before = beforeTestProgress(cwd, content, keepRed, recorded);
    if (createHash('sha256').update(before).digest('hex') === digest) return before;
    const named = withNamedRedCommands(content, before);
    if (createHash('sha256').update(named).digest('hex') === digest) return named;
  }
  return undefined;
}
