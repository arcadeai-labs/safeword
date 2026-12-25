@surface.claude-code
Feature: Give a clear work update without a formatting retry
  Agents get guidance from the handbook. Stop checks the work, even when
  the user receives a short answer without any prescribed labels.

  @generate-compliant-replies-without-rewrites.NTB1.R1
  Rule: generate-compliant-replies-without-rewrites.NTB1.R1 — A plain update finishes without a rewrite

    Scenario: A builder receives one reply after a successful edit
      Given Claude reports a completed edit in plain language
      When the reply reaches the Stop hook
      Then no format-correction continuation is emitted

    @manual
    Scenario: A builder sees one completion in a live Claude session
      Given a builder asks a live Safeword-managed Claude session to edit work
      When Claude reports the completed edit in plain language
      Then the builder sees one completion and no format-correction turn

    @manual @rejection
    Scenario: An unavailable live runtime is recorded as a verification limitation
      Given the verification environment cannot launch a live Safeword-managed Claude session
      When the live walkthrough is attempted
      Then verification records the runtime limitation
      And hook subprocess output is not reported as builder-visible proof

  @generate-compliant-replies-without-rewrites.TBU1.R1
  Rule: generate-compliant-replies-without-rewrites.TBU1.R1 — The handbook is available at each session boundary

    Scenario Outline: Sessions request a handbook read only when needed
      Given a configured Safeword-managed Claude session reaches the <boundary> boundary
      When the configured SessionStart hook group runs
      Then each delivery requests its handbook once on a fresh context and never repeats it on resume

      Examples:
        | boundary   |
        | startup    |
        | resume     |
        | clear      |
        | compaction |
        | fork       |

  @generate-compliant-replies-without-rewrites.TBU1.R2
  Rule: generate-compliant-replies-without-rewrites.TBU1.R2 — Prompt reminders do not repeat the handbook

    @rejection
    Scenario Outline: Every in-progress TDD cycle rejects the full decision-brief demand
      Given a feature has most recently completed the <step> step
      When the user submits the next prompt
      Then the prompt keeps its question guidance without a reply template

      Examples:
        | step     |
        | RED      |
        | GREEN    |
        | REFACTOR |

    Scenario: Ordinary prompts leave the reply wording to the agent
      Given no active TDD step requires quiet mode
      When the user submits a substantive work prompt
      Then the prompt keeps its question guidance without a reply template

  @generate-compliant-replies-without-rewrites.TBU1.R3
  Rule: generate-compliant-replies-without-rewrites.TBU1.R3 — Plain replies never bypass dependency, test, architecture, or done gates

    @rejection
    Scenario Outline: A hard gate wins on every Stop iteration
      Given Claude reports a completed edit in plain language
      And the <gate> gate has a failing verdict
      And the reply is on the <iteration> Stop iteration
      When the reply reaches the Stop hook
      Then the failing <gate> verdict is emitted instead of allowing Stop

      Examples:
        | gate                | iteration  |
        | dependency          | first      |
        | test                | first      |
        | phase artifact      | first      |
        | architecture review | first      |
        | done                | first      |
        | dependency          | correction |
        | test                | correction |
        | phase artifact      | correction |
        | architecture review | correction |
        | done                | correction |

    Scenario: Typecheck advice still appears on the first Stop
      Given Claude reports a completed edit in plain language
      And every hard gate allows Stop
      And typecheck has actionable advice
      And no Stop correction is active
      When the reply reaches the Stop hook
      Then typecheck advice identifies the broken file

    Scenario: The correction loop guard runs after hard gates
      Given every hard gate allows Stop
      And typecheck has actionable advice
      And Claude reports a brief follow-up
      And a Stop correction is already active
      When the correction reply reaches the Stop hook
      Then Stop is allowed without typecheck advice or another format correction

  @generate-compliant-replies-without-rewrites.SWM1.R1 @surface.safeword-cli
  Rule: generate-compliant-replies-without-rewrites.SWM1.R1 — Installed and generated resources stay aligned with their source

    @rejection
    Scenario Outline: Every distribution boundary handles contract drift
      Given <drift>
      When the <validator> runs
      Then <result>

      Examples:
        | drift                                                                  | validator                                      | result                                                        |
        | an installed hook differs from its canonical template                 | setup reconciliation                           | the installed hook is restored from the canonical template    |
        | a copied Claude plugin differs from canonical generation              | Claude plugin generation and worktree diff gate | the copied plugin is rejected as drifted from its source       |
        | a dogfood copy differs from its canonical template                    | template parity check                          | the dogfood copy fails with a pair-drift finding               |
