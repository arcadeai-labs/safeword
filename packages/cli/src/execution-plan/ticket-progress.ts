import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';

import { beforePlanReconciliation, parseImplPlan } from '../../templates/hooks/lib/impl-plan.js';
import { parseJtbdSection } from '../../templates/hooks/lib/jtbd.js';
import { sameTicketExceptWorkLog } from '../../templates/hooks/lib/markdown-structure.js';
import { ownsTicketLink, parseTicketMetadata, ticketAnchor } from '../utils/ticket-metadata.js';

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

function matchesArtifact(path: string, content: string): boolean {
  if (path.endsWith('/spec.md')) {
    const jobs = parseJtbdSection(content);
    return jobs.entries.length > 0 || jobs.skip !== null;
  }
  if (path.endsWith('/impl-plan.md')) return parseImplPlan(content).errors.length === 0;
  if (path.endsWith('/verify.md')) return /^\*\*PR Scope:\*\*\s*\S/imu.test(content);
  if (path.endsWith('.feature'))
    return content.split('\n').some(line => /^Scenario(?: Outline)?:/u.test(line.trimStart()));
  return content.trim() !== '';
}

// A new link can describe existing proof. It cannot replace a reviewed link or
// point outside the committed artifacts owned by this ticket.
function anchorProgress(
  before: unknown,
  after: unknown,
  { root, folder, head }: DeliveryTree,
): boolean {
  if (isDeepStrictEqual(before, after)) return true;
  if (
    !Array.isArray(before) ||
    !Array.isArray(after) ||
    !isDeepStrictEqual(before, after.slice(0, before.length))
  )
    return false;
  const seen = new Set<string>();
  return after.every((entry: unknown, index: number) => {
    const anchor = ticketAnchor(entry);
    if (!anchor || seen.has(anchor.phase)) return false;
    seen.add(anchor.phase);
    if (index < before.length) return true;
    if (!ownsTicketLink(root, folder, anchor)) return false;
    const content = committedText(root, head, anchor.path);
    return content !== undefined && matchesArtifact(anchor.path, content);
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
    anchorProgress(before.anchors, after.anchors, tree)
  );
}
