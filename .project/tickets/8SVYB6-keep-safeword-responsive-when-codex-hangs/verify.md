# Verify: keep-safeword-responsive-when-codex-hangs (8SVYB6)

Checked on `bd94c41f`. The closing commit only changes this ticket.

**Test Suite:** ✓ 467/467 tests pass in the 29 files that cover the Codex plugin code (2 more skipped), including `codex-plugin/unresponsive-codex`, `codex-plugin/migration`, `commands/migrate-codex-plugin` and `cli-protocol/lifecycle-status-observation`. The quick subset in `scripts/dev bun run verify:local` also passed, 1402/1402. The full suite is left to CI
**Regression test:** ✅ Each new behavior had a test that failed before its fix: the limits and messages, the read-only next step, and the human migration report
**End-user run:** ✅ `safeword status --offline` with a fake `codex` that never answers finished in 46 seconds, said Codex did not respond, still reported the project and Claude, and suggested `safeword codex status`. With `codex` missing it kept the install message
**Gherkin:** ✅ The 58 scenarios matching "status" pass. No feature file or step changed. The rest are left to CI
**Build:** ✅ All builds pass
**Typecheck:** ✅ The root, website and OpenCode plugin type checks pass
**Lint:** ✅ ESLint and Prettier pass
**Scenarios:** ⏭️ Skipped: task ticket, no test-definitions.md
**Refactor:** ✅ No change warranted: the error wording is one small helper beside the function that uses it
**Quality review:** ✅ Independent Codex review requested one change (`b621acf9`), then approved the fixed code with no findings (`b8d80615`)
**PR Scope:** ✅ Two source files, one test file and this ticket
**Dep Drift:** ✅ Clean: no dependencies changed
**Parent Epic:** N/A
**Evidence limits:** CI had not finished on this commit when this was written. The 3-minute limit for profile changes is a judgement, not a measurement. If `codex` is a wrapper script, the process it started may outlive the stop
