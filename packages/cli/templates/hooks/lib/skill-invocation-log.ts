// Safeword skill-invocation log + done-gate review set.
//
// Ticket 147: when a ticket enters `phase: done`, the agent must have invoked the
// required review skills in the current session. The skills append a
// session-scoped line to skill-invocations.log via Claude Code inline shell
// execution, or via the documented fallback command in clients that treat the
// inline line as Markdown only. The gate check below reads the log and validates
// entries exist for required skills in the current session.

import { existsSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';
import { resolveNamespaceRoot } from './namespace-root.js';

export const SKILL_INVOCATIONS_LOG = 'skill-invocations.log';

/** Reviews each ticket size must log before done. SAFEWORD.md → Done states the same rule. */
const REVIEWS_BY_SIZE: Readonly<Record<string, readonly string[]>> = {
  patch: [],
  task: ['verify', 'audit'],
  feature: ['verify', 'audit'],
};

/**
 * Required skills at the done gate. /quality-review joins the set when the
 * whole-ticket pass applies (W610WW). `wholeTicketPass` is the SAME predicate that
 * gates the cross-scenario row (`wholeTicketPassApplies` in ledger-validation), so
 * a legacy unannotated ticket triggers neither. A patch carries no reviews.
 */
export function requiredSkillsForDone(
  ticketType: string | undefined,
  wholeTicketPass: boolean,
): string[] {
  const skills = [...(REVIEWS_BY_SIZE[ticketType ?? ''] ?? [])];
  if (wholeTicketPass && ticketType !== 'patch') skills.push('quality-review');
  return skills;
}

export interface SkillInvocationCheckInput {
  sessionId: string;
  required: string[];
  rootDirectory: string;
}

export interface SkillInvocationCheckResult {
  ok: boolean;
  missing: string[];
}

/**
 * Reads .safeword/skill-invocations.log under rootDirectory and validates the
 * current session has entries for every required skill.
 *
 * Fails closed: missing log file, unreadable log, malformed entries → block
 * (does not silently pass).
 */
export function checkSkillInvocations(
  input: SkillInvocationCheckInput,
): SkillInvocationCheckResult {
  if (input.required.length === 0) return { ok: true, missing: [] };

  const logPath = nodePath.join(resolveNamespaceRoot(input.rootDirectory), SKILL_INVOCATIONS_LOG);
  if (!existsSync(logPath)) {
    return { ok: false, missing: [...input.required] };
  }

  let content: string;
  try {
    content = readFileSync(logPath, 'utf8');
  } catch {
    // Unreadable — fail closed.
    return { ok: false, missing: [...input.required] };
  }

  const invokedSkills = new Set<string>();
  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();
    if (line.length === 0) continue;
    // Format: `<timestamp> <session-id> <skill-name>` (whitespace-delimited)
    const tokens = line.split(/\s+/);
    if (tokens.length < 3) continue; // malformed; skip
    const sessionId = tokens[1];
    const skillName = tokens[2];
    if (sessionId === input.sessionId && skillName) {
      invokedSkills.add(skillName);
    }
  }

  const missing = input.required.filter(s => !invokedSkills.has(s));
  return { ok: missing.length === 0, missing };
}
