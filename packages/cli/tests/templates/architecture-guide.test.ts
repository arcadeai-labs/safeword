import { readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { describe, expect, it } from 'vitest';

const guidePath = nodePath.resolve(
  import.meta.dirname,
  '../../templates/guides/architecture-guide.md',
);

describe('architecture guide durable-record focus', () => {
  it('focuses durable records on boundaries and invariants rather than a directory census', () => {
    const guide = readFileSync(guidePath, 'utf8');

    expect(guide).toContain('paths.architecture');
    expect(guide).toContain('ARCHITECTURE.md');
    expect(guide).toMatch(/architectural invariants/i);
    expect(guide).toMatch(/not a folder-by-folder\s+directory census/i);
    expect(guide).not.toContain('architecture.generated.md');
  });
});
