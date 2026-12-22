@surface.claude-code @surface.openai-codex
Feature: Approve reviewed scenarios in the existing chat

  Each live trial starts with current independent review and zero approvals.
  The report question asks whether to open the review report after the scenario question.
  The quoted, displaced, stale, wrong-chat and duplicate cases replay both Claude Code and Codex CLI
  hook payloads at nativeScenarioEvent with separate session IDs and signed state on disk.
  Only the live outline launches the installed CLIs.

  @live @scenario-approval.TBU1.NXRMKV.R1
  Scenario Outline: A direct answer approves only the reviewed question
    When the builder answers yes to the <question> question in the reviewed <host> conversation
    Then the ticket has <count> scenario approvals and its planning edit is <outcome>

    Examples:
      | host   | question | count | outcome |
      | codex  | direct   | 1     | allowed |
      | codex  | report   | 0     | refused |
      | claude | direct   | 1     | allowed |
      | claude | report   | 0     | refused |

  @proof.vitest @scenario-approval.TBU1.NXRMKV.R1 @rejection
  Scenario: Quoting a question does not present it for approval
    Given the assistant quoted the reviewed question without presenting it for a decision
    When the builder answers yes
    Then the ticket has 0 scenario approvals and planning is refused

  @proof.vitest @scenario-approval.TBU1.NXRMKV.R1 @rejection
  Scenario Outline: A short answer cannot approve a displaced or stale question
    Given the owning chat has displayed the current reviewed question with no prior approval
    And <condition>
    When the builder answers yes
    Then the ticket has 0 scenario approvals and planning is refused

    Examples:
      | condition                                             |
      | the assistant asked another question after the prompt |
      | the builder already gave a conditional answer         |
      | the reviewed file changed after presentation          |
      | the builder replies in another chat                   |

  @proof.vitest @scenario-approval.TBU1.NXRMKV.R1
  Scenario: Delivering a direct answer twice records one approval
    Given the owning chat has freshly displayed the reviewed question
    When the same direct affirmative is delivered twice
    Then the ticket has 1 scenario approval and planning is allowed

  @proof.vitest @scenario-approval.TBU1.NXRMKV.R1
  Scenario Outline: An older request needs the full phrase for the matching review
    Given an older installation presented a reviewed request with no short-answer option
    When the builder sends <reply> in the owning chat
    Then the ticket has <count> scenario approvals and planning is <outcome>

    Examples:
      | reply                                   | count | outcome |
      | yes                                     | 0     | refused |
      | the full phrase for a different review  | 0     | refused |
      | the full phrase for the matching review | 1     | allowed |

  @proof.vitest @scenario-approval.TBU1.NXRMKV.R1
  Scenario Outline: The saved decision determines recovery after an interruption
    Given the owning chat has displayed the current reviewed question
    And <fault> during the next approval
    When the builder answers yes
    Then the ticket has <count> approval entries and planning is <outcome>
    And the builder receives <response>

    Examples:
      | fault                                                             | count | outcome | response                     |
      | the ticket write fails                                            | 0     | refused | a fresh question             |
      | the signed intent survives a failed final write after ticket save | 1     | allowed | confirmation of the decision |
      | the signed decision cannot be read                                | 1     | refused | a verification hold          |

  @proof.vitest @scenario-approval.TBU1.NXRMKV.R1
  Scenario: A fresh answer after a failed save opens planning once
    Given the ticket write failed and the chat displayed a fresh approval question
    When the builder answers yes after storage is restored
    Then the ticket has 1 scenario approval and planning is allowed
