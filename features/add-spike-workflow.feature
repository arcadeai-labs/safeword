@surface.claude-code @surface.openai-codex @surface.cursor @surface.safeword-cli
Feature: Resolve build-only uncertainty with a spike
  Safeword maintainers need executable evidence for technical risks without
  weakening the production feature workflow or merging disposable code.

  @spike-workflow.SWM1.R1
  Rule: spike-workflow.SWM1.R1 — a spike is bounded before code is written

    Scenario: Eligible uncertainty starts with a complete experiment charter
      Given a validated feature with a build-only kill risk
      When the maintainer invokes the spike action
      Then the experiment requires a question, hypothesis, kill criterion, proof, and budget

    @rejection
    Scenario Outline: An incomplete charter cannot execute
      Given a validated feature with a build-only kill risk
      And its experiment charter is missing the <field>
      When the maintainer invokes the spike action
      Then no proof command runs
      And the workflow identifies the missing <field>

      Examples:
        | field          |
        | question       |
        | hypothesis     |
        | kill criterion |
        | proof          |
        | budget         |

    @rejection
    Scenario Outline: Non-executable uncertainty is routed without a spike
      Given the uncertainty is <kind>
      When the maintainer considers a spike
      Then the workflow directs the maintainer to <route>
      And no experimental code begins

      Examples:
        | kind                                    | route         |
        | answerable from documentation or code   | research      |
        | dependent on user-only knowledge        | elicit        |
        | a choice among researchable alternatives | figure-it-out |

    Scenario Outline: Spike execution stays question-sized
      Given a proposed spike contains <shape>
      When the workflow bounds the experiment
      Then it <outcome>

      Examples:
        | shape                           | outcome                                        |
        | one kill-risk slice             | creates one experiment                         |
        | independent comparison variants | permits only those variants to fan out         |
        | feature-wide component work     | rejects the proposal as production implementation |

  @spike-workflow.SWM1.R2
  Rule: spike-workflow.SWM1.R2 — evidence persists while experimental code stays disposable

    Scenario Outline: Every spike result produces a structured planning handoff
      Given a bounded spike has reached a <result> result
      When the maintainer distills the experiment
      Then the workflow returns its evidence, shortcuts, decision, and production consequences

      Examples:
        | result      |
        | VALIDATED   |
        | PARTIAL     |
        | INVALIDATED |

    Scenario: Planning consumes the spike handoff in its design record
      Given a completed spike returned structured evidence
      When planning resumes from the draft impl-plan.md
      Then plan-implementation produces impl-plan.md
      And it maps evidence to the Approach proof
      And it maps shortcuts to the build order
      And it maps the decision to Decisions
      And it maps production consequences to implementation tasks and Assessment triggers

    @rejection
    Scenario Outline: Dirty validated state cannot become the pre-spike base
      Given <state> has uncommitted changes
      When the maintainer prepares PRE_SPIKE_BASE
      Then the workflow does not record PRE_SPIKE_BASE
      And it creates no spike branch or worktree
      And it requires the <state> changes to be included in a commit

      Examples:
        | state               |
        | validated scenarios |
        | ticket state        |

    Scenario: Committed validated state becomes the shared spike base
      Given validated scenarios and ticket state are included in one commit
      When the maintainer prepares PRE_SPIKE_BASE
      Then PRE_SPIKE_BASE identifies that commit
      And the spike worktree contains the exact validated scenario and ticket changes
      And the spike leaves every file in the ticket's folder there alone, including the draft impl-plan.md

    Scenario: Reviewed spike planning reaches production without experimental history
      Given a completed spike branch contains experimental commits and changed files
      When the maintainer opens a fresh production worktree from PRE_SPIKE_BASE
      And plan-implementation records and commits the spike handoff there
      And the plan is reviewed before production implementation begins
      Then production implementation begins from the reviewed plan in that same worktree
      And the production worktree contains committed plan and ticket evidence
      And its branch history contains no merged or cherry-picked spike commits

    @rejection
    Scenario: Spike code never becomes production implementation
      Given a completed spike branch contains experimental commits and changed files
      When the maintainer opens a fresh production worktree from PRE_SPIKE_BASE
      Then production planning starts from the pre-spike production base in that fresh worktree
      And its branch history contains no merged or cherry-picked spike commits
      And the spike branch remains unmerged

  @spike-workflow.TBU1.R1
  Rule: spike-workflow.TBU1.R1 — supported hosts expose an explicit spike action

    Scenario: Grok Build profile setup delivers the same manual spike action as Claude
      Given a project without Claude or Cursor spike artifacts
      When the maintainer runs the real safeword setup CLI entry point
      Then the Claude plugin and installed Grok Build profile each expose a manual spike action
      And both actions require the same charter, isolation, and evidence-distillation contract

    Scenario: Catalogue generation ships the same spike action for Codex
      Given a Codex plugin catalogue without the spike action
      When the maintainer runs the real Codex catalogue generator
      Then the generated Codex artifact exposes a spike action whose contract requires explicit invocation
      And it requires the canonical charter, isolation, and evidence-distillation contract

    @rejection
    Scenario: Host contracts keep spike behind explicit invocation
      Given the spike action is available through each host's supported delivery surface
      When each host evaluates workflows eligible for automatic selection
      Then Claude Code excludes spike through manual-only skill metadata
      And the generated Codex description and body instruct the agent to run spike only after an explicit user request
      And Cursor exposes spike as a command without an automatic rule

    Scenario: Spike proof commands retain normal permission prompts
      Given the canonical spike action
      When Claude Code evaluates proof-command permissions
      Then the action does not blanket-preapprove tools

  @spike-workflow.TBU1.R2
  Rule: spike-workflow.TBU1.R2 — BDD offers a spike only while planning, once candidate approaches are compared

    Scenario: Build-only kill risk is surfaced before the plan is written
      Given planning has compared candidate approaches and surveyed the codebase
      And one implementation risk requires executable evidence
      When planning names its riskiest assumption
      Then the spike checkpoint is the next offered action
      And the rest of the implementation plan has not been written

    @rejection
    Scenario Outline: A weak reason does not rule out a spike
      Given planning has compared candidate approaches and surveyed the codebase
      When planning would skip the spike because <reason>
      Then the checkpoint requires <instead>

      Examples:
        | reason                                       | instead                                                       |
        | a quick check left out the failure condition | a check that includes the condition that could break the design |
        | the build will test it later                 | an offer when a small test could reject the design now        |

    Scenario: The rest of the plan builds on the saved draft
      Given planning has compared candidate approaches and surveyed the codebase
      When planning writes the rest of a plan that already has a draft
      Then it completes that draft instead of starting from the template
      And it keeps the candidates and updates the riskiest assumption and Spike line to match the chosen approach

    Scenario: A rejected direction returns to the compared candidates
      Given planning has compared candidate approaches and surveyed the codebase
      When a spike invalidates the leading candidate
      Then planning chooses again from the candidates

    @rejection
    Scenario Outline: BDD does not offer a spike before planning
      Given BDD is in <phase>
      When BDD selects the next workflow action
      Then the spike checkpoint is not offered
      And BDD <transition>

      Examples:
        | phase           | transition                      |
        | intake          | advances to define-behavior     |
        | define-behavior | advances to scenario-gate       |
        | scenario-gate   | advances to plan-implementation |

    @rejection
    Scenario: Routine features proceed without a spike
      Given planning has compared candidate approaches and surveyed the codebase
      And no build-only kill risk remains
      When planning names its riskiest assumption
      Then planning continues without offering a spike
      And the plan records why no spike was needed
