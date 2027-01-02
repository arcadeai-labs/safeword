import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import nodePath from 'node:path';

import type { ExecutionPlanDeliveryDefinition } from '../review/contract.js';

const MAX_COMPATIBILITY_DIFF_BYTES = 256 * 1024;

export type DeliveryCompatibilityRequestResult =
  | {
      readonly ok: true;
      readonly path: string;
      readonly relativePath: string;
      readonly requestDigest: string;
      readonly reasonDigest: string;
      readonly reviewedRevision: string;
    }
  | {
      readonly ok: false;
      readonly code:
        | 'compatibility_diff_unavailable'
        | 'compatibility_sensitive_content'
        | 'compatibility_review_stale';
      readonly message: string;
    };

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function relativePathspec(projectRoot: string, path: string): string | undefined {
  const relative = nodePath.relative(projectRoot, nodePath.resolve(path));
  if (
    relative === '' ||
    nodePath.isAbsolute(relative) ||
    relative === '..' ||
    relative.startsWith(`..${nodePath.sep}`)
  ) {
    return undefined;
  }
  return relative.split(nodePath.sep).join('/');
}

function git(projectRoot: string, args: readonly string[]) {
  return spawnSync('git', args, {
    cwd: projectRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

// The last check before a contribution diff leaves this machine, so it refuses broadly:
// a false positive costs a manual review, a miss discloses a credential.
const DETECTED_SECRET_PATTERNS: readonly RegExp[] = [
  /-----BEGIN[ A-Z\d]*PRIVATE KEY(?: BLOCK)?-----/u,
  /\b(?:sk|rk|whsec)_(?:live|test)_\w{8,}/u, // Stripe
  /\bsk-[\w-]{20,}/u, // Anthropic and OpenAI
  /\bgh[pousr]_[\w.-]{20,}/u, // GitHub classic, OAuth and installation tokens
  /\bgithub_pat_\w{20,}/u,
  /\bgl(?:pat|rt|dt|soat|imt)-[\w-]{16,}/u, // GitLab
  /\bnpm_\w{30,}/u,
  /\bpypi-[\w-]{24,}/u,
  /\bhf_[A-Za-z\d]{24,}/u, // Hugging Face
  /\b(?:AKIA|ASIA)[\dA-Z]{16}\b/u, // AWS access key id
  /\bAIza[\w-]{20,}/u, // Google API key
  /\bya29\.[\w-]{24,}/u, // Google OAuth
  /\b(?:xox[baprs]|xapp)-[\w-]{10,}/u, // Slack
  /\bhooks\.slack\.com\/services\/[\w/]{20,}/u,
  /\blin_api_[A-Za-z\d]{24,}/u, // Linear
  /\bSG\.[\w-]{16,}\.[\w-]{16,}/u, // SendGrid
  /\bntn_[A-Za-z\d]{24,}/u, // Notion
  /\bfig[dou]_[\w-]{24,}/u, // Figma
  /\bgl(?:sa|c)_[\w+/=-]{24,}/u, // Grafana
  /\bdapi[a-f\d]{32}/u, // Databricks
  /\bdop_v1_[a-f\d]{32,}/u, // DigitalOcean
  /\b(?:Bearer|Basic)\s+[\w.~+/=-]{16,}/iu,
  /\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/u, // JWT
  /:\/\/[^\s/@:]*:[^\s/@]+@/u, // URL credentials, including an empty username
  /(?<![a-z\d])(?:password|passwd|secret|token)\\?['"]?\s*[:=]\s*\\?['"]?[^\s'"]{6,}/iu,
  /(?<![a-z\d])(?:api|auth|access)[_-]?(?:key|token)\\?['"]?\s*[:=]\s*\\?['"]?[^\s'"]{6,}/iu,
];

function containsDetectedSecret(value: string): boolean {
  return DETECTED_SECRET_PATTERNS.some(pattern => pattern.test(value));
}

function stringValues(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return typeof value === 'object' && value !== null
    ? Object.values(value).flatMap(item => stringValues(item))
    : [];
}

/**
 * Name the first part of the request that matches a credential pattern. The definition is
 * read as plain strings, because its JSON form escapes the quotes the patterns look for.
 */
function credentialSource(input: {
  readonly reason: string;
  readonly definition: ExecutionPlanDeliveryDefinition;
  readonly diff: string;
}): string | undefined {
  const sources: readonly (readonly [string, string])[] = [
    ['compatibility reason', input.reason],
    ['saved proof definition', stringValues(input.definition).join('\n')],
    ['contribution diff', input.diff],
  ];
  return sources.find(([, text]) => containsDetectedSecret(text))?.[0];
}

function diffExclusions(
  projectRoot: string,
  executionPlanPath: string,
  reviewLedgerPath: string,
): string[] | undefined {
  const paths = [
    executionPlanPath,
    reviewLedgerPath,
    `${reviewLedgerPath}.approval-lock`,
    `${reviewLedgerPath}.approval-fence`,
  ];
  const exclusions: string[] = [];
  for (const path of paths) {
    const relative = relativePathspec(projectRoot, path);
    if (relative === undefined) return undefined;
    exclusions.push(`:(top,exclude)${relative}`);
  }
  return exclusions;
}

function renderRequest(input: {
  readonly ticket: string;
  readonly itemId: string;
  readonly proofId: string;
  readonly definition: ExecutionPlanDeliveryDefinition;
  readonly definitionDigest: string;
  readonly deliveryReceiptId: string;
  readonly reason: string;
  readonly reasonDigest: string;
  readonly producingRevision: string;
  readonly reviewedRevision: string;
  readonly diff: string;
}): string {
  return [
    '# Delivery compatibility request',
    '',
    `Ticket: \`${input.ticket}\``,
    `Checklist item: \`${input.itemId}\``,
    `Proof ID: \`${input.proofId}\``,
    `Retained definition digest: \`${input.definitionDigest}\``,
    `Delivery receipt: \`${input.deliveryReceiptId}\``,
    `Reason digest: \`${input.reasonDigest}\``,
    `Producing revision: \`${input.producingRevision}\``,
    `Reviewed revision: \`${input.reviewedRevision}\``,
    '',
    '## Contributor reason',
    '',
    input.reason,
    '',
    '## Retained delivery definition',
    '',
    '```json',
    JSON.stringify(input.definition, undefined, 2),
    '```',
    '',
    '## Complete bounded diff',
    '',
    '```diff',
    input.diff,
    '```',
    '',
  ].join('\n');
}

/** Build the exact ignored packet that an independent compatibility review judges. */
export function createDeliveryCompatibilityRequest(input: {
  readonly projectRoot: string;
  readonly executionPlanPath: string;
  readonly reviewLedgerPath: string;
  readonly ticket: string;
  readonly itemId: string;
  readonly proofId: string;
  readonly definition: ExecutionPlanDeliveryDefinition;
  readonly definitionDigest: string;
  readonly deliveryReceiptId: string;
  readonly reason: string;
  readonly producingRevision: string;
  readonly reviewedRevision: string;
}): DeliveryCompatibilityRequestResult {
  const exclusions = diffExclusions(
    input.projectRoot,
    input.executionPlanPath,
    input.reviewLedgerPath,
  );
  if (exclusions === undefined) {
    return {
      ok: false,
      code: 'compatibility_diff_unavailable',
      message: 'Safeword could not contain the compatibility diff to this project.',
    };
  }
  const ancestor = git(input.projectRoot, [
    'merge-base',
    '--is-ancestor',
    input.producingRevision,
    input.reviewedRevision,
  ]);
  if (ancestor.status !== 0) {
    return {
      ok: false,
      code: 'compatibility_review_stale',
      message: 'The producing revision is not an ancestor of the reviewed revision.',
    };
  }
  const range = [input.producingRevision, input.reviewedRevision] as const;
  const pathspec = ['--', '.', ...exclusions];
  const binary = git(input.projectRoot, ['diff', '--numstat', ...range, ...pathspec]);
  const rendered = git(input.projectRoot, [
    'diff',
    '--no-ext-diff',
    '--no-textconv',
    '--unified=3',
    ...range,
    ...pathspec,
  ]);
  if (
    binary.status !== 0 ||
    rendered.status !== 0 ||
    binary.stdout.split('\n').some(line => line.startsWith('-\t-\t')) ||
    rendered.stdout === '' ||
    Buffer.byteLength(rendered.stdout) > MAX_COMPATIBILITY_DIFF_BYTES
  ) {
    return {
      ok: false,
      code: 'compatibility_diff_unavailable',
      message: 'The complete compatibility diff is empty, binary, unavailable, or too large.',
    };
  }
  const credentialIn = credentialSource({ ...input, diff: rendered.stdout });
  if (credentialIn !== undefined) {
    return {
      ok: false,
      code: 'compatibility_sensitive_content',
      message: `The ${credentialIn} contains what looks like a credential, so nothing was sent for review. Rerun the proof at the current revision instead.`,
    };
  }
  const reasonDigest = sha256(input.reason);
  const request = renderRequest({ ...input, reasonDigest, diff: rendered.stdout });
  const requestDigest = sha256(request);
  const directory = nodePath.join(input.projectRoot, '.safeword', 'state', 'reviews', 'requests');
  const path = nodePath.join(directory, `delivery-compatibility-${requestDigest}.md`);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  writeFileSync(path, request, { mode: 0o600 });
  return {
    ok: true,
    path,
    relativePath: nodePath.relative(input.projectRoot, path),
    requestDigest,
    reasonDigest,
    reviewedRevision: input.reviewedRevision,
  };
}
