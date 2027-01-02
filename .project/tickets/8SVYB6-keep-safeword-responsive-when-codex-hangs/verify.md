# Verify: keep-safeword-responsive-when-codex-hangs (8SVYB6)

Checked on `cfa2d986`. The closing commit only changes this ticket.

**Test Suite:** ✓ 471/471 tests pass in the 29 files that cover the Codex plugin code (2 more skipped), including `codex-plugin/unresponsive-codex`, `codex-plugin/migration`, `commands/migrate-codex-plugin` and `cli-protocol/lifecycle-status-observation`. The quick subset in `scripts/dev bun run verify:local` also passed, 1402/1402. The full suite is left to CI
**Regression test:** ✅ Each new behavior had a test that failed before its fix: the limits and messages, the read-only next step, the human migration report, and uncertain profile changes
**End-user run:** ✅ `safeword status --offline` with a fake `codex` that never answers finished in 46 seconds, said Codex did not respond, still reported the project and Claude, and suggested `safeword codex status`. With `codex` missing it kept the install message
**Gherkin:** ✅ The 81 scenarios matching "Codex" or "status" pass. No feature file or step changed. The rest are left to CI
**Build:** ✅ All builds pass
**Typecheck:** ✅ The root, website and OpenCode plugin type checks pass
**Lint:** ✅ ESLint and Prettier pass
**Scenarios:** ⏭️ Skipped: task ticket, no test-definitions.md
**Refactor:** ✅ No change warranted: the new helpers are small and sit beside the code that uses them
**Quality review:** ✅ Independent Codex review requested two changes (`b621acf9`, `44c4b08d`), then approved this code with no findings (`df46e64b`). Cursor Bugbot made two comments: one fixed, one accepted as a limitation
**PR Scope:** ✅ Three source files, one test file and this ticket
**Dep Drift:** ✅ Clean: no dependencies changed
**Parent Epic:** N/A
**Evidence limits:** CI had not finished on this commit when this was written. The 3-minute limit for profile changes is a judgement, not a measurement. If `codex` is a wrapper script, the process it started may outlive the stop
