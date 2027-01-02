import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import nodePath from 'node:path';

import { evaluateDoneEvidence } from '../../templates/hooks/lib/done-gate.js';
import { atomicWriteFile } from '../../templates/hooks/lib/jsonl-spool.js';
import {
  hasSafewordProjectMarker,
  resolveNamespaceRoot,
} from '../../templates/hooks/lib/namespace-root.js';
import {
  deliveryGit,
  inspectDelivery,
  readReceipt,
  receiptPath,
} from '../../templates/hooks/lib/pr-readiness-guard.js';
import { resolveProjectDirectory } from '../../templates/hooks/lib/project-directory.js';
import {
  isSatisfyingCoordinatorReviewStamp,
  parseReviewStamps,
  reviewScope,
} from '../../templates/hooks/lib/review-ledger.js';
import { SKILL_INVOCATIONS_LOG } from '../../templates/hooks/lib/skill-invocation-log.js';
import { shellQuote } from '../cli-protocol/replay-command.js';
import { type CliResult, createResult, type Effect } from '../cli-protocol/result.js';
import { isJobId, withFileLock } from '../review/job.js';
import { contributorClosureGap } from './delivery-evidence.js';
import { afterFeatureAudit, featureEvidenceGap } from './feature-closure.js';

type Command = 'ticket delivery-status' | 'ticket verify-closure';

// The log locates a review. Only review status can say whether it still covers the work.
function taskReviewId(root: string, folder: string | undefined): string | undefined {
  if (!folder) return;
  const log = nodePath.join(resolveNamespaceRoot(root), SKILL_INVOCATIONS_LOG);
  const history = existsSync(log) ? readFileSync(log, 'utf8') : '';
  const scope = reviewScope(folder, 'phase', 'implement');
  const stamp = parseReviewStamps(history).findLast(entry =>
    isSatisfyingCoordinatorReviewStamp(scope, entry),
  );
  return stamp?.reviewId && isJobId(stamp.reviewId) ? stamp.reviewId : undefined;
}

