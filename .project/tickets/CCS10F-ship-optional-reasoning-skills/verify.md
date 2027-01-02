# Verify: ship-optional-reasoning-skills (CCS10F)

**Test Suite:** ✓ 835/835 tests pass in the five files that cover this change: `tests/scripts/generate-reasoning.test.ts`, `tests/scripts/pre-commit-codex-bundle.test.ts`, `tests/skills/formal-methods.test.ts`, `tests/host-contract/skill-invocation.test.ts` and `tests/integration/skills-commands-validation.test.ts`, all under `packages/cli`. `scripts/dev bun run verify:local` also passes. The full suite was not run locally. CI runs it on the pull request, which cannot merge until it passes
**End-user run:** ✅ In live Claude Code sessions, both skills loaded when named and found a planted double-charge bug. An ordinary review request loaded neither. That last check used an earlier wording of the skills; the setting that stops automatic loading has not changed since
**Gherkin:** ⏭️ Not run locally: no feature file or step changed. CI runs the acceptance lane
**Build:** ✅ All builds pass, including the website
**Typecheck:** ✅ The root, website and OpenCode plugin type checks pass
**Lint:** ✅ ESLint and Prettier pass on the changed files, and markdownlint passes on this ticket
**Generated files:** ✅ All 6 generated surfaces are current, and 236 mirror pairs and 7 contracts are in sync
**Scenarios:** ⏭️ Skipped: task ticket, no test-definitions.md
**Quality review:** ✅ An independent Claude review found one blocker: `/figure-it-out` told agents to read mail and calendars before saying to do so only when asked. The limit now comes first and overrides later steps. Its other findings are fixed too. A Codex review then asked for proof that the build, commit hook and CI call the drift check, so tests now run each one against a stale template. The real `check-generated-surfaces.ts` also failed on a hand-edited template
**PR Scope:** ✅ The two skills with their Cursor commands, the shared-text assembly with its drift check in build, pre-commit and CI, the rewritten `/figure-it-out`, generated files and mirrors, documentation, tests and this ticket
**Dep Drift:** ✅ Clean: no dependencies added
**Evidence limits:** Other hosts were not tried live. Tests cover the settings packaged for them, not how each host enforces explicit-only skills. The Z3 and Alloy examples and Quint's verifier were read but not run. No trial shows that the skills find more bugs than ordinary prompting
