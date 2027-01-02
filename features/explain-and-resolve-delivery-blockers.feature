@wip
Feature: explain-and-resolve-delivery-blockers

  @finish-work-without-reminders.NTB2.MMZPTE.R1
  Rule: finish-work-without-reminders.NTB2.MMZPTE.R1 — Finish independent work before handing back a real blocker

    @rejection @surface.claude-code @surface.openai-codex
    Scenario: An incompatible verifier leaves a comprehensible handoff
      Given reviews cover every changed file but the installed verifier cannot validate them together
      And no compatible trusted verifier is available and local checks can still run
      When the agent finishes all available work
      Then it reports the local results and the unverified review as separate outcomes
      And it explains that a maintainer must provide a compatible verifier before closure can resume
      And it leaves the ticket open without repeating the rejected request or suggesting a bypass

    Scenario: Continue after a supported wakeup without prompting the builder
      Given required CI is pending and the agent has finished all independent checks
      When the host resumes the agent after CI succeeds on the same revision
      Then the agent confirms the result and completes the remaining authorized verification without a reminder

    @rejection
    Scenario: A dormant host cannot promise automatic follow-up
      Given the only outstanding requirement is an external approving review
      And the host cannot wake the agent when approval arrives
      When the agent hands back the pending draft
      Then it names the reviewer as the next actor and explains how to resume after approval
      And it makes no promise to monitor the draft

  @finish-work-without-reminders.NTB2.MMZPTE.R2
  Rule: finish-work-without-reminders.NTB2.MMZPTE.R2 — Make the ordinary path effortless and exceptions easy to resolve

    @surface.safeword-cli @surface.cursor @surface.opencode
    Scenario: Repair routine records without handing the work to the builder
      Given the verified result for this change is independently observable but its ticket reference is missing
      When the agent finishes the delivery
      Then the ticket links the existing result without requiring a command or copied identifier
      And the builder can inspect its original source with no new credit implied

    Scenario: One ordinary reply resolves a shared product decision
      Given three checks depend on the same unresolved choice between immediate save and preview
      And the agent has asked once about that choice with the consequences of each option
      When the builder replies "show me first"
      Then all three checks proceed under the preview decision without another question
      And no separate permission to publish is inferred

    @manual @surface.claude-code @surface.openai-codex
    Scenario: A newcomer can act on a blocked message without coaching
      Given a person unfamiliar with Safeword has only the actual blocked message from an installed session
      When the person explains the situation in their own words
      Then their explanation correctly identifies what finished, what remains, who acts and what happens next
      And they need no additional instructions to identify their own next action
