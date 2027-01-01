import { existsSync, readFileSync } from 'node:fs';
import paths from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import {
  auditBase,
  deliveryRevisions,
  ticketReviewPatch,
} from '../../templates/hooks/lib/closest-base-ref.js';
import {
  inspirationContractProvenance,
  specArtifactProvenance,
} from '../../templates/hooks/lib/feature-provenance.js';
import { readTicketFrontmatter } from '../../templates/hooks/lib/hierarchy.js';
import {
  latestAudit,
  SKILL_INVOCATIONS_LOG,
} from '../../templates/hooks/lib/skill-invocation-log.js';
import {
  type DeliveryChecklistItem,
  parseDeliveryChecklist,
} from '../execution-plan/delivery-checklist.js';
import { currentDeliveryProofSubject } from '../execution-plan/delivery-proof.js';
import { normalizedExecutionPlanDigest } from '../execution-plan/review-identity.js';
import {
  committedText,
  type DeliveryTree,
  gitText,
  ticketProgress,
} from '../execution-plan/ticket-progress.js';
import { resolveNamespaceRoot, resolveTicketsDirectory } from '../utils/configured-paths.js';
import { parseTicketMetadata } from '../utils/ticket-metadata.js';
import { type DeliveryProofEvent, indexDeliveryProofs } from './approval-ledger.js';

export interface DeliveryRevision {
  paths: readonly string[];
  preimages: ReadonlyMap<string, string>;
  matchesPatch: (targets: ReadonlySet<string>) => boolean;
}

function appendedReport(original: string, current: string): boolean {
  const prefix = original.trimEnd();
  return !prefix || current.startsWith(`${prefix}\n`) || current.startsWith(`${prefix}\r\n`);
}

function closureEdit(name: string, original: string, current: string, tree: DeliveryTree): boolean {
  if (current === original) return true;
  if (name === 'verify.md') return appendedReport(original, current);
  if (name === 'execution-plan.md')
    return normalizedExecutionPlanDigest(current) === normalizedExecutionPlanDigest(original);
  return ticketProgress(name, original, current, tree);
}

// Reconstruct this ticket's reviewed bytes or return the first incompatible path.
export function closurePreimages(
  tree: DeliveryTree,
  inspected: string,
  originals = new Map<string, string>(),
): string | undefined {
  const { root, folder, head } = tree;
  for (const path of changedPaths(root, inspected, head)) {
    const name = paths.basename(path);
    if (
      path !== `${folder}/${name}` ||
      !['ticket.md', 'impl-plan.md', 'execution-plan.md', 'verify.md'].includes(name)
    )
      return path;
    const current = committedText(root, head, path);
    if (current === undefined) return path;
    if (name === 'verify.md' && !gitText(root, ['ls-tree', '--name-only', inspected, '--', path]))
      continue;
    const original = committedText(root, inspected, path);
    if (original === undefined || !closureEdit(name, original, current, tree)) return path;
    originals.set(path, original);
  }
  return undefined;
}

function changedPaths(root: string, from: string, to: string) {
  // Keep changes outside a nested project visible to whole-change review.
  const prefix = gitText(root, ['rev-parse', '--show-prefix']).trimEnd();
  return gitText(root, [
    'diff',
    '--no-relative',
    '--name-only',
    '--no-renames',
    '-z',
    from,
    to,
    '--',
  ])
    .split('\0')
    .filter(Boolean)
    .map(path => (prefix ? paths.posix.relative(prefix, path) : path));
}

function allowsTicketProgress(current: string, folder: string, targets: ReadonlySet<string>) {
  const { metadata } = parseTicketMetadata(current);
  if (metadata.status !== 'done') return false;
  if (metadata.type === 'task') {
    // A task review can include its ticket. Reviews of the records alone stay exact.
    return (
      !targets.has(`${folder}/ticket.md`) ||
      [...targets].some(path => !path.startsWith(`${folder}/`))
    );
  }
  return metadata.type === 'feature' && targets.size === 1 && targets.has(`${folder}/verify.md`);
}

function closedReport(
  root: string,
  context: ReadonlySet<string>,
  targets: ReadonlySet<string>,
): { folder: string; plan: string; ticket: string } | undefined {
  const [report] = targets;
  if (targets.size !== 1 || !report || !isTicketFile(root, report, 'verify.md')) return;
  const folder = paths.posix.dirname(report);
  const plan = `${folder}/execution-plan.md`;
  if (!context.has(plan) || gitText(root, ['status', '--porcelain'])) return;
  const ticket = committedText(root, 'HEAD', `${folder}/ticket.md`);
  if (!ticket) return;
  const { metadata } = parseTicketMetadata(ticket);
  if (metadata.type !== 'feature' || metadata.status !== 'done' || typeof metadata.id !== 'string')
    return;
  return { folder, plan, ticket: metadata.id };
}