export function deliveryClosure(cwd: string, ticketId: string, command: Command): CliResult {
  const root = resolveProjectDirectory({ cwd, launchDirectory: cwd });
  const receipt = receiptPath(root);
  const files: Effect[] = [];
  const network: Effect[] = [];
  const effects = { files, network };
  function inspect() {
    const status = inspectDelivery(root, ticketId);
    if (!status.head || status.ticket.type !== 'feature') return nextStep(status);
    if (status.ticket.phase === 'verify') {
      const next = afterFeatureAudit(root, status.directory, ticketId, status.head);
      return { ...status, reason: next ?? status.reason, nextActions: [] };
    }
    if (status.canVerify) {
      const missing =
        featureEvidenceGap(root, status.directory, ticketId, status.head) ??
        contributorClosureGap(root, ticketId, status.directory);
      if (missing)
        return {
          ...status,
          closure: status.closure === 'verified' ? ('unverified' as const) : status.closure,
          missing: true,
          reason: missing,
          nextActions: [],
        };
    }
    return nextStep(status);
  }

  function nextStep(status: ReturnType<typeof inspectDelivery>) {
    const { ticket } = status;
    function suggest(reason: string, lookup: string) {
      return {
        ...status,
        reason,
        nextActions: [{ command: lookup, mutates: false, requiresHuman: false }],
      };
    }
    if (status.head && ticket.type === 'task' && ticket.phase === 'implement') {
      if (ticket.status === 'done')
        return {
          ...status,
          reason:
            'The task is marked done but its phase is still implement. After review and verification, set phase: done in ticket.md and commit the change.',
          nextActions: [],
        };
      const review = taskReviewId(root, ticket.folder);
      if (review)
        return suggest(
          `${status.reason} Check the existing review before requesting another.`,
          `safeword review status ${review} --json`,
        );
    }
    if (!('scenariosRecorded' in status) || ticket.type !== 'feature')
      return { ...status, nextActions: [] };
    const reason = contributorClosureGap(root, ticketId, status.directory);
    if (!reason) return { ...status, nextActions: [] };
    const id = /^[A-Z0-9]+$/iu.test(ticketId) ? ticketId : shellQuote(ticketId);
    return suggest(reason, `safeword ticket delivery-checklist ${id}`);
  }

  function report(
    status: ReturnType<typeof inspect>,
    gap = status.reason,
    changed = false,
  ): CliResult {
    const { ticket, head, closure } = status;
    const message =
      gap ?? `Ticket ${ticketId} passed local checks at ${head}. CI and PR readiness are separate.`;
    const success = changed ? 'changed' : 'healthy';
    return createResult({
      state: gap ? 'action_required' : success,
      changed: changed || (gap !== undefined && files.length > 0),
      findings: [{ code: 'LOCAL_CLOSURE', severity: gap ? 'warning' : 'info', message }],
      nextActions: status.nextActions,
      effects,
      data: {
        command,
        ticket_id: ticketId,
        ticket_type: ticket.type,
        phase: ticket.phase,
        head_sha: head,
        closure,
        gap,
      },
    });
  }

  function stillCurrent(status: ReturnType<typeof inspect>, head: string, directory: string) {
    return status.canVerify && status.head === head && status.directory === directory;
  }

  function invalidate(target: string) {
    const previous = readReceipt(root);
    if (existsSync(receipt) && (!previous || previous.ticket_id === ticketId)) {
      unlinkSync(receipt);
      files.push({ kind: 'receipt', target, operation: 'invalidate' });
    }
  }

  function verify(): CliResult {
    const before = inspect();
    if (!before.canVerify || !before.head) return report(before);
    const target = nodePath.relative(root, receipt);
    try {
      deliveryGit(root, ['check-ignore', '--quiet', '--', target]);
    } catch {
      return report(before, `Ignore ${target} in Git before running final checks.`);
    }
    invalidate(target);
    if ('missing' in before) return report(before);
    const { directory, ticket, head } = before;
    network.push({
      kind: 'project-tests',
      target: 'Configured project test commands may access the network',
    });
    const tests = evaluateDoneEvidence({
      projectDir: root,
      ticketDir: directory,
      ticketType: ticket.type,
      requireExecutedTests: true,
      testPlanCli: [process.execPath, ...process.argv.slice(1, 2)],
    });
    const after = inspect();
    if (!tests.ok) return report(after, tests.reason ?? 'Run the project tests again.');
    if (!stillCurrent(after, head, directory))
      return report(
        after,
        'The checkout changed during verification. Review the changes and verify the final commit again.',
      );
    // The ignored proof and review records can change during tests without moving HEAD.
    if ('missing' in after) return report(after);
    atomicWriteFile(
      receipt,
      `${JSON.stringify({ schema_version: 2, ticket_id: ticketId, head_sha: head })}\n`,
    );
    files.push({ kind: 'receipt', target, operation: 'write' });
    return report(
      { ...after, closure: 'verified', reason: undefined, nextActions: [] },
      undefined,
      before.closure !== 'verified',
    );
  }

  let lock: string | undefined;
  try {
    if (
      !hasSafewordProjectMarker(root) ||
      ['GIT_INDEX_FILE', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR'].some(name =>
        Reflect.get(process.env, name),
      )
    ) {
      return createResult({
        state: 'action_required',
        findings: [
          {
            code: 'DELIVERY_CHECKOUT',
            severity: 'warning',
            message: 'Select an enrolled checkout without Git directory or index overrides.',
          },
        ],
        data: { command, ticket_id: ticketId },
      });
    }
    if (command === 'ticket delivery-status') return report(inspect());
    lock = nodePath.join(
      deliveryGit(root, ['rev-parse', '--absolute-git-dir']),
      'safeword-closure.lock',
    );
    return withFileLock(lock, verify);
  } catch (error) {
    if (
      lock &&
      (error as NodeJS.ErrnoException).path === lock &&
      (error as NodeJS.ErrnoException).code === 'EEXIST'
    )
      return report(
        inspect(),
        'Final checks are already running in this checkout. Wait for them to finish.',
      );
    return createResult({
      state: 'failed',
      changed: files.length > 0,
      effects,
      errors: [
        {
          code: 'CLOSURE_FAILED',
          message: error instanceof Error ? error.message : String(error),
          retryable: true,
        },
      ],
      data: { command, ticket_id: ticketId },
    });
  }
}
