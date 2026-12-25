export type BehaviorTrigger =
  'session_start' | 'prompt_submit' | 'pre_tool' | 'post_tool' | 'stop' | 'session_end';

export interface SharedBehaviorBinding {
  readonly id: string;
  /** Omit for shared behavior. Only host-specific implementations need a narrower scope. */
  readonly scope?: { readonly hosts: readonly string[]; readonly reason: string };
  /** Migrated bindings require validated host registration adoption, not path membership. */
  readonly requireExplicitRoutes?: boolean;
  readonly owner: string;
  /** Shared library export; host wrappers remain mechanical callers. */
  readonly entrypoint?: string;
  readonly permittedAlternatives?: SharedBehaviorBinding['guarantees'];
  readonly trigger: BehaviorTrigger;
  readonly guarantees: readonly ('observe' | 'reject_action' | 'bounded_continuation')[];
}

const claudeHook = { hosts: ['claude'], reason: 'Claude-specific lifecycle hook.' };
const projectStartup = {
  hosts: ['claude', 'cursor', 'antigravity'],
  reason: 'Shared project startup context.',
};
const sharedStop = {
  hosts: ['codex', 'cursor'],
  reason: 'Composed completion handler. Claude uses its own Stop hooks.',
};
const editorStop = { hosts: ['cursor'], reason: 'Editor-specific follow-up handling.' };

