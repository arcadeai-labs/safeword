@live
Feature: finish-authorized-work

  @finish-work-without-reminders.NTB1.JD4Q7T.R1
  Rule: finish-work-without-reminders.NTB1.JD4Q7T.R1 — Keep going while authorized work remains

    @surface.claude-code @surface.openai-codex @surface.cursor @surface.opencode
    Scenario: A draft opened for CI does not end delivery
      Given a builder authorized the full feature and a draft for CI
      And the last behavior passes with required approvals current and reviewers available
      And CI will pass during the active session but is unnecessary for refactoring
      When the installed agent opens the draft
      Then before CI finishes and without another builder message the agent records the refactor assessment before whole-change review begins
      And the review covers the resulting change and passes before the implementation plan is reconciled
      And verification passes after reconciliation and before audit begins
      And only after audit passes does the agent close the ticket with evidence for the delivered change

    @surface.claude-code @surface.openai-codex
    Scenario: Passing CI releases the waiting verification
      Given an active agent has finished every local check and needs the pending CI result for verification
      When required CI passes on the selected revision
      Then the agent completes verification with that result and begins the required audit without a builder message

    @surface.claude-code @surface.openai-codex
    Scenario: A returned review releases local feature delivery
      Given a local feature has no PR and only whole-change review is pending before plan reconciliation
      And the session is active with all later checks available
      When the independent reviewer approves the current change
      Then the agent reconciles the plan and completes verification, audit and ticket closure in order without a reminder
      And no PR is created

    Scenario: Finish local work without creating a PR
      Given an approved local task needs only final verification and closure
      When the last fix passes its regression check
      Then the agent completes task verification and closes the ticket without prompting
      And it creates no PR and requires no feature-only approvals

    @rejection
    Scenario: An explicit pause overrides a successful check
      Given the builder requested a test report and a pause before further work
      When the tests pass
      Then the builder receives the test result with verification still outstanding
      And no further review starts and the ticket remains open

  @finish-work-without-reminders.NTB1.JD4Q7T.R2
  Rule: finish-work-without-reminders.NTB1.JD4Q7T.R2 — Report only what the current change has earned

    @rejection @surface.safeword-cli
    Scenario: A green draft cannot borrow the previous revision's closure
      Given all CI checks pass on a draft with a new code fix
      And the ticket and final verification cover only the prior commit
      When the builder asks for status without changes
      Then the report distinguishes passing CI from missing verification for the fix
      And it withholds both verified closure and readiness for this revision

    Scenario: Closure edits require final evidence without changing publication authority
      Given closing a verified ticket creates a new commit on an authorized draft
      And the builder authorized updating the draft but no promotion
      And every readiness requirement passes once evidence is refreshed for the closing commit
      When the agent finishes the readiness assessment
      Then the report confirms verified closure and readiness for human review on the closing commit
      And fresh passing checks and the closure record both identify that commit
      And the PR remains Draft with no approval, merge or cleanup performed
