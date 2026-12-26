/**
 * Shared temp-repo fixture helpers for the boundary/anchor acceptance step
 * files (HGYGND quality-review follow-through): git shell-outs, file writing,
 * the audit-record location and reader, and the shape-valid impl-plan the
 * implement anchor points at — one copy behind both step files, no drift.
 */

import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

export function git(dir: string, command: string): string {
  return execSync(`git ${command}`, { cwd: dir, stdio: 'pipe', encoding: 'utf8' });
}

export function writeFileAt(dir: string, relative: string, content: string): void {
  const full = nodePath.join(dir, relative);
  mkdirSync(nodePath.dirname(full), { recursive: true });
  writeFileSync(full, content);
}

/** A minimal impl-plan.md that passes parseImplPlan — the implement anchor's artifact. */
export function implPlanContent(): string {
  return [
    '# Impl Plan: fixture',
    '',
    '**Status:** planned',
    '',
    '## Approach',
    '',
    'Do the fixture work.',
    '',
    '## Decisions',
    '',
    'skip: fixture',
    '',
    '## Arch alignment',
    '',
    'skip: fixture',
    '',
    '## Known deviations',
    '',
    'skip: fixture',
    '',
    '## Assessment triggers',
    '',
    'skip: fixture',
    '',
  ].join('\n');
}