function passedAuditHead(log: string, ticket: string): string | undefined {
  const audit = latestAudit(log.split(/\r?\n/u), ticket)?.scope;
  if (audit?.verdict !== 'pass' || !/^(?:[\da-f]{40}|[\da-f]{64})$/u.test(audit.head)) return;
  return audit.head;
}

// Compare only the records reviewed alongside the report. The report itself stays exact.
function* auditedReportContext(
  root: string,
  context: ReadonlySet<string>,
  targets: ReadonlySet<string>,
) {
  const report = closedReport(root, context, targets);
  if (!report) return;
  const { folder, plan, ticket } = report;
  const ledger = paths.join(resolveNamespaceRoot(root), SKILL_INVOCATIONS_LOG);
  const log = readFileSync(ledger, 'utf8');
  const head = passedAuditHead(log, ticket);
  if (!head) return;
  gitText(root, ['merge-base', '--is-ancestor', head, 'HEAD']);
  const originals = new Map<string, string>();
  if (closurePreimages({ root, folder, head: 'HEAD' }, head, originals)) return;
  const original = originals.get(plan);
  if (!original) return;
  const executionPlanPath = paths.resolve(root, plan);
  const revisions = refreshedRevisions(
    original,
    readFileSync(executionPlanPath, 'utf8'),
    ticket,
    log,
  );
  if (!revisions) return;
  const fresh = [...revisions].every(producingRevision => {
    const subject = currentDeliveryProofSubject({
      projectRoot: root,
      executionPlanPath,
      reviewLedgerPath: ledger,
      producingRevision,
    });
    return subject.ok && subject.current;
  });
  if (!fresh) return;
  const checklist = new Map([[plan, original]]);
  yield checklist;

  // Closure can advance both records. Use the ticket from this same audit,
  // never a combination of records from different points in history.
  const file = `${folder}/ticket.md`;
  const prior = originals.get(file);
  if (prior && context.has(file)) yield new Map([...checklist, [file, prior]]);
}

// closurePreimages already compared the plan outside progress cells. Its broader
// implementation rule allows open → complete. A reviewed report needs complete → complete.
function refreshedRevisions(
  original: string,
  current: string,
  ticket: string,
  log: string,
): Set<string> | undefined {
  const before = parseDeliveryChecklist(original);
  const after = parseDeliveryChecklist(current);
  if (!before.ok || !after.ok || before.items.length !== after.items.length) return;
  const proofs = indexDeliveryProofs(log);
  function proof(item: DeliveryChecklistItem | undefined): DeliveryProofEvent | undefined {
    if (item?.disposition !== 'complete' || item.evidenceClass !== 'current_revision_real_boundary')
      return;
    const event = proofs.get(item.evidence.slice('receipt:'.length));
    return event?.ticket === ticket &&
      event.itemId === item.id &&
      event.proofId === item.requiredProof &&
      event.qualification === 'real_boundary' &&
      event.producingRevision === item.revision
      ? event
      : undefined;
  }
  const revisions = new Set<string>();
  for (const [index, row] of after.items.entries()) {
    const prior = before.items[index];
    if (isDeepStrictEqual(prior, row)) continue;
    const oldProof = proof(prior);
    const newProof = proof(row);
    if (!newProof || oldProof?.definitionDigest !== newProof.definitionDigest) return;
    revisions.add(newProof.producingRevision);
  }
  return revisions.size > 0 ? revisions : undefined;
}

export function* closedTicketContext(
  root: string,
  context: ReadonlySet<string>,
  targets: ReadonlySet<string>,
) {
  yield* auditedReportContext(root, context, targets);

  const ticketsIn = (files: ReadonlySet<string>) =>
    [...files].filter(path => isTicketFile(root, path, 'ticket.md'));
  const background = ticketsIn(context);
  const tickets = background.length > 0 ? background : ticketsIn(targets);
  const [file] = tickets;
  if (tickets.length !== 1 || !file) return;
  const folder = paths.posix.dirname(file);
  const current = readFileSync(paths.resolve(root, file), 'utf8');
  if (!allowsTicketProgress(current, folder, targets)) return;
  if (gitText(root, ['status', '--porcelain', '--', file])) return;
  const history = gitText(root, ['rev-list', '--first-parent', 'HEAD', '--', file]);
  for (const commit of history.trim().split('\n').slice(1)) {
    const prior = committedText(root, commit, file);
    if (!prior || !ticketProgress('ticket.md', prior, current, { root, folder, head: 'HEAD' }))
      break;
    yield new Map([[file, prior]]);
  }
}

