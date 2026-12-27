import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';

import { beforePlanReconciliation } from '../../templates/hooks/lib/impl-plan.js';
import { sameTicketExceptWorkLog } from '../../templates/hooks/lib/markdown-structure.js';
import { frontmatterOf, validateAnchor } from '../../templates/hooks/lib/phase-provenance.js';
import { readConfiguredPath } from '../utils/configured-paths.js';
import { createPhaseAnchorScope } from '../utils/feature-source.js';
import { parseTicketMetadata, ticketAnchor } from '../utils/ticket-metadata.js';

export interface DeliveryTree {
  root: string;
  folder: string;
  head: string;
}

export function gitText(root: string, args: string[]): string {
  return execFileSync('git', ['--no-optional-locks', ...args], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

// Review identities include trailing newlines. Preserve the exact Git bytes.
export function committedText(root: string, commit: string, path: string): string | undefined {
  try {
    return gitText(root, ['show', `${commit}:./${path}`]);
  } catch {
    return undefined;
  }
}

function stableTicket(content: string) {
  const { metadata, body } = parseTicketMetadata(content);
  const { phase_anchors: anchors = [], last_modified: modified, ...contract } = metadata;
  delete contract.phase;
  delete contract.status;
  return { anchors, contract, modified, body: body.trimEnd() };
}

// Agents can write whole UTC seconds. The Stop hook includes milliseconds.
function timestampProgress(before: unknown, after: unknown): boolean {
  if (isDeepStrictEqual(before, after)) return true;
  if (typeof before !== 'string' || typeof after !== 'string') return false;
  const expected = after.includes('.') ? after : after.replace('Z', '.000Z');
  return Date.parse(after) > Date.parse(before) && new Date(after).toISOString() === expected;
}

// A new link can describe existing proof. It cannot replace a reviewed link or
// point outside the committed artifacts owned by this ticket.
function anchorProgress(
  before: unknown,
  after: unknown,
  content: string,
  { root, folder, head }: DeliveryTree,
): boolean {
  if (isDeepStrictEqual(before, after)) return true;
  if (
    !Array.isArray(before) ||
    !Array.isArray(after) ||
    !isDeepStrictEqual(before, after.slice(0, before.length))
  )
    return false;
  const meta = frontmatterOf(content.replaceAll('\r\n', '\n'));
  if (!meta) return false;
  const scope = createPhaseAnchorScope(root, folder, readConfiguredPath(root, 'features'));
  const seen = new Set<string>();
  return after.every((entry: unknown, index: number) => {
    const anchor = ticketAnchor(entry);
    if (!anchor || seen.has(anchor.phase)) return false;
    seen.add(anchor.phase);
    if (index < before.length) return true;
    // The hook and the ticket YAML must identify exactly the same artifact.
    const result = validateAnchor(meta, anchor.phase, scope, path =>
      path === anchor.path ? committedText(root, head, path) : undefined,
    );
    return result.kind === 'anchored';
  });
}

export function ticketProgress(
  name: string,
  original: string,
  current: string,
  tree: DeliveryTree,
): boolean {
  if (current === original) return true;
  if (name === 'impl-plan.md') return beforePlanReconciliation(current) === original;
  if (name !== 'ticket.md') return false;
  const before = stableTicket(original);
  const after = stableTicket(current);
  return (
    isDeepStrictEqual(before.contract, after.contract) &&
    timestampProgress(before.modified, after.modified) &&
    sameTicketExceptWorkLog(before.body, after.body) &&
    anchorProgress(before.anchors, after.anchors, current, tree)
  );
}
