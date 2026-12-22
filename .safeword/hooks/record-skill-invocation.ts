#!/usr/bin/env bun

import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';
import process from 'node:process';

import {
  readFreshCodexRunIdentity,
  readFreshCursorRunIdentity,
} from './lib/cursor-run-identity.ts';
import { hasSafewordProjectMarker, resolveNamespaceRoot } from './lib/namespace-root.ts';
import { ensureTransientStateIgnore } from './lib/project-state.ts';
import { resolveRunIdentity } from './lib/run-identity.ts';
import { SKILL_INVOCATIONS_LOG } from './lib/skill-invocation-log.ts';
import { auditBase } from './lib/closest-base-ref.ts';
import { auditReportLines } from './lib/markdown-structure.ts';
import { frontmatterOf } from './lib/phase-provenance.ts';
import { readSessionState } from './lib/quality-state.ts';
import { hashArtifact } from './lib/review-ledger.ts';
import { resolveVerifyTicket } from './resolve-verify-ticket.ts';

const SKILL_NAME_PATTERN = /^[a-z][a-z0-9-]*$/;

function resolveProofSessionKey(input: {
  projectDirectory: string;
  skillName: string;
  explicitSessionId?: string;
}): string | undefined {
  const { projectDirectory, skillName, explicitSessionId } = input;
  if (explicitSessionId !== undefined && explicitSessionId.trim().length > 0) {
    return explicitSessionId.trim();
  }
  if (process.env.CLAUDE_SESSION_ID || process.env.CLAUDE_CODE_SESSION_ID) {
    return resolveRunIdentity({}, { runtime: 'claude', env: process.env }).sessionKey ?? undefined;
  }
  // Codex and Cursor expose the session id only to their pre-shell hooks, not to
  // the helper process. Each runtime's hook stashes the id in a short-lived,
  // per-skill cache right before this command runs; read it back here.
  const codexSessionKey = readFreshCodexRunIdentity({ projectDirectory, skillName });
  if (codexSessionKey !== undefined) {
    return codexSessionKey;
  }
  const cursorSessionKey = readFreshCursorRunIdentity({ projectDirectory, skillName });
  if (cursorSessionKey !== undefined) {
    return cursorSessionKey;
  }
  return resolveRunIdentity({}, { env: process.env }).sessionKey ?? undefined;
}

// Capture the inputs, never a verdict. The audit may still fail or be interrupted.
function auditInputs(root: string, session: string): string {
  try {
    const current = resolveVerifyTicket(root, {
      explicitTicket: readSessionState(root, session)?.activeTicket ?? undefined,
    });
    if (current.state !== 'resolved') return '';
    const meta = frontmatterOf(readFileSync(current.ticketPath, 'utf8').replaceAll('\r\n', '\n'));
    if (meta?.type !== 'feature' || typeof meta.id !== 'string') return '';
    const report = auditReportLines(
      readFileSync(nodePath.join(nodePath.dirname(current.ticketPath), 'verify.md'), 'utf8'),
    );
    const head = execFileSync('git', ['rev-parse', '--verify', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
    }).trim();
    const base = auditBase(root, head);
    if (!base || !report.length) return '';
    return (
      ' ' +
      JSON.stringify({
        ticket: meta.id,
        base,
        head,
        report: hashArtifact(report.join('\n')),
        lines: report.length,
      })
    );
  } catch {
    // Standalone audits can run without a delivery ticket, report or Git history.
    return '';
  }
}

export function recordSkillInvocation(
  projectDirectory: string,
  skillName: string,
  sessionId?: string,
): boolean {
  if (!SKILL_NAME_PATTERN.test(skillName)) {
    throw new Error(`Invalid skill name "${skillName}"`);
  }
  if (!hasSafewordProjectMarker(projectDirectory)) {
    throw new Error('No invocation proof was recorded because this repository is not enrolled.');
  }
  const proofSessionKey = resolveProofSessionKey({
    projectDirectory,
    skillName,
    explicitSessionId: sessionId,
  });
  if (proofSessionKey === undefined) {
    // Runtimes without a compatible run identity cannot produce gate proof.
    return false;
  }

  const namespaceRoot = resolveNamespaceRoot(projectDirectory);
  ensureTransientStateIgnore(projectDirectory, SKILL_INVOCATIONS_LOG);
  const scope = skillName === 'audit' ? auditInputs(projectDirectory, proofSessionKey) : '';
  appendFileSync(
    nodePath.join(namespaceRoot, SKILL_INVOCATIONS_LOG),
    `${new Date().toISOString()} ${proofSessionKey} ${skillName}${scope}\n`,
    'utf8',
  );
  return true;
}

if (import.meta.main) {
  const projectDirectory = process.argv[2] ?? process.cwd();
  const skillName = process.argv[3];

  try {
    if (skillName === undefined) {
      throw new Error('Missing skill name');
    }

    if (!SKILL_NAME_PATTERN.test(skillName)) {
      throw new Error(`Invalid skill name "${skillName}"`);
    }

    const sessionId = resolveProofSessionKey({
      projectDirectory,
      skillName,
      explicitSessionId: process.argv[4],
    });

    if (!sessionId) {
      console.log(
        '[skill-invocation-log] no run identity — no proof logged. ' +
          'Run this from an agent session with a current run identity; Cursor users should retry after safeword hooks are active so beforeShellExecution can bind conversation_id.',
      );
      process.exit(0);
    }

    recordSkillInvocation(projectDirectory, skillName, sessionId);
    console.log(
      `[skill-invocation-log] ${skillName} ✓ helper=${nodePath.join(import.meta.dirname, 'record-skill-invocation.ts')}`,
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
