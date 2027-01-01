import { isDeepStrictEqual } from 'node:util';

interface Manifest {
  originMainCommit: string;
  templatesSha256: string;
  fixtures: Record<string, string>;
}

export function mergedManifest(left: Manifest, right: Manifest, digest: string) {
  const names = new Set([...Object.keys(left.fixtures), ...Object.keys(right.fixtures)]);
  const changed = [...names].filter(name => left.fixtures[name] !== right.fixtures[name]);
  if (changed.length > 0) {
    const files = changed.map(name => `${name}.json`);
    throw new Error(`Review lifecycle expectations: ${files.join(', ')}`);
  }
  const combined = { ...left, templatesSha256: digest };
  if (names.size === 0 || !isDeepStrictEqual(combined, { ...right, templatesSha256: digest })) {
    throw new Error('Review lifecycle-origin-main/manifest.json');
  }
  return combined;
}

interface Report {
  success: boolean;
  testResults: {
    assertionResults: { title: string; status: string; meta?: { fixture?: string } }[];
  }[];
}

export function verifyReport(report: Report, fixtures: Manifest['fixtures']) {
  const assertions = report.testResults.flatMap(suite => suite.assertionResults);
  for (const assertion of assertions) {
    if (assertion.status !== 'passed') throw new Error(`${assertion.status}: ${assertion.title}`);
  }
  for (const name of Object.keys(fixtures)) {
    if (assertions.every(test => test.meta?.fixture !== name)) {
      throw new Error(`Missing lifecycle verification for ${name}.json`);
    }
  }
  if (!report.success) throw new Error('Lifecycle verification failed');
}
