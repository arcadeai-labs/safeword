#!/usr/bin/env bun
// Safeword: Pre-work reminders (UserPromptSubmit)
// Injects propose-and-converge principles + phase-aware status reminder

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

import {
  deriveTddStep,
  evaluateFeatureTicketReadiness,
  formatFeatureTicketReadiness,
  getTicketInfo,
} from './lib/active-ticket.ts';
import { READINESS_POINTER, shouldSurfaceReadiness } from './lib/readiness-pointer.ts';
import { evaluateReplan } from './lib/replan.ts';
import type { BddPhase } from './lib/quality.ts';
import { REPLY_FORMAT_LEAD, REPLY_FORMAT_REMINDER } from './lib/quality.ts';
import {
  ESCALATION_THRESHOLD,
  type FailureEntry,
  getStateFilePath,
  type QualityState,
  readCounters,
  writeCounters,
} from './lib/quality-state.ts';
import { resolveSessionProjectDirectory } from './lib/project-directory.ts';

interface HookInput {
  cwd?: string;
  session_id?: string;
  prompt?: string;
}

// Read hook input from stdin (same pattern as pre-tool and post-tool hooks)
let input: HookInput;
try {
  input = await Bun.stdin.json();
} catch {
  input = {};
}

// The session's project: where its last edit landed, else the host cwd's tree.
const projectDirectory = resolveSessionProjectDirectory({
  sessionId: input.session_id,
  cwd: input.cwd,
});
const safewordDirectory = `${projectDirectory}/.safeword`;

// Not a safeword project, skip silently
if (!existsSync(safewordDirectory)) {
  process.exit(0);
}

// Compact behavioral anchors; SAFEWORD.md carries the full methodology. These
// always lead the block, so they live in their own array — `lines` below is the
// situational tail, and the two are concatenated at output. Keeping them apart
// means no push into `lines` can displace an anchor.
const anchors = ['- Contribute before asking. Embed open questions in your contribution.'];
let replyFormatReminder = REPLY_FORMAT_REMINDER;
const reminderLines: string[] = [];
const oneShotLines: string[] = [];

// Effective Clarify phase: the active in-progress ticket's phase, else undefined
// (no ticket, pre-classify, or a ticket that isn't in_progress — all treated as
// Clarify). Drives the readiness pointer below.
let effectivePhase: string | undefined;

// Phase-aware reminder from quality state (compressed cognitive state — one line)
const hasSessionId = typeof input.session_id === 'string' && input.session_id.trim().length > 0;
const stateFile = getStateFilePath(projectDirectory, input.session_id);
let parsedState: QualityState | undefined;
let stateDirty = false;
let derivationSucceeded = false;

