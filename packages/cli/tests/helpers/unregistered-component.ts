import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const unregisteredComponents = {
  skill: 'skills/unaccounted-contract/SKILL.md',
  guide: 'guides/unaccounted-contract.md',
  'native command wrapper': 'commands/unaccounted-contract.md',
  'helper-agent entrypoint': 'agents/unaccounted-contract.md',
} as const;

export function addUnregisteredComponent(directory: string, sourcePath: string): string {
  const relativePath = `packages/cli/templates/${sourcePath}`;
  const target = path.join(directory, relativePath);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(
    target,
    '---\nname: unaccounted-contract\ndescription: An unaccounted canonical component.\n---\n\nFollow this canonical workflow.\n',
  );
  return relativePath;
}

// Both the BDD rejection and the integration repair must identify this exact file.
export function assertUnregisteredComponent(
  result: { status: number | null; output: string },
  relativePath: string,
) {
  assert.equal(result.status, 2);
  const report = JSON.parse(result.output) as {
    findings: { code: string; severity: string; metadata?: { path?: string } }[];
  };
  assert.ok(
    report.findings.some(
      finding =>
        finding.code === 'UNACCOUNTED_HOST_CONTRACT_SOURCE' &&
        finding.severity === 'error' &&
        finding.metadata?.path === relativePath,
    ),
    `UNACCOUNTED_HOST_CONTRACT_SOURCE: ${relativePath} must be named independently of other failures`,
  );
}
