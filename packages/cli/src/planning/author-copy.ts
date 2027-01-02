import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { confirmedAgent } from '../../templates/hooks/lib/run-identity.js';
import { hasCursorProjectAssets } from '../lifecycle/cursor.js';
import { ReviewPacketError } from '../review/packet-error.js';
import { cursorPlanningContractPath, SAFEWORD_SCHEMA } from '../schema.js';
import { packageRoot } from '../utils/package-paths.js';
import { VERSION } from '../version.js';
import { PLANNING_AUTHOR_COPIES } from './contracts.generated.js';
import type { PlanningAuthorCopyIdentity, PlanningPhase } from './phase-contract.js';

function digest(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

type GuideOwner = 'package' | 'cursor-project';

export class PlanningContractCopyError extends ReviewPacketError {
  constructor(
    readonly code: 'canonical_contract_copy_mismatch' | 'missing_generated_contract_copy',
    readonly phase: PlanningPhase,
    readonly contractPath: string,
    owner: GuideOwner = 'package',
  ) {
    if (owner === 'cursor-project') {
      const problem =
        code === 'missing_generated_contract_copy'
          ? 'is missing'
          : `does not match Safeword ${VERSION}. Someone edited it, or another version installed it`;
      super(
        `The ${phase} guide at ${contractPath} ${problem}. Update Safeword, then run \`safeword install --agents=cursor\`.`,
      );
      return;
    }
    const generator = {
      'product-plan': 'generate:planning-contracts',
      'plan-implementation': 'generate:plan-rubric',
      'plan-execution': 'generate:execution-plan-rubric',
    }[phase];
    super(
      `The ${phase} authoring contract copy at ${contractPath} ${code === 'missing_generated_contract_copy' ? 'is unavailable' : 'differs from the canonical contract-byte identity'}. Restore the packaged decision-quality contract by reinstalling or reconciling the intact Safeword distribution and retry. For source builds, restore the canonical authoring contract, run \`bun run ${generator}\` and \`bun run fix:generated-surfaces\`, then rebuild and reinstall.`,
    );
  }
}

declare const __SAFEWORD_PACKAGE_PLANNING_AUTHOR_COPIES__:
  Readonly<Record<PlanningPhase, PlanningAuthorCopyIdentity>> | undefined;

interface GuideRead {
  readonly verifyWholeCopy?: boolean;
  readonly owner?: GuideOwner;
}

function readPlanningAuthor(
  root: string,
  phase: PlanningPhase,
  identity: PlanningAuthorCopyIdentity,
  { verifyWholeCopy = true, owner = 'package' }: GuideRead = {},
): string {
  let bytes: Buffer;
  try {
    bytes = readFileSync(nodePath.join(root, identity.relativePath));
  } catch {
    throw new PlanningContractCopyError(
      'missing_generated_contract_copy',
      phase,
      identity.relativePath,
      owner,
    );
  }
  if (verifyWholeCopy && digest(bytes) !== identity.sha256) {
    throw new PlanningContractCopyError(
      'canonical_contract_copy_mismatch',
      phase,
      identity.relativePath,
      owner,
    );
  }
  return bytes.toString('utf8');
}

export function packagedPlanningAuthor(phase: PlanningPhase, verifyWholeCopy = true): string {
  const copies =
    typeof __SAFEWORD_PACKAGE_PLANNING_AUTHOR_COPIES__ === 'object'
      ? __SAFEWORD_PACKAGE_PLANNING_AUTHOR_COPIES__
      : PLANNING_AUTHOR_COPIES;
  return readPlanningAuthor(packageRoot(), phase, copies[phase], { verifyWholeCopy });
}

/** Agents that read planning guides from Safeword's own package, never the Cursor copy. */
const PACKAGED_GUIDE_AGENTS: ReadonlySet<string | undefined> = new Set([
  'claude',
  'codex',
  'opencode',
  'antigravity',
]);

/**
 * Check the guide the current agent reads. An agent nobody confirmed also gets the Cursor check.
 * Raw author-copy integrity is separate from the authenticated reviewer verdict.
 */
export function assertActivePlanningAuthorCopy(cwd: string, phase: PlanningPhase): void {
  packagedPlanningAuthor(phase);
  if (PACKAGED_GUIDE_AGENTS.has(confirmedAgent())) return;
  // Grok Build shares the Cursor adapter. Only a legacy project delivery owns a second copy.
  if (!hasCursorProjectAssets(cwd, SAFEWORD_SCHEMA)) return;
  const identity = PLANNING_AUTHOR_COPIES[phase];
  const template = identity.relativePath.replace(/^templates\//u, '');
  readPlanningAuthor(
    cwd,
    phase,
    { relativePath: cursorPlanningContractPath(template), sha256: identity.sha256 },
    { owner: 'cursor-project' },
  );
}
