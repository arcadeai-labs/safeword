#!/usr/bin/env bun
// Safeword: Cursor / Grok Desktop IDE adapter for stop hook
// Checks done-gate completion evidence, architecture-review gate, and optional
// stopQualityReview follow-up after file edits.

import { existsSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
import nodePath from 'node:path';

import { architectureDocumentNudgeForProject } from '../lib/architecture-document-nudge.ts';
import { architectureReviewReason } from '../lib/architecture-review-gate.ts';
import { cursorEditedMarkerPath } from '../lib/cursor-state.ts';
import { evaluateSessionDoneEvidence } from '../lib/done-gate.ts';
import { QUALITY_REVIEW_MESSAGE } from '../lib/quality.ts';
import { readSessionActiveTicket } from '../lib/quality-state.ts';
import { isStopQualityReviewEnabled } from '../lib/review-ledger.ts';
import { resolveRunIdentity } from '../lib/run-identity.ts';
import { installCrashCapture } from '../lib/self-report.ts';

installCrashCapture('cursor-stop', undefined, 'cursor');

interface CursorInput {
  workspace_roots?: string[];
  conversation_id?: string;
  generation_id?: string;
  status?: string;
  transcript_path?: string;
  loop_count?: number;
}

interface StopOutput {
  followup_message?: string;
}

function isAutomatedEvidenceRun(
  workspace: string,
  runIdentity: ReturnType<typeof resolveRunIdentity>,
): boolean {
  const phase = readSessionActiveTicket(workspace, runIdentity)?.phase;
  return phase === 'implement' || phase === 'verify';
}

function architectureNudgeForDonePhase(
  workspace: string,
  runIdentity: ReturnType<typeof resolveRunIdentity>,
): string | null {
  const ticketInfo = readSessionActiveTicket(workspace, runIdentity);
  if (!ticketInfo) return null;
  if (ticketInfo.status !== 'in_progress' || ticketInfo.phase !== 'done') return null;
  return architectureDocumentNudgeForProject(workspace);
}

let input: CursorInput;
try {
  input = await Bun.stdin.json();
} catch {
  console.log('{}');
  process.exit(0);
}

const workspace = input.workspace_roots?.[0];
if (workspace) {
  process.chdir(workspace);
}

if (!existsSync('.safeword')) {
  console.log('{}');
  process.exit(0);
}

if (input.status !== 'completed') {
  console.log('{}');
  process.exit(0);
}

const runIdentity = resolveRunIdentity(input, { runtime: 'cursor' });
const completion = evaluateSessionDoneEvidence(process.cwd(), runIdentity);
if (completion && !completion.verdict.ok) {
  const followup = [
    completion.verdict.reason ?? 'Done evidence could not be verified.',
    architectureNudgeForDonePhase(process.cwd(), runIdentity),
  ]
    .filter(Boolean)
    .join('\n\n');
  console.log(JSON.stringify({ followup_message: followup } satisfies StopOutput));
  process.exit(0);
}

if ((input.loop_count ?? 0) === 0 && runIdentity.sessionKey !== null) {
  const ticket = readSessionActiveTicket(process.cwd(), runIdentity);
  const reason = ticket ? architectureReviewReason(process.cwd(), ticket) : undefined;
  if (reason) {
    console.log(JSON.stringify({ followup_message: reason } satisfies StopOutput));
    process.exit(0);
  }
}

const markerFile = cursorEditedMarkerPath(input);
const hasSessionEdit = await Bun.file(markerFile).exists();

if (hasSessionEdit) {
  await unlink(markerFile).catch(error => {
    if (process.env.DEBUG) console.error('[cursor/stop] marker cleanup failed:', error);
  });

  const architectureNudge = architectureNudgeForDonePhase(process.cwd(), runIdentity);
  if (isAutomatedEvidenceRun(process.cwd(), runIdentity) && architectureNudge === null) {
    console.log('{}');
    process.exit(0);
  }

  const cursorStopReviewOn = isStopQualityReviewEnabled(
    await Bun.file(nodePath.join(process.cwd(), '.safeword', 'config.json'))
      .text()
      .catch(() => undefined),
  );
  if (!cursorStopReviewOn && architectureNudge === null) {
    console.log('{}');
    process.exit(0);
  }

  const followupMessage = [architectureNudge, cursorStopReviewOn ? QUALITY_REVIEW_MESSAGE : null]
    .filter(Boolean)
    .join('\n\n');
  console.log(JSON.stringify({ followup_message: followupMessage } satisfies StopOutput));
} else {
  console.log('{}');
}
