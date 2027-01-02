# Verify: catch-bypassed-edit-checks-directly (5P3F4R)

**Test Suite:** ✓ 84/84 tests pass in the two changed files, `tests/commands/codex-hook.test.ts` and `tests/integration/cursor-pretooluse-gate.test.ts`. The quick subset in `scripts/dev bun run verify:local` also passed, 1402/1402. The full suite is left to pull request CI
**Fault check:** ✅ With both faults put back, exactly the four new test cases failed and the other 80 passed. Each fault was a temporary edit, reverted afterwards:

- Codex, `src/commands/codex-hook.ts`: `CLAUDE_PROJECT_DIR: projectDirectory` became `process.cwd()`. Both cases then got an empty reply, which allows the edit
- Grok, `templates/hooks/grok/pre-tool-quality.ts`: the adapter read `.safeword/config.json` itself and allowed the edit if `designApprovalGate` or `architectureReviewGate` was false. Both cases then got `allow` instead of `deny`

**Recheck after loosening the Codex wording check:** ✅ 84/84 pass without the faults. With the Codex fault, both Codex cases fail again. The Grok cases didn't change
**Gherkin:** ⏭️ Skipped locally: no feature file or step changed. CI runs the lane
**Build:** ✅ Success
**Lint:** ✅ ESLint and Prettier pass on both files
**Typecheck:** ✅ The root, website and OpenCode plugin type checks pass
**Scenarios:** ⏭️ Skipped: task ticket, no test-definitions.md
**Refactor:** ✅ No change warranted: the new cases reuse the helpers already in each file
**Independent review:** ✅ Codex approved the loosened tests with no findings. An earlier pass asked for the fault results and helper code, which were then supplied. It read the code and didn't run anything
**PR Scope:** ✅ Two test files and this ticket. No shipped code changed
**Dep Drift:** ✅ Clean: no dependencies changed
**Parent Epic:** N/A
**Experience:** ⏭️ N/A: tests only
**Evidence limits:** The full suite and acceptance tests had not run when this was written
