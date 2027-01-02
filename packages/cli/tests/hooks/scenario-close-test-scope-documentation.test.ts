import { readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { describe, expect, it } from 'vitest';

const templates = nodePath.resolve(import.meta.dirname, '../../templates');

// Parity tests cover the installed copies.
describe('scenario close test scope (issue #159)', () => {
  it('states the scope once, at scenario close', () => {
    const tdd = readFileSync(nodePath.join(templates, 'skills/bdd/TDD.md'), 'utf8');
    const close = tdd.split('\n').find(line => line.startsWith('- **After REFACTOR'));

    expect(close).toContain('completed scenarios');
    expect(close).toContain('the code you changed');
    expect(tdd.match(/full suite/giu)).toHaveLength(1);
    expect(close).toMatch(/full suite here only if/iu);
  });

  it('lists scenario close as focused testing in the testing guide', () => {
    const guide = readFileSync(nodePath.join(templates, 'guides/testing-guide.md'), 'utf8');

    expect(guide).toMatch(/^\| Focused .*scenario close/mu);
  });
});
