import { describe, expect, it } from 'vitest';

import { cursorCliCases } from '../fixtures/host-contract/native-contract-cases.js';

function feature(rows: string, columns = 'host | version | runtime'): string {
  return `Feature: Automatic CLI coverage
  Scenario Outline: Newly requested capability
    Given an installed "<host>"
    When it uses the capability
    Then the result is visible
    Examples:
      | ${columns} |
${rows}
`;
}

describe('contract-derived Grok Build CLI case population', () => {
  it('discovers an unfamiliar scenario without a second host checklist', () => {
    const cases = cursorCliCases(feature('      | Grok Build | 2.0.25 | CLI |'));
    expect(cases).toHaveLength(1);
    expect(cases[0]?.scenario).toBe('Newly requested capability');
    expect(cases[0]?.id).toBe('cursor-cli-2.0.25-newly-requested-capability');
  });

  it('keeps other runtimes and versions separate', () => {
    const cases = cursorCliCases(
      feature(
        [
          '      | Grok Build | 2.0.25 | CLI |',
          '      | Grok Build | 3.35.11 | IDE |',
          '      | Codex | 0.167.0 | CLI |',
          '      | Grok Build | 2026.10.19-6bbf2c4 | CLI |',
        ].join('\n'),
      ),
    );
    expect(cases).toHaveLength(1);
    expect(cases[0]?.version).toBe('2.0.25');
  });

  it('preserves separately contracted example dimensions', () => {
    const cases = cursorCliCases(
      feature(
        [
          '      | Grok Build | 2.0.25 | CLI | one |',
          '      | Grok Build | 2.0.25 | CLI | two |',
        ].join('\n'),
        'host | version | runtime | variant',
      ),
    );
    expect(cases.map(row => row.id)).toEqual([
      'cursor-cli-2.0.25-newly-requested-capability-variant-one',
      'cursor-cli-2.0.25-newly-requested-capability-variant-two',
    ]);
  });

  it('rejects duplicate coverage identities', () => {
    const row = '      | Grok Build | 2.0.25 | CLI |';
    expect(() => cursorCliCases(feature(`${row}\n${row}`))).toThrow(
      'Duplicate Grok Build CLI case identity',
    );
  });

  it('rejects an empty applicable population', () => {
    expect(() => cursorCliCases(feature('      | Grok Build | 3.35.11 | IDE |'))).toThrow(
      'No contracted Grok Build CLI cases',
    );
  });
});
