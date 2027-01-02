# Verify: run-main-tests-alongside-host-contract-tests (HCQT7E)

Checked on `3d17fc0b`. The closing commit only adds this ticket.

**Test Suite:** ✓ 47/47 tests pass in the eight files that cover `ci.yml`: `ci-merge-queue`, `ci-bdd-workflow`, `ci-parity-gate`, `default-test-install-boundary`, `dogfood-source-worktree`, `integration/remaining-hooks-follow-project`, `opencode/conformance-ci` and `scripts/generate-reasoning`. The quick subset in `scripts/dev bun run verify:local` also passed, 1402/1402. CI ran the full suite on Node 22 and 24 and passed
**Regression test:** ✅ The new test in `ci-merge-queue.test.ts` failed against main's workflow and passed after the change
**End-user run:** ✅ In [CI run 53258850624](https://github.com/arcadeai-labs/safeword/actions/runs/53258850624), `test` started together with the host contract jobs. Before, it started 8.2 to 10.7 minutes in
**Gherkin:** ⏭️ Skipped locally: no feature file or step changed. CI ran the lane and passed
**Build:** ✅ All builds pass
**Typecheck:** ✅ The root, website and OpenCode plugin type checks pass
**Lint:** ✅ ESLint, Prettier and actionlint pass
**Scenarios:** ⏭️ Skipped: task ticket, no test-definitions.md
**Refactor:** ✅ No change warranted: one workflow line removed and a four-line test added
**Merge gate:** ✅ Ran the real `merge-ready` script against all 26,325 combinations of job outcomes. The result is the same before and after this change. A deliberately broken gate was caught. This assumes GitHub's documented `needs` and `if` rules and does not model partial reruns
**Quality review:** ✅ Independent Codex review approved `3d17fc0b` with no findings
**PR Scope:** ✅ `.github/workflows/ci.yml`, its regression test and this ticket
**Dep Drift:** ✅ Clean: no dependencies changed
**Evidence limits:** The first CI attempt failed when host contract shard 9/9 on Node 22 hit 60-second timeouts, with no failed assertions. It passed when rerun. The total time saved rests on one earlier run of 24.1 minutes, against 27.9 to 37.2 before
