#!/usr/bin/env bun
// Safeword: Cursor / Grok Desktop IDE adapter for stop hook
// Checks done-gate completion evidence, architecture-review gate, and
// implement-phase incremental typecheck advice once per marked edit.

import { existsSync } from 'node:fs';
import { unlink } from 'node:fs/promises';

import { architectureDocumentNudgeForProject } from '../lib/architecture-document-nudge.ts';
import { architectureReviewReason } from '../lib/architecture-review-gate.ts';
import { cursorEditedMarkerReadPath } from '../lib/cursor-state.ts';
import { evaluateSessionDoneEvidence } from '../lib/done-gate.ts';
import {
  readSessionActiveTicket,
  readSessionState,
  recordFailure,
  rememberTypecheckFailures,
} from '../lib/quality-state.ts';
import { cursorPluginRuntime, resolveRunIdentity } from '../lib/run-identity.ts';
import { installCrashCapture } from '../lib/self-report.ts';
import { changedFilesSinceHead, evaluateImplementStopTypecheck } from '../lib/typecheck-gate.ts';

const crashCapture = installCrashCapture('cursor-stop', undefined, cursorPluginRuntime());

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
crashCapture.setProject(process.cwd());

if (input.status !== 'completed') {
  console.log('{}');
  process.exit(0);
}

// Completion evidence outranks optional nudges. The
// host enforces the loop_limit from the canonical hook declaration; emitting a
// follow-up requests continuation and does not claim an unlimited Stop block.
const runIdentity = resolveRunIdentity(input, { runtime: cursorPluginRuntime() });
const completion = evaluateSessionDoneEvidence(process.cwd(), runIdentity);
if (completion && !completion.verdict.ok) {
  recordFailure(process.cwd(), runIdentity, 'done-gate-tests-failed');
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

const markerFile = cursorEditedMarkerReadPath(input);
const hasSessionEdit = await Bun.file(markerFile).exists();

if (hasSessionEdit) {
  await unlink(markerFile).catch(error => {
    if (process.env.DEBUG) console.error('[grok/stop] marker cleanup failed:', error);
  });

  const phase =
    runIdentity.sessionKey === null
      ? undefined
      : readSessionActiveTicket(process.cwd(), runIdentity)?.phase;
  const previousFailures =
    runIdentity.sessionKey === null
      ? undefined
      : readSessionState(process.cwd(), runIdentity)?.lastTypecheckFailures;
  const typecheckAdvice = evaluateImplementStopTypecheck({
    projectDirectory: process.cwd(),
    changedFiles: changedFilesSinceHead(process.cwd()),
    phase,
    previousFailures,
  });
  rememberTypecheckFailures(
    process.cwd(),
    runIdentity,
    previousFailures,
    typecheckAdvice.failureKeys,
  );
  if (typecheckAdvice.advice !== null) {
    console.log(
      JSON.stringify({
        followup_message: `TypeScript errors reported by the configs covering your changes — advisory, not a block (fix now, or stop and address later). Some may sit in files you did not touch. The done gate still requires a clean typecheck.\n\n${typecheckAdvice.advice}`,
      } satisfies StopOutput),
    );
    process.exit(0);
  }

  const architectureNudge = architectureNudgeForDonePhase(process.cwd(), runIdentity);
  if (isAutomatedEvidenceRun(process.cwd(), runIdentity) && architectureNudge === null) {
    console.log('{}');
    process.exit(0);
  }

  if (architectureNudge === null) {
    console.log('{}');
    process.exit(0);
  }

  console.log(JSON.stringify({ followup_message: architectureNudge } satisfies StopOutput));
} else {
  console.log('{}');
}
