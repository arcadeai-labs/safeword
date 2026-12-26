@wip
Feature: recover-historical-test-evidence

  @finish-work-without-reminders.TBU1.2D15B4.R1
  Rule: finish-work-without-reminders.TBU1.2D15B4.R1 — Recover missing test history without granting a shortcut for new work

    @surface.claude-code @surface.openai-codex @surface.cursor @surface.opencode
    Scenario: Recover only the inherited gap after checking original evidence
      Given the existing save and export behaviors are recorded on the base before this delivery began
      And applicable original save proof exists but the original export failure cannot be recovered
      When the agent reconciles both missing entries during delivery
      Then it restores the save entry from the original proof without repeating the review
      And only export goes to independent historical assessment

    @rejection
    Scenario: A new chat cannot excuse a skipped test in this delivery
      Given the current ticket introduced the behavior without the required failing check
      And a later session has only a passing test and an open draft
      When the builder resumes the ticket in a new checkout
      Then the missing test-first requirement is reported as unresolved
      And the agent grants no historical credit and keeps the ticket open

  @finish-work-without-reminders.TBU1.2D15B4.R2
  Rule: finish-work-without-reminders.TBU1.2D15B4.R2 — Credit only the behavior independently demonstrated today

    @surface.safeword-cli
    Scenario: Independent proof satisfies only the inherited test obligation
      Given an eligible inherited save check passes on the candidate
      And a qualified independent reviewer confirms it detects a deliberate lost save for the intended reason
      And the required product approval is missing
      When Safeword evaluates the delivery
      Then save proof is credited visibly as post-implementation with original history intact
      And product approval remains missing and closure is withheld
      And the deliberate defect is absent from the builder's checkout

    @rejection
    Scenario: Repair one weak check without redoing the other eighteen
      Given independent assessment confirmed 18 inherited checks and the nineteenth missed a lost edit
      And strengthening that test is authorized and leaves the other review inputs unchanged
      When the agent resumes after the partial assessment
      Then the other 18 results remain credited without repeat review
      And the nineteenth gains credit only after the repaired check passes on the candidate and independently detects the lost edit
      And the builder gets one summary without individual approval requests

    @rejection
    Scenario Outline: Insufficient assessment leaves the specific obligation open
      Given an eligible inherited preview check with <defect>
      When Safeword evaluates that evidence for closure
      Then the preview obligation remains open with the reason visible
      And the original record stays intact and closure is withheld

      Examples:
        | defect                                      |
        | a failure on the unchanged candidate        |
        | a broken preview failing only during setup  |
        | approval only from the author               |
        | approval for superseded preview behavior    |
        | an interrupted assessment without a verdict |
