Feature: Safeword recovery through dependency readiness

  @keep-safeword-recovery-runnable.TBU1.R1
  Rule: keep-safeword-recovery-runnable.TBU1.R1 — Safeword recovery remains reachable when dependency-backed commands are unavailable

    @surface.claude-code
    Scenario Outline: A recovery command remains available while dependencies are broken
      Given project dependency readiness is <readiness>
      When the builder invokes "<command>"
      Then the dependency-readiness guard allows the command

      Examples:
        | readiness | command                                                    |
        | missing   | bunx safeword@latest install                               |
        | stale     | bunx safeword@0.73.0 status                                |
        | stale     | bunx safeword@latest install                               |
        | missing   | FOO=bar bunx safeword@latest install                       |
        | stale     | bunx safeword@latest status --json                         |
        | stale     | bunx --bun safeword@latest doctor                          |
        | stale     | bunx --bun safeword@0.82.0 retro run --transcript session.jsonl --auto-extract |
        | missing   | bunx safeword@latest plan --offline                        |
        | missing   | bunx safeword@latest --cwd . install                       |
        | stale     | bunx safeword@latest --cwd=. install                       |
        | stale     | bunx safeword@latest --quiet doctor                        |
        | stale     | bunx safeword@latest install && bunx safeword@latest doctor |
        | missing   | bunx safeword@latest status benign-positional-argument     |
        | missing   | bunx safeword@latest --cwd 'a && b' install                |

  @keep-safeword-recovery-runnable.TBU1.R2
  Rule: keep-safeword-recovery-runnable.TBU1.R2 — The recovery exception does not make unrelated package executors runnable

    @rejection @surface.claude-code
    Scenario Outline: A non-recovery package command remains guarded
      Given project dependency readiness is <readiness>
      When the builder invokes "<command>"
      Then the dependency-readiness guard denies the command with its install recovery

      Examples:
        | readiness | command                                    |
        | missing   | bunx vitest run                            |
        | stale     | bunx vitest run                            |
        | missing   | bunx safeword-tools install                |
        | missing   | bunx @scope/safeword install               |
        | missing   | bunx safeword                              |
        | stale     | bunx safeword install                      |
        | stale     | bunx safeword@latest setup                 |
        | missing   | bunx safeword ticket list                  |
        | stale     | bunx safeword installx                     |
        | missing   | bunx safeword --unknown-flag install       |
        | missing   | bunx safeword --cwd install                |
        | stale     | bunx safeword install && bunx vitest run   |
        | missing   | bunx safeword install; bunx vitest run     |
        | stale     | bunx safeword install \|\| bunx vitest run |
        | missing   | bunx safeword install \| bunx vitest run   |
        | stale     | bunx safeword install & bunx vitest run    |
        | missing   | bunx safeword install $(bunx vitest run)   |
        | stale     | bunx safeword install `bunx vitest run`    |
        | missing   | bunx safeword install <(bunx vitest run)   |
        | stale     | bunx safeword install >(bunx vitest run)   |
        | missing   | FOO=$(vitest) bunx safeword install        |
        | stale     | FOO=bar BAR=$(vitest) bunx safeword install |
        | missing   | bunx vitest run && bunx safeword install   |

    @rejection @surface.claude-code
    Scenario: A newline cannot hide a guarded command after recovery
      Given project dependency readiness is missing
      When the builder invokes this shell command:
        """sh
        bunx safeword install
        bunx vitest run
        """
      Then the dependency-readiness guard denies the command with its install recovery

  @keep-safeword-recovery-runnable.TBU1.R3
  Rule: keep-safeword-recovery-runnable.TBU1.R3 — Parity recovery guidance names a command that the current CLI supports

    @rejection @surface.safeword-cli
    Scenario: Dogfood parity drift names the canonical install command
      Given the release parity check found drift in "hooks/lib/dependency-readiness.ts"
      When it reports that drift to the maintainer
      Then the report names the drifted file
      And its recovery guidance names "bunx safeword@latest install"
      And its recovery guidance does not name "bunx safeword setup"
