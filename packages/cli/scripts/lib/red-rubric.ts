import { extractRubricBlock } from './extract-rubric-block.js';

export const RED_RUBRIC_START = '<!-- SAFEWORD:EXECUTABLE_RED_RUBRIC_START -->';
export const RED_RUBRIC_END = '<!-- SAFEWORD:EXECUTABLE_RED_RUBRIC_END -->';

/** Extract the reviewer-safe executable RED contract from the canonical BDD TDD workflow. */
export function extractExecutableRedRubric(skill: string): string {
  return extractRubricBlock(skill, RED_RUBRIC_START, RED_RUBRIC_END, {
    missingPair: 'bdd/TDD.md must contain exactly one executable RED rubric marker pair',
    outOfOrder: 'bdd/TDD.md executable RED rubric is empty',
    empty: 'bdd/TDD.md executable RED rubric is empty',
  });
}
