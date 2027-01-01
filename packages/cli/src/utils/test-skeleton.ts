/**
 * Markdown scenario parser for `test-definitions.md` (`## Rule:` / `### Scenario:`
 * / Given-When-Then / R-G-R checkbox format), used by `safeword doctor` and
 * `safeword ticket split`.
 */

import { computeSkipMask, parseHeading } from './markdown-sections.js';

const RULE_PREFIX = 'Rule:';
const SCENARIO_PREFIX = 'Scenario:';

export interface ParsedScenario {
  /** The enclosing rule's heading text, `Rule:` prefix removed. */
  rule: string;
  /** The scenario title — full lineage, or free text. */
  title: string;
  /** Given/When/Then/And lines verbatim. */
  steps: string[];
}

type Heading =
  { kind: 'rule'; name: string } | { kind: 'scenario'; title: string } | { kind: 'other' };

/**
 * Parse a test-definitions.md into its scenarios. A scenario counts only inside
 * a `## Rule:` section; any other heading (e.g. `## Invariants`, the trailing
 * cross-scenario-refactor block) closes the rule, so its content emits nothing.
 * Steps are the non-blank lines between a scenario title and its first `- [ ]`
 * checkbox.
 */
export function parseScenarios(testDefinitionsContent: string): ParsedScenario[] {
  const lines = testDefinitionsContent.split('\n');
  const skip = computeSkipMask(lines);
  const scenarios: ParsedScenario[] = [];
  let currentRule: string | undefined;
  let current: ParsedScenario | undefined;
  let isCollectingSteps = false;

  const flush = (): void => {
    if (current !== undefined) scenarios.push(current);
    current = undefined;
    isCollectingSteps = false;
  };

  for (const [index, line] of lines.entries()) {
    const isSkipped = skip[index];
    if (isSkipped) continue;
    const heading = classifyHeading(line);
    if (heading !== undefined) {
      flush();
      if (heading.kind === 'rule') currentRule = heading.name;
      else if (heading.kind === 'other') currentRule = undefined;
      else if (currentRule !== undefined) {
        current = { rule: currentRule, title: heading.title, steps: [] };
        isCollectingSteps = true;
      }
    } else if (isCollectingSteps && current !== undefined) {
      isCollectingSteps = appendStep(current, line);
    }
  }
  flush();
  return scenarios;
}

/** Classify a line as a rule / scenario / other heading, or undefined if it is not a heading. */
function classifyHeading(line: string): Heading | undefined {
  const heading = parseHeading(line);
  if (heading === undefined) return undefined;
  if (heading.level === 2 && heading.text.startsWith(RULE_PREFIX)) {
    return { kind: 'rule', name: heading.text.slice(RULE_PREFIX.length).trim() };
  }
  if (heading.level === 3 && heading.text.startsWith(SCENARIO_PREFIX)) {
    return { kind: 'scenario', title: heading.text.slice(SCENARIO_PREFIX.length).trim() };
  }
  return { kind: 'other' };
}

/** Append a step line; return whether to keep collecting (false once checkboxes begin). */
function appendStep(scenario: ParsedScenario, line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.startsWith('- [')) return false;
  if (trimmed !== '') scenario.steps.push(trimmed);
  return true;
}
