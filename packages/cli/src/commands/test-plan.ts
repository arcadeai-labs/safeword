/**
 * `safeword project test-plan` — emit the test/build commands for every language present
 * in the repo, as the single source of truth consumers (verify/audit/test-runner)
 * call. Plan-only: prints commands, never runs them.
 */

import nodePath from 'node:path';

import { type CliResult, createResult, type Finding } from '../cli-protocol/result.js';
import { checkTestDependencies } from '../test-plan/dependencies.js';
import { PLAN_LANE_NAMES, renderShellPlan, unavailablePlanMessage } from '../test-plan/render.js';
import { type PlanKind, resolveTestPlan } from '../test-plan/resolve.js';

type Format = 'human' | 'sh';

const TEST_PLAN_FORMATS: Readonly<Record<Format, true>> = {
  human: true,
  sh: true,
};

function parseFormat(value: unknown): Format | undefined {
  if (value === undefined) return 'human';
  if (typeof value !== 'string') return undefined;
  const validFormats = new Set<string>(Object.keys(TEST_PLAN_FORMATS));
  return validFormats.has(value) ? (value as Format) : undefined;
}

function parseKind(value: unknown): PlanKind | undefined {
  if (value === undefined) return 'test';
  if (typeof value !== 'string') return undefined;
  const validKinds = new Set<string>(Object.keys(PLAN_LANE_NAMES));
  return validKinds.has(value) ? (value as PlanKind) : undefined;
}

function rawTestPlanPresentation(
  format: Format,
  plan: ReturnType<typeof resolveTestPlan>,
  kind: PlanKind,
): CliResult['presentation'] {
  if (format === 'sh') return { kind: 'raw', body: renderShellPlan(plan, kind) };
  return undefined;
}

function resolveLanes(root: string, kind: PlanKind) {
  const check = process.env.SAFEWORD_CHECK_TEST_DEPENDENCIES === '1';
  const delegated: string[] = [];
  const findings: Finding[] = [];
  function lane(laneKind: PlanKind) {
    return resolveTestPlan(root, {
      kind: laneKind,
      onDelegatedJavascript: check
        ? directory => {
            delegated.push(directory);
          }
        : undefined,
    }).map(entry => {
      if (entry.available) return entry;
      const unavailableReason = unavailablePlanMessage(entry, laneKind);
      findings.push({
        code: 'TEST_PLAN_RUNNER_UNAVAILABLE',
        message: unavailableReason,
        severity: 'warning',
        metadata: {
          kind: laneKind,
          language: entry.language,
          runner: entry.runner,
          command: entry.command,
          cwd: entry.cwd,
        },
      });
      return { ...entry, unavailableReason };
    });
  }
  const plan = lane(kind);
  // The completion hook runs both suites. Verify the union of their installation roots once.
  const bddPlan = check && kind === 'test' ? lane('bdd') : undefined;
  const dependencies = check
    ? checkTestDependencies(root, [...plan, ...(bddPlan ?? [])], delegated)
    : undefined;
  return { plan, bddPlan, dependencies, findings };
}

export function observeTestPlan(
  cwd: string,
  dir: string | undefined,
  options: Readonly<Record<string, unknown>>,
): Promise<CliResult> {
  const kind = parseKind(options.kind);
  if (kind === undefined) {
    return Promise.resolve(
      createResult({
        state: 'failed',
        errors: [
          {
            code: 'TEST_PLAN_KIND_INVALID',
            message:
              typeof options.kind === 'string'
                ? `Unknown test-plan kind "${options.kind}".`
                : 'Test-plan kind must be a string.',
            retryable: false,
          },
        ],
      }),
    );
  }
  const formatValue = parseFormat(options.format);
  if (formatValue === undefined) {
    return Promise.resolve(
      createResult({
        state: 'failed',
        errors: [
          {
            code: 'TEST_PLAN_FORMAT_INVALID',
            message:
              typeof options.format === 'string'
                ? `Unknown test-plan format "${options.format}".`
                : 'Test-plan format must be a string.',
            retryable: false,
          },
        ],
      }),
    );
  }
  const root = dir === undefined ? cwd : nodePath.resolve(cwd, dir);
  const { plan, bddPlan, dependencies, findings } = resolveLanes(root, kind);
  return Promise.resolve(
    createResult({
      // Shell output carries its own per-lane failure status. Return it so the
      // verify consumer can evaluate every available lane; JSON/human callers
      // still receive action_required immediately for missing runners.
      state: findings.length === 0 || formatValue === 'sh' ? 'healthy' : 'action_required',
      findings,
      presentation: rawTestPlanPresentation(formatValue, plan, kind),
      // Compatibility aliases normalize to the canonical command in machine
      // output, matching the deprecation metadata emitted by the CLI layer.
      data: {
        command: 'project test-plan',
        kind,
        plan,
        bddPlan,
        dependencies,
      },
    }),
  );
}
