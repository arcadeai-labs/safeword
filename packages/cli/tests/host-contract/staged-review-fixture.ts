import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

import { afterAll, afterEach, beforeAll, expect, vi } from 'vitest';

import { startReviewJob } from '../../src/review/job.js';
import { codexInternalCases } from '../fixtures/host-contract/native-contract-cases.js';
import { codexAsset } from '../helpers/codex-candidate.js';
import { codexWorkflowTemporaryBase } from '../helpers/codex-internal-workflows.js';
import { authenticatedReviewStatus } from '../helpers/codex-review-authentication.js';
import type { WorkflowPair, workflowReviewGroups } from '../helpers/codex-reviewed-workflow.js';
import { reviewedWorkflowPair } from '../helpers/codex-reviewed-workflow.js';
import { CodexWorkflowRuntimeActor } from '../helpers/codex-workflow-runtime.js';

// Keep real capture and authentication isolated even when files run concurrently.
export function stagedReviewFixture() {
  const repo = path.resolve(import.meta.dirname, '../../../..');
  const scratchPrefix = path.join(codexWorkflowTemporaryBase(), 'codex-guard-scope-');
  const root = realpathSync(mkdtempSync(scratchPrefix));
  const fixtureFile = path.join(root, 'fixture.json');
  const selection = { caseId: codexInternalCases()[0]?.id ?? '', arm: 'single' };
  const digest = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
  // beforeAll supplies these through real staging before any control executes.
  const state = {} as { pair: WorkflowPair; fixture: Parameters<typeof reviewedWorkflowPair>[0] };
  const originals = new Map<string, Buffer>();
  function check(reviewId: string, rawDeltaReviewId: string) {
    return reviewedWorkflowPair(
      state.fixture,
      {
        ...selection,
        reviewId,
        rawDeltaReviewId,
        manifest: path.join(state.pair.project, 'staged-inputs.json'),
      },
      root,
    );
  }
  async function approve(scope: ReturnType<typeof workflowReviewGroups>[number]) {
    const job = await startReviewJob({
      cwd: state.pair.project,
      kind: 'quality-review',
      ...scope,
    });
    expect(job.data).toMatchObject({
      status: process.env.SCOPE_REJECT ? 'changes_requested' : 'approved',
    });
    const id = (job.data as { review_id: string }).review_id;
    expect(authenticate(id, scope).receipt.status).toBe('approved');
    return id;
  }

  function authenticate(reviewId: string, scope: ReturnType<typeof workflowReviewGroups>[number]) {
    return authenticatedReviewStatus(
      {
        project: state.pair.project,
        profile: root,
        installed: path.dirname(path.dirname(state.pair.coordinator)),
        artifacts: root,
      },
      [],
      { reviewId, targets: [...scope.targets], context: scope.context, exact: true },
    );
  }
  // Real staging/generation/packet capture/current sealed job readers. Only the
  // external reviewer is fake; these are NOT independent approvals of ROOT bytes.
  beforeAll(() => {
    const profile = path.join(root, 'profile'),
      project = path.join(root, 'project');
    const installedPath = path.join(profile, 'plugins/cache/original');
    mkdirSync(project);
    cpSync(codexAsset(), installedPath, { recursive: true });
    writeFileSync(path.join(profile, 'config.toml'), '');
    const binary = path.join(root, 'native-forbidden');
    writeFileSync(binary, '#!/bin/sh\necho NATIVE_MUST_NOT_RUN >&2\nexit 93\n', { mode: 0o755 });
    state.fixture = { root, profile, project, installedPath, binary };
    const hookManifestSha256 = digest(path.join(installedPath, 'hooks.json'));
    const packageManifestSha256 = digest(path.join(installedPath, '.codex-plugin/plugin.json'));
    const runtimeSha256 = digest(path.join(installedPath, 'runtime/cli.js'));
    writeFileSync(
      fixtureFile,
      JSON.stringify({
        ...state.fixture,
        hookManifestSha256,
        packageManifestSha256,
      }),
    );
    const identity = path.join(root, 'identity.json');
    writeFileSync(
      identity,
      JSON.stringify({
        originalManifest: hookManifestSha256,
        runtimeSha256,
      }),
    );
    state.pair = new CodexWorkflowRuntimeActor(fixtureFile, identity).stageRevisions(selection);
    const bun = spawnSync(path.join(repo, 'scripts/dev'), ['bun', '-p', 'process.execPath'], {
      encoding: 'utf8',
    }).stdout.trim();
    const worker = path.join(root, 'worker.mjs');
    const completion = `import {completeReviewJob} from ${JSON.stringify(path.join(repo, 'packages/cli/src/review/job.ts'))};import * as resultFactory from ${JSON.stringify(path.join(repo, 'packages/cli/src/cli-protocol/result.ts'))};const reject=!!process.env.SCOPE_REJECT;completeReviewJob(process.cwd(),process.env.SAFEWORD_REVIEW_JOB_ID,resultFactory.createResult({state:reject?'action_required':'healthy',data:{command:'review run',status:reject?'changes_requested':'approved',author_agent:'codex',actual_reviewer:'claude',independence:'cross-agent',reviewer_output:{schema_version:1,dispatch_id:'source-control',reviewer_agent:'claude',verdict:reject?'request_changes':'approve',summary:'Fake external reviewer, source control only',findings:[]}}}));`;
    writeFileSync(
      worker,
      `import{spawnSync}from'node:child_process';const r=spawnSync(${JSON.stringify(bun)},['--no-env-file','-e',${JSON.stringify(completion)}],{cwd:process.cwd(),env:process.env,stdio:'inherit'});process.exit(r.status??1);`,
    );
    vi.stubEnv('SAFEWORD_REVIEW_KEY_ROOT', path.join(root, 'keys'));
    vi.stubEnv('XDG_STATE_HOME', path.join(root, 'keys'));
    vi.stubEnv('SAFEWORD_CLI_ENTRYPOINT', worker);
    vi.stubEnv('SAFEWORD_PLUGIN_CLI', state.pair.coordinator);
  }, 180_000);
  afterEach(() => {
    for (const [file, bytes] of originals) writeFileSync(file, bytes);
    originals.clear();
    vi.stubEnv('SCOPE_REJECT', undefined);
  });
  afterAll(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  return { repo, state, originals, check, approve, authenticate, digest };
}
