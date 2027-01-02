# Verify: judge-ready-by-the-right-checkout (NV2E8J)

Checked on `4edbbf75`. The closing commit only changes this ticket.

**Test Suite:** ✓ 1561/1561 tests pass in the 63 files that cover the changed hooks. The quick subset in `scripts/dev bun run verify:local` also passed, 1440/1440. The full suite was not run locally; CI runs it
**Regression tests:** ✅ The new tests failed on the old code and pass now
**Shell comparison:** ✅ On 12,000 generated commands, the check never missed a folder where real bash would run the command. In about one in five it also checked an extra folder, which can only cause a refusal
**End-user run:** ✅ Ran the real Claude hook against live GitHub data for five commands, without running the commands themselves
**Gherkin:** ⏭️ Skipped locally: no feature file or step changed. CI runs the lane
**Build:** ✅ All builds pass
**Typecheck:** ✅ The root, website and OpenCode plugin type checks pass
**Lint:** ✅ ESLint and Prettier pass on the changed tests
**Scenarios:** ⏭️ Skipped: task ticket, no test-definitions.md
**Refactor:** ✅ Completed in `4fb5eb4b`: one set of shell rules replaced separate `cd` cases
**Quality review:** ⚠️ The last independent Codex review requested changes for two rare `cd` cases. They are recorded as limits in the ticket, not fixed. All earlier findings are fixed
**PR Scope:** ✅ The Ready check, the Codex feature-close check, their tests and generated copies, and this ticket
**Dep Drift:** ✅ Clean: no dependencies changed
**Evidence limits:** One setup step timed out twice during large runs on a busy machine, and passed alone and in the final run