if (existsSync(stateFile)) {
  // The state file is shared by quality hooks; its on-disk shape is the
  // QualityState contract. Keep the runtime parse/error boundary below because
  // a stale or malformed file must never block the core prompt guidance.
  try {
    parsedState = JSON.parse(readFileSync(stateFile, 'utf8')) as QualityState;

    // A real UserPromptSubmit boundary consumes the quiet period after a
    // generic Stop review. Clear it before deriving this prompt's reminders so
    // the following edited-work turn is eligible for normal review again.
    if (parsedState.stopQualityReviewAwaitingUserPrompt === true) {
      parsedState.stopQualityReviewAwaitingUserPrompt = false;
      stateDirty = true;
    }

    if (parsedState.activeTicket) {
      // Derive phase from ticket file (not cache) — freshness check
      const ticketInfo = getTicketInfo(projectDirectory, parsedState.activeTicket);
      const phase = ticketInfo.phase;
      const isActive = ticketInfo.status === 'in_progress';

      if (phase && isActive) {
        effectivePhase = phase;
        // Derive TDD step from test-definitions.md when in implement phase
        const tddStep =
          phase === 'implement' && ticketInfo.folder
            ? deriveTddStep(projectDirectory, ticketInfo.folder)
            : null;

        // Stop reviews deliberately stay quiet inside an active TDD step. Keep
        // only the lead-first cue here so the prompt hook does not reintroduce
        // the decision-brief demand that Stop suppresses.
        if (phase === 'implement' && tddStep !== null) {
          replyFormatReminder = REPLY_FORMAT_LEAD;
        }

        // Phase-specific one-liner
        // satisfies proves every canonical phase has a reminder (a missing key was
        // silent before); Record<string,string> keeps the tolerant off-enum lookup.
        const reminders: Record<string, string> = {
          intake:
            'Phase: understanding. Contribute a perspective, surface open questions. If sizing as feature, run `/bdd`.',
          'define-behavior':
            'Phase: define-behavior. Load review-spec in Authoring mode before drafting scenarios. Save the draft and ledger for independent review. Defer scenario approval until scenario-gate clears.',
          'scenario-gate':
            'Phase: scenario-gate. Run review-spec as an independent review and require it to pass before exit. After specialist approval of the scenarios and ledger, ask the user to approve that revision.',
          'plan-implementation':
            'Phase: plan-implementation. Author impl-plan.md (scaffold from .safeword/templates/impl-plan-template.md); map installed language/component skills to the scenarios; independent review before advancing to plan-execution.',
          'plan-execution':
            'Phase: plan-execution. Turn the approved implementation approach into dependency-ordered, independently reviewable PR slices with owned proof; independent review before implementation.',
          implement: tddStep
            ? `TDD: ${tddStep.toUpperCase()}. ${tddNextStep(tddStep)}`
            : 'Phase: implement.',
          verify: 'Phase: verify. Cross-scenario refactor if needed, then run /verify and /audit.',
          done: 'Phase: done. Close ticket (verify.md exists).',
        } satisfies Record<BddPhase, string> & Record<string, string>;

        // Name the active ticket slug-first (ZRXM6Q) so the per-turn reminder
        // reads in names, not the opaque ID — recognition over recall. The slug
        // is derived once in getTicketInfo and shared with the compaction hook.
        const ticketSlug = ticketInfo.slug;
        reminderLines.push(
          `- Ticket: ${ticketSlug ? `${ticketSlug} (${parsedState.activeTicket})` : parsedState.activeTicket}`,
        );

        if (phase === 'define-behavior' && ticketInfo.type === 'feature' && ticketInfo.folder) {
          const readiness = evaluateFeatureTicketReadiness(projectDirectory, ticketInfo.folder);
          if (!readiness.ok) {
            reminderLines.push(`- ${formatFeatureTicketReadiness(readiness)}`);
          }
        }

        const reminder = reminders[phase];
        if (reminder) {
          reminderLines.push(`- ${reminder}`);
        }

        // Layer 1: Session-scoped failure injection — parenthetical from recentFailures
        const failures: FailureEntry[] = parsedState.recentFailures ?? [];
        if (failures.length > 0) {
          const injection = getFailureInjection(failures, phase);
          if (injection) {
            reminderLines.push(`- ${injection}`);
          }
        }

        // Replan-on-resume (ticket 153): if commits since the ticket's
        // last_modified touched paths it references, surface an opt-in heads-up.
        // Records the prompted HEAD in session state so it fires at most once
        // per HEAD advance (not last_modified — that is the active-ticket mtime).
        const replan = evaluateReplan(
          projectDirectory,
          ticketInfo.folder ?? '',
          ticketInfo.type,
          parsedState.replanPromptedHead,
        );
        if (replan) {
          oneShotLines.push(`- ${replan.line}`);
          parsedState.replanPromptedHead = replan.headSha;
          stateDirty = true;
        }
      } else {
        reminderLines.push(
          '- No active ticket. Classify (patch/task/feature/epic) before starting. For features, run `/bdd`.',
        );
      }
    } else {
      reminderLines.push('- No active ticket. Classify (patch/task/feature/epic) before starting.');
    }

    // One-shot reminder: verify novel research claims before building on them.
    // Atomic move pending → acknowledged so the setter's dedup still works
    // after the nudge has been shown (ticket 4N5Y28).
    const rawPending: unknown[] = Array.isArray(parsedState.learningsNudgesPending)
      ? parsedState.learningsNudgesPending
      : [];
    const pending = rawPending.filter((value): value is string => typeof value === 'string');
    if (pending.length > 0) {
      const files = pending.map(f => f.split('/').pop() ?? f).join(', ');
      oneShotLines.push(
        `- Novel claim detected in ${files} — verify with /quality-review before building on it.`,
      );
      parsedState.learningsNudgesAcknowledged ??= [];
      parsedState.learningsNudgesAcknowledged.push(...pending);
      parsedState.learningsNudgesPending = [];
      stateDirty = true;
    }

    derivationSucceeded = true;
  } catch {
    // State file corrupted or unreadable — skip reminder, keep core principles
  } finally {
    // A reminder failure after the boundary is observed must not keep the
    // session in its quiet period. Keep the prompt hook best-effort if the
    // final state write itself fails.
    if (!derivationSucceeded && stateDirty && parsedState !== undefined) {
      try {
        writeFileSync(stateFile, JSON.stringify(parsedState, null, 2));
      } catch {
        // State write failed — preserve core prompt guidance
      }
    }
  }
}