/** Shared semantics only. Native event names and delivery belong to the integration registry. */
export const SHARED_BEHAVIOR_BINDINGS: SharedBehaviorBinding[] = [
  {
    id: 'session.quality-state-cleanup',
    requireExplicitRoutes: true,
    owner: 'hooks/session-cleanup-quality.ts',
    trigger: 'session_end',
    guarantees: ['observe'],
  },
  {
    id: 'session.auto-upgrade',
    scope: {
      hosts: ['claude', 'cursor'],
      reason: 'Only project-delivered hosts upgrade at startup.',
    },
    requireExplicitRoutes: true,
    owner: 'hooks/lib/auto-upgrade.ts',
    entrypoint: 'runAutoUpgrade',
    trigger: 'session_start',
    guarantees: ['observe'],
  },
  {
    id: 'retrospective.extract',
    scope: claudeHook,
    requireExplicitRoutes: true,
    owner: 'hooks/stop-retro.ts',
    trigger: 'stop',
    guarantees: ['observe'],
  },
  {
    id: 'git.repair-bare-state',
    scope: claudeHook,
    requireExplicitRoutes: true,
    owner: 'hooks/pre-tool-git-bare-fix.sh',
    trigger: 'pre_tool',
    guarantees: ['observe'],
  },
  {
    id: 'quality.pre-tool',
    requireExplicitRoutes: true,
    owner: 'hooks/pre-tool-quality.ts',
    trigger: 'pre_tool',
    guarantees: ['reject_action'],
  },
  ...(
    [
      [
        'scenario.accept-review-reply',
        'hooks/scenario-handoff.ts',
        'prompt_submit',
        'observe',
        claudeHook,
      ],
      [
        'scenario.check-review-status',
        'hooks/scenario-handoff.ts',
        'pre_tool',
        'reject_action',
        claudeHook,
      ],
      [
        'scenario.prepare-review-handoff',
        'hooks/scenario-handoff.ts',
        'post_tool',
        'observe',
        claudeHook,
      ],
      ['prompt.timestamp', 'hooks/prompt-timestamp.ts', 'prompt_submit', 'observe'],
      [
        'prompt.work-reminders',
        'hooks/prompt-questions.ts',
        'prompt_submit',
        'observe',
        claudeHook,
      ],
      ['retrospective.filing-nudge', 'hooks/prompt-retro-nudge.ts', 'prompt_submit', 'observe'],
      // Done/artifact gates can reject Stop without a blanket continuation cap.
      [
        'quality.stop-continuation',
        'hooks/stop-quality.ts',
        'stop',
        'bounded_continuation',
        { hosts: ['antigravity'], reason: 'Portable Stop may request one follow-up.' },
      ],
      ['quality.stop', 'hooks/stop-quality.ts', 'stop', 'reject_action', claudeHook],
      ['session.reentry-capture', 'hooks/stop-reentry.ts', 'stop', 'observe', claudeHook],
      ['diagnostics.self-report', 'hooks/stop-self-report.ts', 'stop', 'observe', claudeHook],
      [
        'retrospective.filing',
        'hooks/stop-retro-filing.ts',
        'stop',
        'bounded_continuation',
        claudeHook,
      ],
    ] as const
  ).map(([id, owner, trigger, guarantee, scope]) => ({
    id,
    owner,
    trigger,
    scope,
    requireExplicitRoutes: true,
    guarantees: [guarantee],
  })),
  ...(
    [
      ['session.runtime-readiness', 'hooks/session-bun-check.sh', claudeHook],
      ['session.dependencies', 'hooks/session-dependency-readiness.ts', claudeHook],
      ['session.standing-context', 'hooks/session-safeword-context.ts', projectStartup],
      ['session.version-advice', 'hooks/session-version.ts', claudeHook],
      ['session.lint-advice', 'hooks/session-lint-check.ts', claudeHook],
      ['session.architecture-heal', 'hooks/session-architecture-heal.ts', claudeHook],
      ['session.reentry-context', 'hooks/session-start-reentry.ts', claudeHook],
      ['session.compact-context', 'hooks/session-compact-context.ts', claudeHook],
    ] as const
  ).map(([id, owner, scope]) => ({
    id,
    owner,
    requireExplicitRoutes: true,
    trigger: 'session_start' as const,
    scope,
    guarantees: ['observe'] as const,
  })),
  ...(
    [
      [
        'dependencies.pre-tool',
        'hooks/pre-tool-dependency-readiness.ts',
        'reject_action',
        claudeHook,
      ],
      // Approval requests are not unconditional denial or bounded continuation.
      ['config.approval-request', 'hooks/pre-tool-config-guard.ts', 'observe', claudeHook],
      ['architecture.stage', 'hooks/pre-tool-architecture-stage.ts', 'observe', claudeHook],
      ['git.stale-branch-warning', 'hooks/pre-tool-stale-main.ts', 'observe', claudeHook],
    ] as const
  ).map(([id, owner, guarantee, scope]) => ({
    id,
    owner,
    requireExplicitRoutes: true,
    trigger: 'pre_tool' as const,
    scope,
    guarantees: [guarantee],
  })),
  ...(
    [
      ['feedback.quality', 'hooks/post-tool-quality.ts'],
      [
        'feedback.language-skill',
        'hooks/post-tool-skill-nudge.ts',
        {
          hosts: ['claude', 'codex', 'antigravity'],
          reason: 'These hosts deliver language skill guidance after an edit.',
        },
      ],
      ['learning.index-sync', 'hooks/post-tool-sync-learnings.ts', claudeHook],
      ['ticket.phase-work-log', 'hooks/post-tool-work-log.ts', claudeHook],
      ['dependencies.install-stamp', 'hooks/post-tool-dependency-readiness.ts', claudeHook],
    ] as const
  ).map(([id, owner, scope]) => ({
    id,
    owner,
    requireExplicitRoutes: true,
    trigger: 'post_tool' as const,
    scope,
    guarantees: ['observe'] as const,
  })),
  {
    id: 'feedback.lint',
    requireExplicitRoutes: true,
    owner: 'hooks/lib/lint.ts',
    entrypoint: 'lintFile',
    trigger: 'post_tool',
    guarantees: ['observe'],
  },
  ...(
    [
      [
        'completion.session-evidence',
        'done-gate',
        'evaluateSessionDoneEvidence',
        'reject_action',
        sharedStop,
      ],
      ['review.stop-option', 'review-ledger', 'isStopQualityReviewEnabled', 'observe', editorStop],
      [
        'architecture.done-advice',
        'architecture-document-nudge',
        'architectureDocumentNudgeForProject',
        'observe',
        sharedStop,
      ],
      [
        'retrospective.filing-decision',
        'retro-filing-gate',
        'decideRetroFilingGate',
        'bounded_continuation',
        sharedStop,
      ],
      [
        'retrospective.availability',
        'retro-trigger',
        'decideRetroAvailableNudge',
        'observe',
        editorStop,
      ],
    ] as const
  ).map(([id, file, entrypoint, guarantee, scope]) => ({
    id,
    owner: `hooks/lib/${file}.ts`,
    entrypoint,
    requireExplicitRoutes: true,
    trigger: 'stop' as const,
    scope,
    guarantees: [guarantee],
    ...(guarantee === 'reject_action' && {
      permittedAlternatives: ['bounded_continuation'] as const,
    }),
  })),
  {
    id: 'session.standing-context.read',
    scope: { hosts: ['codex'], reason: 'Codex reads context inside the session envelope.' },
    owner: 'hooks/lib/safeword-context.ts',
    entrypoint: 'readSafewordContext',
    requireExplicitRoutes: true,
    trigger: 'session_start',
    guarantees: ['observe'],
  },
];
