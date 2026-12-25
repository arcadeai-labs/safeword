Feature: Natural-prose terminal handoffs

  @make-agent-handoffs-decision-complete.NTB1.R1
  # skip: pure evaluator behavior is host-independent; native host delivery is covered by SWM1.R3
  Rule: make-agent-handoffs-decision-complete.NTB1.R1 — Substantive replies end with a standalone Next or Need paragraph in natural prose

    Scenario: A natural-prose Next paragraph passes without rigid field labels
      Given a substantive work update ending in a natural-prose Next paragraph
      When the shared deterministic terminal-handoff evaluator checks the reply
      Then the handoff is accepted

    Scenario: A natural-prose Need decision paragraph passes without rigid field labels
      Given a blocked work update ending in a natural-prose Need paragraph
      When the shared deterministic terminal-handoff evaluator checks the reply
      Then the handoff is accepted

    Scenario: A short conversational answer is outside the terminal-handoff contract
      Given an answer with no structured verdict and no observable current-turn work
      When the shared deterministic terminal-handoff evaluator checks the reply
      Then the answer passes unchanged as outside the terminal-handoff contract

    @rejection
    Scenario: A substantive reply without a Next or Need paragraph is rejected
      Given a brief reply that reports completed work and ends with no Next or Need paragraph
      When the shared deterministic terminal-handoff evaluator checks the reply
      Then the handoff is rejected as missing

    @rejection
    Scenario: A substantive reply with an empty or placeholder terminal paragraph is rejected
      Given a work result ending in a placeholder Next paragraph
      When the shared deterministic terminal-handoff evaluator checks the reply
      Then the handoff is rejected as not concrete

  @make-agent-handoffs-decision-complete.SWM1.R1
  # skip: canonical contract validation is host-independent; delivery parity is covered by SWM1.R4
  Rule: make-agent-handoffs-decision-complete.SWM1.R1 — One versioned contract defines the terminal labels

    Scenario: The canonical contract validates Next and Need terminal labels
      Given the canonical terminal-handoff contract
      When the shared terminal-handoff contract validator checks the contract
      Then the contract is accepted at the canonical version with Next and Need terminal labels

    @rejection
    Scenario: An unversioned contract is invalid
      Given a terminal-handoff contract with no version
      When the shared terminal-handoff contract validator checks the contract
      Then the contract is rejected with the missing version named

  @make-agent-handoffs-decision-complete.SWM1.R3
  Rule: make-agent-handoffs-decision-complete.SWM1.R3 — Native terminal boundaries correct once

    # Surface tags declare aggregate Rule coverage; each row invokes only the host named in its host column.
    @surface.claude-code @surface.openai-codex @surface.cursor @rejection
    Scenario Outline: Each installed native terminal boundary corrects a missing terminal handoff once
      Given the installed Safeword configuration for <host> and an incomplete substantive reply in its native Stop payload
      When the registered Stop hook command is invoked for the first time
      Then the process emits one natural-prose correction carrying the shared contract version in the <continuation> shape

      Examples:
        | host         | continuation          |
        | Claude Code  | decision block reason |
        | OpenAI Codex | decision block reason |
        | Cursor       | followup message      |

    @surface.claude-code @surface.openai-codex @surface.cursor
    Scenario Outline: Each installed native terminal boundary leaves natural-prose Next and Need replies alone
      Given the installed Safeword configuration for <host> and a compliant natural-prose <kind> reply in its native Stop payload
      When the registered Stop hook command is invoked
      Then the process exits successfully with no terminal-handoff correction

      Examples:
        | host         | kind |
        | Claude Code  | Next |
        | Claude Code  | Need |
        | OpenAI Codex | Next |
        | OpenAI Codex | Need |
        | Cursor       | Next |
        | Cursor       | Need |

    @surface.claude-code @surface.openai-codex @surface.cursor
    Scenario Outline: Each installed native terminal boundary suppresses a repeated correction
      Given the installed Safeword configuration for <host> and an incomplete substantive reply in its native Stop payload
      When the registered Stop hook command is invoked twice in succession for the same session
      Then exactly one terminal-handoff correction is emitted across both invocations

      Examples:
        | host         |
        | Claude Code  |
        | OpenAI Codex |
        | Cursor       |

    @surface.claude-code @surface.openai-codex @surface.cursor
    Scenario Outline: Each installed native terminal boundary leaves short conversation alone
      Given the installed Safeword configuration for <host> and the short conversational reply "<reply>" in its native Stop payload
      When the registered Stop hook command is invoked
      Then the process exits successfully with no terminal-handoff correction

      Examples:
        | host         | reply           |
        | Claude Code  | Happy to help.  |
        | OpenAI Codex | Happy to help.  |
        | Cursor       | Happy to help.  |

  @make-agent-handoffs-decision-complete.SWM1.R4 @surface.safeword-cli
  Rule: make-agent-handoffs-decision-complete.SWM1.R4 — Every delivered copy stays aligned

    Scenario: Canonical generated installed and dogfood copies share the contract version and evaluator
      Given the canonical template, generated Claude plugin, generated Codex plugin, and dogfood terminal-handoff contract copies
      When the release gate runs "bun scripts/parity-check.ts --mode=all"
      Then parity succeeds and every copy exposes the canonical version
