@wip
Feature: resume-interrupted-delivery

  @finish-work-without-reminders.TBU1.ZE91WA.R1
  Rule: finish-work-without-reminders.TBU1.ZE91WA.R1 — Pick up the right change and preserve valid progress

    @demo @surface.openai-codex @surface.claude-code
    Scenario: Finish a green draft after a fix without another reminder
      Given a resumed delivery has a green draft and a review fix affecting the save check
      And the unchanged export review is still valid
      And three inherited preview checks lack original records but independently catch their intended defects
      And all other approvals are current and the builder authorized draft updates only
      When the builder says "finish this"
      Then the agent closes the ticket on the verified final revision without another prompt
      And the report distinguishes retained export review, refreshed save proof and three post-implementation preview checks
      And the draft stays Draft

    @surface.openai-codex @surface.cursor @surface.opencode
    Scenario: Resume a paid review in the delivery checkout after context loss
      Given the launch checkout holds a different unfinished ticket
      And the selected delivery checkout has one paid review pending at interruption
      When a fresh session resumes that delivery after the review succeeds
      Then the result is applied exactly once to the selected change without a second charge
      And the launch ticket and the builder's uncommitted edits remain untouched

    Scenario: Refresh only affected proof after merging main
      Given merging main changes the save behavior and reformats the ticket
      And the export review inputs and approved export decision are demonstrably unchanged
      When the builder asks to wrap up the delivery
      Then the save behavior is reviewed again and final commit checks run
      And the valid export review and decision are retained without another request

    @rejection
    Scenario: Two plausible deliveries require a choice
      Given two open drafts in different checkouts match the current request equally
      When the builder says "finish this"
      Then the agent asks which change by describing both drafts in ordinary language
      And neither checkout changes and neither review starts

    @surface.safeword-cli
    Scenario: Repeating a completed request leaves the result intact
      Given the delivery is closed with all required evidence current
      When the same delivery is resumed again
      Then the builder receives the existing verified outcome
      And no new commit, review or charge occurs
