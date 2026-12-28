# Verify: let-worktrees-run-tests-in-parallel (QJB3C3)

## Verify Checklist

**Test Suite:** ✓ `scripts/dev bun run test tests/test-runner-lock.test.ts`: 57 passed, 1 skipped (the letter-case test skips where paths are case-sensitive). Before the fix (6312a4cb64), the new cross-checkout test failed: a zero-wait run in a second checkout exited 75 (lock busy). New tests: different checkout roots run in parallel with a zero wait. Runs in one checkout still take turns, including when that checkout is reached through a symlink or a path with different letter case. Default-path reaping tests now target the per-checkout path.
**Full suite:** ⚠️ Solo run on macOS (18 cores, `GIT_CEILING_DIRECTORIES` unset, kept awake): 59.3 min, 13,784 passed, 3 failed, 18 skipped. Other sessions ran tests during about 28 of those minutes. The 3 failures are host-contract tests that run real host programs: OpenCode propagation (120 s timeout), Codex context runtime (89 s), and one Codex startup fallback check that also fails in every run below. CI is green.
**Concurrent full suites:** ⚠️ Two full suites at once in two checkouts of the same commit: 85.0 and 86.2 min, each 13,781 passed, 6 failed. That is about 44% slower per run than solo, while two runs finished in 86 min instead of about 119 min back to back. The lock itself caused no failure. Failures seen only when concurrent: 120 s timeouts in Cursor CLI propagation (2 tests, both runs) and Codex propagation (2 tests, then 1). All extra failures are timeouts in real-host tests, so this load makes those tests fail more often.
**End-user run:** ✅ While another worktree held the old machine-wide lock, `SAFEWORD_TEST_LOCK_MAX_WAIT_MS=0 scripts/dev bun run test tests/schema.test.ts` in a worktree with this change started at once and passed 38/38. The other run's lock was untouched.
**Scope discovery:** ✅ The old machine-wide lock protected no other shared resource. The home-folder reviewer fixture uses `mkdtemp` and removes only its own folders. Each worktree has its own `node_modules` snapshot cache. Pre-push runs vitest directly without the lock. With `realpath` removed from `defaultLockDirectory`, the symlink and letter-case tests both fail (both run under `--preserve-symlinks-main`).
**Formal check (complete enumeration):** ✅ Rule: two runs share a lock exactly when they are in the same directory (same device and inode). `evidence/lock-key-enumeration.mjs` checks all 529 pairs of 23 spellings: plain, `..`, trailing slash, symlink, chained symlink, symlinked parent, unicode, spaces and different letter case. With the JS `realpathSync`, 38 same-checkout pairs got different locks, all letter-case variants. With `realpathSync.native`: 0 same-checkout pairs split, and 0 different-checkout pairs share a lock. Control: with raw spellings as keys, 92 pairs split. Limits: the 64-bit hash could collide by chance, with odds of about n²/2⁶⁵ (≈3e-14 for 1,000 checkouts). Only one macOS APFS volume was tested; Windows and network mounts were not. The lock protocol itself is unchanged and keeps its existing race tests.
**Gherkin:** ⏭️ N/A: test-runner script, no scenarios
**Build:** ✅ Wrapper rebuilt dist/ during the runs above
**Lint:** ✅ Clean (pre-commit eslint/prettier)
**Scenarios:** ⏭️ Skipped: task ticket, no test-definitions.md
**Refactor:** ✅ No change warranted: one exported path helper, one call site
**PR Scope:** ✅ Runner, lock config helper and its types, lock tests, the AGENTS.md test rule, this ticket
**Dep Drift:** ✅ Clean: no dependencies added
**Reconcile:** ✅ Restores a per-checkout key; SAFEWORD_TEST_LOCK_DIR keeps an opt-in shared lock
**Experience:** ⏭️ N/A: not persona-facing
**Surface Evidence:** ⏭️ N/A: no affected surfaces declared
**Quality review:** ✅ A cross-agent review approved the change with no findings, before and after the unreachable `ENOENT` fallback was removed. The Node v26 fs docs confirm the plain `realpath` performs "no case conversion". Neither function is deprecated, and `--preserve-symlinks-main` is allowed in `NODE_OPTIONS`.
**Main risk:** This reverses a deliberate one-at-a-time rule that protected CPU and memory. Several worktrees can now run full suites at once.
