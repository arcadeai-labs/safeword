# Verify: catch-bypassed-edit-checks-directly (5P3F4R)

**Test Suite:** ✓ 84/84 tests pass in the two changed files, `tests/commands/codex-hook.test.ts` and `tests/integration/cursor-pretooluse-gate.test.ts`. The quick subset in `scripts/dev bun run verify:local` also passed, 1402/1402. The full suite is left to pull request CI
**Fault check:** ✅ With both faults put back, exactly the four new test cases failed and the other 80 passed. The Codex fault passed the hook's own folder as the project. The Grok fault skipped the shared gate when either option was off
**Gherkin:** ⏭️ Skipped locally: no feature file or step changed. CI runs the lane
**Build:** ✅ Success
**Lint:** ✅ ESLint and Prettier pass on both files
**Typecheck:** ✅ The root, website and OpenCode plugin type checks pass
**Scenarios:** ⏭️ Skipped: task ticket, no test-definitions.md
**Refactor:** ✅ No change warranted: the new cases reuse the helpers already in each file
**Independent review:** ✅ Codex approved the tests and ticket with no findings. It read the code and didn't run anything
**PR Scope:** ✅ Two test files and this ticket. No shipped code changed
**Dep Drift:** ✅ Clean: no dependencies changed
**Parent Epic:** N/A
**Experience:** ⏭️ N/A: tests only
**Evidence limits:** The full suite and acceptance tests had not run when this was written
