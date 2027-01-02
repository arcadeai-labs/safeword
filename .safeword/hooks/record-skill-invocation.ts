#!/usr/bin/env bun

import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';
import process from 'node:process';

import {
  readFreshCodexRunIdentity,
  readFreshCursorRunIdentity,
} from './lib/cursor-run-identity.ts';
import { hasSafewordProjectMarker, resolveNamespaceRoot } from './lib/namespace-root.ts';
import { ensureTransientStateIgnore } from './lib/project-state.ts';
import { resolveRunIdentity } from './lib/run-identity.ts';
import { type AuditScope, latestAudit, SKILL_INVOCATIONS_LOG } from './lib/skill-invocation-log.ts';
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

// Standalone audits need no ticket. A feature must know what it is inspecting
// before running the checks, and complete that same attempt on the same inputs.
function auditInputs(root: string, session: string) {
  const current = resolveVerifyTicket(root, {
    explicitTicket: readSessionState(root, session)?.activeTicket ?? undefined,
  });
  if (current.state !== 'resolved') return;
  const meta = frontmatterOf(readFileSync(current.ticketPath, 'utf8').replaceAll('\r\n', '\n'));
  if (meta?.type !== 'feature' || typeof meta.id !== 'string') return;
  const path = nodePath.join(nodePath.dirname(current.ticketPath), 'verify.md');
  const report = existsSync(path) ? auditReportLines(readFileSync(path, 'utf8')) : [];
  if (!report.length)
    throw new Error('Finish /verify and save the passing report before running /audit.');
  // Only the report is expected to be in progress during a feature audit.
  const edits = execFileSync(
    'git',
    ['status', '--porcelain', '--', '.', `:(exclude,literal)${nodePath.relative(root, path)}`],
    { cwd: root, encoding: 'utf8' },
  );
  if (edits)
    throw new Error(
      `The audit includes uncommitted changes (${edits.trim().split('\n')[0]}). Commit or set aside the changes outside verify.md, then rerun /audit.`,
    );
  const head = execFileSync('git', ['rev-parse', '--verify', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
  }).trim();
  const base = auditBase(root, head);
  if (!base)
    throw new Error(
      'Cannot determine the audit base. Set SAFEWORD_AUDIT_BASE_REF to the branch or commit this change started from.',
    );
  const scope: AuditScope = {
    ticket: meta.id,
    base,
    head,
    report: hashArtifact(report.join('\n')),
    lines: report.length,
  };
  return { scope, path };
}

function recordAudit(root: string, session: string, log: string, verdict?: AuditScope['verdict']) {
  const inputs = auditInputs(root, session);
  if (!inputs && !verdict) return '';
  if (!inputs) throw new Error('Resume the feature ticket before completing its audit.');
  const { scope, path } = inputs;
  const entries = existsSync(log) ? readFileSync(log, 'utf8').split(/\r?\n/u) : [];
  let start;
  try {
    start = latestAudit(entries, scope.ticket);
  } catch (error) {
    // A damaged entry cannot authorize a verdict or prevent a fresh start.
    if (!(error instanceof SyntaxError)) throw error;
  }
  const inProgress =
    start?.session === session &&
    !start.scope.verdict &&
    start.scope.base === scope.base &&
    start.scope.head === scope.head &&
    start.scope.report === scope.report;
  // Claude can expand the inline command and then run its fallback.
  if (!verdict && inProgress) return;
  if (verdict) {
    if (!inProgress)
      throw new Error(
        'No matching audit is in progress. Run /audit on the current commit and verification report.',
      );
    scope.verdict = verdict;
    appendFileSync(path, verdict === 'pass' ? '\nAudit passed\n' : '\nAudit failed\n');
  }
  return ' ' + JSON.stringify(scope);
}

export function recordSkillInvocation(
  projectDirectory: string,
  skillName: string,
  sessionId?: string,
): 'recorded' | 'in-progress' | 'missing-identity' {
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
    return 'missing-identity';
  }

  const namespaceRoot = resolveNamespaceRoot(projectDirectory);
  ensureTransientStateIgnore(projectDirectory, SKILL_INVOCATIONS_LOG);
  const log = nodePath.join(namespaceRoot, SKILL_INVOCATIONS_LOG);
  const verdict =
    skillName === 'audit-passed' ? 'pass' : skillName === 'audit-failed' ? 'fail' : undefined;
  const scope =
    skillName === 'audit' || verdict
      ? recordAudit(projectDirectory, proofSessionKey, log, verdict)
      : '';
  if (scope === undefined) return 'in-progress';
  appendFileSync(
    log,
    `${new Date().toISOString()} ${proofSessionKey} ${skillName}${scope}\n`,
    'utf8',
  );
  return 'recorded';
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
