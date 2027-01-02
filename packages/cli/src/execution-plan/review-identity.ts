import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { executionPlanWithoutProgress } from '../../templates/hooks/lib/markdown-structure.js';
export {
  consumeLeadingHtmlComments,
  hasExecutionPlanDeliveryChecklist,
} from '../../templates/hooks/lib/markdown-structure.js';

export function normalizedExecutionPlanDigest(content: string): string {
  return createHash('sha256').update(executionPlanWithoutProgress(content)).digest('hex');
}

export function executionPlanDesignApprovalGate(projectDirectory: string): boolean {
  const path = nodePath.join(projectDirectory, '.safeword', 'config.json');
  if (!existsSync(path)) return false;
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Safeword config root is not an object');
  }
  return (value as { readonly designApprovalGate?: unknown }).designApprovalGate === true;
}

/** Stable identity shared by review producers and distribution-owned receipt verifiers. */
export function executionPlanReviewIdentity(content: string, projectDirectory: string): string {
  return JSON.stringify({
    design_approval_gate: executionPlanDesignApprovalGate(projectDirectory),
    normalized_digest: normalizedExecutionPlanDigest(content),
  });
}