// Review status may substitute only this plan's committed checklist progress.
// Never substitute a historical plan for changes still in the working tree.
export function* revisionsBeforeProofRefresh(root: string, plan: string) {
  if (gitText(root, ['status', '--porcelain', '--', plan])) return;
  const spec = paths.posix.join(paths.posix.dirname(plan), 'spec.md');
  for (const revision of reviewedRevisions(root, spec, 'HEAD')) {
    if (revision.preimages.size === 1 && revision.preimages.has(plan)) yield revision;
  }
}

// Use the same legacy exception as planning. A deleted spec is still required.
export function featureReviewIntake(directory: string) {
  if (existsSync(paths.join(directory, 'spec.md'))) return 'spec.md';
  return specArtifactProvenance(directory) === 'absent' &&
    inspirationContractProvenance(directory) === 'absent'
    ? 'ticket.md'
    : undefined;
}

function isTicketFile(root: string, path: string, name: string) {
  return (
    paths.posix.basename(path) === name &&
    paths.resolve(root, paths.posix.dirname(path), '..') === resolveTicketsDirectory(root)
  );
}

// Only an addition supplies the full spec. This identifies a candidate ticket.
// The saved patch must still match the complete Git diff byte for byte.
export function addedPatchSpec(root: string, targets: ReadonlySet<string>): string | undefined {
  if (targets.size !== 1 || ![...targets][0]?.endsWith('.diff')) return;
  const base = auditBase(root, 'HEAD');
  if (!base) return;
  const added = gitText(root, [
    'diff',
    '--relative',
    '--diff-filter=A',
    '--name-only',
    '-z',
    base,
    'HEAD',
    '--',
  ]);
  return added
    .split('\0')
    .find(
      path =>
        isTicketFile(root, path, 'spec.md') &&
        ticketReviewPatch(root, paths.posix.dirname(path), targets) !== undefined,
    );
}

export function reviewedIntake(
  root: string,
  targets: ReadonlySet<string>,
  context: ReadonlySet<string>,
) {
  const files = [...targets, ...context];
  const spec =
    files.find(path => isTicketFile(root, path, 'spec.md')) ?? addedPatchSpec(root, targets);
  if (spec) return spec;
  return files.find(path => {
    if (!isTicketFile(root, path, 'ticket.md') || !existsSync(paths.resolve(root, path)))
      return false;
    const directory = paths.resolve(root, paths.posix.dirname(path));
    return (
      readTicketFrontmatter(directory).type === 'feature' &&
      featureReviewIntake(directory) === 'ticket.md'
    );
  });
}

// Only a clean checkout lets HEAD describe the entire change behind a saved diff.
export function canRecoverPatchReview(root: string, intake: string, targets: ReadonlySet<string>) {
  return (
    targets.size === 1 &&
    ticketReviewPatch(root, paths.posix.dirname(intake), targets) !== undefined &&
    !gitText(root, ['status', '--porcelain'])
  );
}

// Include the delivered tree and its history back to the last non-closure edit.
// A follow-up can happen after the audit has been recorded in verify.md.
export function* reviewedRevisions(
  root: string,
  intake: string,
  head: string,
  base = auditBase(root, head),
): Generator<DeliveryRevision> {
  if (!base) return;
  const folder = paths.posix.dirname(intake);
  for (const inspected of deliveryRevisions(root, base, head)) {
    const preimages = new Map<string, string>();
    const gap =
      inspected !== head && closurePreimages({ root, folder, head }, inspected, preimages);
    // A discarded ticket or report draft cannot prove coverage. Compare the
    // delivered files directly with earlier candidates, including the audited commit.
    if (gap === `${folder}/ticket.md` || gap === `${folder}/verify.md`) continue;
    if (gap) break;
    let diff: string | undefined;
    yield {
      paths: changedPaths(root, base, inspected),
      preimages,
      matchesPatch(targets) {
        const file = ticketReviewPatch(root, folder, targets);
        if (!file) return false;
        diff ??= gitText(root, ['diff', '--no-ext-diff', '--binary', base, inspected, '--']);
        return readFileSync(file, 'utf8') === diff;
      },
    };
  }
}
