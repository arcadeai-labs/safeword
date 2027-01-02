import { existsSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { auditBase } from '../../templates/hooks/lib/closest-base-ref.js';
import {
  auditReportLines,
  withoutFencedCode,
} from '../../templates/hooks/lib/markdown-structure.js';
import { resolveNamespaceRoot } from '../../templates/hooks/lib/namespace-root.js';
import { deliveryGit } from '../../templates/hooks/lib/pr-readiness-guard.js';
import { reviewReceiptFromStatus } from '../../templates/hooks/lib/read-receipt.js';
import {
  gatePhaseAdvance,
  hashArtifact,
  parseReviewStamps,
  reviewGateAppliesToPhase,
  reviewScope,
} from '../../templates/hooks/lib/review-ledger.js';
import {
  latestAudit,
  SKILL_INVOCATIONS_LOG,
} from '../../templates/hooks/lib/skill-invocation-log.js';
import { verifiedStamps } from '../../templates/hooks/lib/verify-stamp-claims.js';
import { reviewStampCommand } from '../review/command.js';
import {
  closurePreimages,
  featureReviewIntake,
  reviewedRevisions,
} from '../review/delivery-revisions.js';
import { currentDeliveryQualityReview, deliveryReview, reviewJobStatus } from '../review/job.js';

interface Audit {
  base: string;
  head: string;
  ticket: string;
}

function auditRecord(root: string, directory: string, ticket: string): Audit | undefined {
  try {
    const report = readFileSync(nodePath.join(directory, 'verify.md'), 'utf8');
    const entries = readFileSync(
      nodePath.join(resolveNamespaceRoot(root), SKILL_INVOCATIONS_LOG),
      'utf8',
    ).split(/\r?\n/u);
    const scope = latestAudit(entries, ticket)?.scope;
    if (scope) {
      // Earlier records counted physical lines. Use the matching line count
      // convention to locate the verdict below the original evidence.
      const lines = [auditReportLines(report), report.split(/\r?\n/u)].find(
        candidate =>
          hashArtifact(candidate.slice(0, scope.lines).join('\n').trimEnd()) === scope.report,
      );
      if (!lines) return;
      if (scope.verdict !== undefined) return scope.verdict === 'pass' ? scope : undefined;
      // Older audits recorded their verdict only in the appended report.
      const passed = withoutFencedCode(lines.join('\n'))
        .split('\n')
        .slice(scope.lines)
        .some(line =>
          /^\s*(?:[-*] )?(?:\*\*)?Audit passed(?: with warnings)?(?:\*\*)?(?: [—–-] no findings)?\.?\s*$/iu.test(
            line,
          ),
        );
      return passed ? scope : undefined;
    }

    return legacyAudit(withoutFencedCode(report).split('\n'), entries, ticket);
  } catch {
    return;
  }
}

function legacyAudit(lines: string[], entries: string[], ticket: string): Audit | undefined {
  // Reports written before scoped invocations carried their own metadata.
  const line = lines
    .map(value => value.trim().replace(/^[-*]\s+/u, ''))
    .findLast(value => value.startsWith('Safeword audit: '));
  if (!line) return;
  const record = JSON.parse(line.slice('Safeword audit: '.length)) as Audit & {
    verdict: string;
    timestamp: string;
    session: string;
  };
  if (
    record.ticket === ticket &&
    record.verdict === 'pass' &&
    Number.isFinite(Date.parse(record.timestamp)) &&
    entries.includes(`${record.timestamp} ${record.session} audit`)
  )
    return record;
  return undefined;
}

// A shell edit can close the ticket without going through the phase edit hook.
function reportReviewGap(root: string, directory: string): string | undefined {
  const config = nodePath.join(root, '.safeword', 'config.json');
  const raw = existsSync(config) ? readFileSync(config, 'utf8') : undefined;
  if (!reviewGateAppliesToPhase(raw, 'verify')) return;

  const ticket = nodePath.basename(directory);
  const scope = reviewScope(ticket, 'phase', 'verify');
  const log = nodePath.join(resolveNamespaceRoot(root), SKILL_INVOCATIONS_LOG);
  const stamps = parseReviewStamps(readFileSync(log, 'utf8'));
  const verified = verifiedStamps(stamps, root, scope, id =>
    reviewReceiptFromStatus(id, reviewJobStatus(root, id).data),
  );
  if (gatePhaseAdvance(scope, verified).ok) return;
  const approval = currentDeliveryQualityReview(root, [nodePath.join(directory, 'verify.md')]);
  return approval
    ? `The current verify.md is approved. Record that approval with ${reviewStampCommand(ticket, 'verify', approval)}.`
    : 'The current verify.md needs independent review. Check for a pending review first, then review only the report if needed and record the approval.';
}

export function afterFeatureAudit(
  root: string,
  directory: string,
  ticket: string,
  head: string,
): string | undefined {
  if (auditRecord(root, directory, ticket)?.head !== head) return;
  return (
    reportReviewGap(root, directory) ??
    'The audit passed. If the change is still current, close the ticket and verify the closing commit.'
  );
}

export function featureEvidenceGap(
  root: string,
  directory: string,
  ticket: string,
  head: string,
): string | undefined {
  const audit = auditRecord(root, directory, ticket);
  const commit = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u;
  if (!audit || [audit.head, audit.base].some(revision => !commit.test(revision)))
    return 'This ticket has no completed passing audit for the current evidence. Run /audit with the passing verification report in place.';
  const git = (...args: string[]) => deliveryGit(root, args);
  const folder = nodePath.relative(root, directory).split(nodePath.sep).join('/');
  try {
    git('merge-base', '--is-ancestor', audit.base, audit.head);
    git('merge-base', '--is-ancestor', audit.head, head);
    const base = auditBase(root, audit.head);
    if (!base)
      return 'The start of this change could not be confirmed. Set SAFEWORD_AUDIT_BASE_REF to the branch or commit the work started from, then verify again.';
    if (base !== audit.base)
      return 'The audit used a different base. Check the full delivery diff and repeat only the affected review and audit.';
    const tree = { root, folder, head };
    const gap = closurePreimages(tree, audit.head);
    if (gap === `${folder}/ticket.md`)
      return `The change to ${gap} came after the audit. For a closing note, restore the original entries and append the note at the end of the work log. For other changes, review and audit the update.`;
    if (gap)
      return `The change to ${gap} came after the audit. Review and audit the updated change.`;
    const artifact = featureReviewIntake(directory);
    if (!artifact)
      return 'This feature is missing spec.md. Restore it from Git or fetch the full history to confirm the feature never had one.';
    const intake = `${folder}/${artifact}`;
    return (
      deliveryReview(root, intake, reviewedRevisions(root, intake, head, base)).gap ??
      reportReviewGap(root, directory)
    );
  } catch {
    return 'Confirm the audited base and commit belong to this delivery history and recheck the changed files.';
  }
}
