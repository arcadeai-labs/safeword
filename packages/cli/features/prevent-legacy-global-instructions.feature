# The move-boundary race hooks and registered historical full-file digest are
# exercised by focused Vitest integration tests. Keep this behavior contract in
# Gherkin while excluding duplicate Cucumber glue from the acceptance lane.
@manual @surface.openai-codex @surface.safeword-cli
Feature: Prevent stale Safeword guidance from blocking Codex users

  @prevent-legacy-global-instructions.TBU1.R1
  Rule: prevent-legacy-global-instructions.TBU1.R1 — Current Safeword project paths remain authoritative when legacy profile guidance is present

    Scenario: Session context explicitly supersedes retired Safeword paths
      Given an enrolled Safeword project and legacy global Codex guidance
      When the Safeword Codex session hook loads standing context
      Then the first context block names ".project/" as the ticket location
      And it names ".safeword/guides/" as the guide location
      And it explicitly supersedes the retired Safeword paths

    @rejection
    Scenario: Retired paths are never presented as current Safeword authority
      Given an enrolled Safeword project and legacy global Codex guidance
      When the Safeword Codex session hook loads standing context
      Then the first context block does not direct the builder to retired Safeword paths
      And it directs the builder to the current project paths