// Resolved only after the state block above, which decides whether an active
// TDD step reduces this to the lead-only cue.
anchors.push(`- ${replyFormatReminder}`);

// Readiness pointer (TPP6Y2): compressed five-dimension self-test, surfaced
// during Clarify (no resolvable phase or intake) and suppressed once a build
// phase is under way. Fires whether or not a state file exists, so the
// motivating first-turn / pre-classify case is covered.
if (shouldSurfaceReadiness(effectivePhase)) {
  reminderLines.push(`- ${READINESS_POINTER}`);
}

// Layer 3: Cross-session escalation suggestion from counter file
try {
  const counters = readCounters(projectDirectory);
  let countersUpdated = false;

  for (const [pattern, counter] of Object.entries(counters)) {
    const sinceLastSuggestion = counter.count - (counter.countAtLastSuggestion ?? 0);
    if (counter.count >= ESCALATION_THRESHOLD && sinceLastSuggestion >= ESCALATION_THRESHOLD) {
      const suggestion = getEscalationSuggestion(pattern, counter.count);
      if (suggestion) {
        oneShotLines.push(`- ${suggestion}`);
        counter.countAtLastSuggestion = counter.count;
        countersUpdated = true;
      }
    }
  }

  if (countersUpdated) {
    writeCounters(projectDirectory, counters);
  }
} catch {
  // Counter file missing or corrupted — skip escalation
}

const steadyLines = [...anchors, ...reminderLines];
const reminderKey = createHash('sha256').update(steadyLines.join('\n')).digest('hex').slice(0, 16);
const suppressSteadyReminders =
  hasSessionId && derivationSucceeded && parsedState?.lastPromptReminderKey === reminderKey;

if (hasSessionId && derivationSucceeded && parsedState !== undefined) {
  if (parsedState.lastPromptReminderKey !== reminderKey) {
    parsedState.lastPromptReminderKey = reminderKey;
    stateDirty = true;
  }
  if (stateDirty) {
    try {
      writeFileSync(stateFile, JSON.stringify(parsedState, null, 2));
    } catch {
      // State write failed — preserve core prompt guidance
    }
  }
}

const outputLines = suppressSteadyReminders
  ? oneShotLines
  : [...steadyLines, ...oneShotLines, '- Avoid bloat.'];

if (outputLines.length > 0) {
  console.log(outputLines.join('\n'));
}

function tddNextStep(step: string): string {
  const next: Record<string, string> = {
    red: 'Write a minimal failing test for the next scenario.',
    green: 'Next: refactor while keeping tests green.',
    refactor: 'Next: pick next unchecked scenario.',
  };
  return next[step] ?? '';
}

/** Get failure injection text based on most relevant failure for current phase. */
function getFailureInjection(failures: FailureEntry[], phase: string): string | null {
  // Phase-relevant failure mapping
  const relevanceMap: Record<string, string> = {
    implement: 'loc-exceeded',
    done: 'done-gate-tests-failed',
  };

  const relevantPattern = relevanceMap[phase];
  const match = relevantPattern ? failures.find(f => f.pattern === relevantPattern) : null;

  // Use phase-relevant match, or fall back to most recent failure
  const failure = match ?? failures[failures.length - 1];
  if (!failure) return null;

  const messages: Record<string, string> = {
    'loc-exceeded': '(You hit the LOC gate earlier — commit before this grows.)',
    'done-gate-tests-failed': '(Tests failed at done last time — run /verify before stopping.)',
  };

  return messages[failure.pattern] ?? `(Previous failure: ${failure.pattern})`;
}

/** Get escalation suggestion for a repeated failure pattern. */
function getEscalationSuggestion(pattern: string, count: number): string | null {
  const suggestions: Record<string, string> = {
    'loc-exceeded': 'Commit frequently during implement phase — the LOC gate fires at 400 lines.',
    'done-gate-tests-failed': 'Run /verify before attempting to mark a ticket done.',
  };

  const suggestion = suggestions[pattern];
  if (!suggestion) return null;

  return `Pattern "${pattern}" has fired ${count} times across sessions. Consider adding to CLAUDE.md: "${suggestion}"`;
}
