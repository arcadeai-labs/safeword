import { describe, expect, it } from 'vitest';

import { parseScenarios } from './test-skeleton.js';

function scenario(title: string, body = 'Given a\nWhen b\nThen c'): string {
  const steps = body === '' ? '' : `${body}\n\n`;
  return `### Scenario: ${title}\n\n${steps}- [ ] RED\n- [ ] GREEN\n- [ ] REFACTOR`;
}

function rule(name: string, ...scenarios: string[]): string {
  return `## Rule: ${name}\n\n${scenarios.join('\n\n')}`;
}

function definitions(...blocks: string[]): string {
  return `# Test Definitions\n\n${blocks.join('\n\n')}\n`;
}

describe('parseScenarios', () => {
  it('extracts rule names, scenario titles, and steps in order', () => {
    const defs = definitions(
      rule(
        'first rule',
        scenario('demo.R1.one', 'Given a cart\nWhen I pay\nThen it clears\nAnd a receipt prints'),
        scenario('demo.R1.two', ''),
      ),
      rule('second rule', scenario('plain words with no lineage')),
    );
    expect(parseScenarios(defs)).toEqual(
      [
        {
          rule: 'first rule',
          title: 'demo.R1.one',
          steps: ['Given a cart', 'When I pay', 'Then it clears', 'And a receipt prints'],
        },
        {
          rule: 'first rule',
          title: 'demo.R1.two',
          steps: [],
        },
        {
          rule: 'second rule',
          title: 'plain words with no lineage',
          steps: [],
        },
      ].map((item, index) =>
        index === 2 ? { ...item, steps: ['Given a', 'When b', 'Then c'] } : item,
      ),
    );
  });

  it('skips fenced, commented, and non-Rule section scenarios', () => {
    const fenced = '```\n### Scenario: fenced\n```';
    const commented = '<!--\n### Scenario: commented_out\n-->';
    const defs = [
      definitions(rule('a rule', scenario('real'), `${fenced}\n\n${commented}`)),
      '## Invariants\n\n### Scenario: under_invariants\n\nGiven a\nWhen b\nThen c\n\n- [ ] RED\n',
    ].join('\n');
    expect(parseScenarios(defs).map(entry => entry.title)).toEqual(['real']);
  });
});
