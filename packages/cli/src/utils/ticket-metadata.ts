import nodePath from 'node:path';

import { type Document, isAlias, isScalar, parseDocument } from 'yaml';

import { collectExecutableFeatureFiles, featureSourceFileName } from './feature-source.js';

/** Decode ticket YAML while preserving opaque IDs that resemble numeric scalars. */
export function parseTicketMetadata(content: string): {
  metadata: Record<string, unknown>;
  body: string;
} {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(content);
  if (match === null) throw new Error('Planning context ticket has no YAML metadata.');
  const document = parseDocument(match[1] ?? '', { uniqueKeys: true });
  if (document.errors.length > 0)
    throw new Error('Planning context ticket has invalid YAML metadata.');
  const value: unknown = document.toJS();
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('Planning context ticket metadata must be a mapping.');
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError('Planning context ticket metadata must be a mapping.');
  }
  const metadata = { ...(value as Record<string, unknown>), ...opaqueTicketIdentifiers(document) };
  return { metadata, body: content.slice(match[0].length) };
}

function opaqueTicketIdentifiers(document: Document): Record<string, string> {
  const identifiers: Record<string, string> = {};
  for (const field of ['id', 'parent']) {
    const node = document.get(field, true);
    const scalar = isAlias(node) ? node.resolve(document) : node;
    if (isScalar(scalar) && typeof scalar.value === 'number' && scalar.source !== undefined) {
      identifiers[field] = scalar.source;
    }
  }
  return identifiers;
}

/** A phase link can be a one-key YAML mapping or one quoted "phase: path" item. */
export function ticketAnchor(entry: unknown): { phase: string; path: string } | undefined {
  if (typeof entry === 'string') {
    const separator = entry.indexOf(':');
    if (separator <= 0 || /[\r\n]/u.test(entry)) return;
    return { phase: entry.slice(0, separator).trim(), path: entry.slice(separator + 1).trim() };
  }
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return;
  const fields = Object.entries(entry);
  const pair = fields[0];
  if (!pair || fields.length !== 1 || typeof pair[1] !== 'string') return;
  return { phase: pair[0], path: pair[1] };
}

const ticketArtifacts = new Map([
  ['define-behavior', 'spec.md'],
  ['scenario-gate', 'test-definitions.md'],
  ['plan-implementation', 'test-definitions.md'],
  ['plan-execution', 'impl-plan.md'],
  ['implement', 'execution-plan.md'],
  ['verify', 'test-definitions.md'],
  ['done', 'verify.md'],
]);

// Older tickets can still link to their evidence. Reading those links must
// neither require new ones nor let another ticket's files count as progress.
export function ownsTicketLink(
  root: string,
  directory: string,
  { phase, path }: { phase: string; path: string },
): boolean {
  const folder = directory.split(nodePath.sep).join('/');
  const artifact = ticketArtifacts.get(phase);
  if (artifact && path === `${folder}/${artifact}`) return true;
  if (phase !== 'scenario-gate' && phase !== 'plan-implementation') return false;
  if (!path.endsWith('.feature') || path.startsWith('../')) return false;
  const name = featureSourceFileName(root, nodePath.basename(directory));
  return collectExecutableFeatureFiles(root, name).some(
    file => nodePath.relative(root, file).split(nodePath.sep).join('/') === path,
  );
}
