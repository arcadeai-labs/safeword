# Review of removed and renamed files

## Verify Checklist

**Test Suite:** On the branch with the removal fix, seven review and hook files passed 340 tests with one skip. They cover unstaged, staged and committed moves, missing paths, binary files and restored files. A separate capture check found all 16 removed paths on this branch.

**Gherkin:** All 482 acceptance scenarios and 9,037 steps passed on the rerun, including the four previously failing cases.

**Build:** The CLI build passed before the review tests.

**Lint:** Changed-file checks and the repository commit hooks passed.

**Typecheck:** CLI TypeScript passed. The combined repository still has Python errors present on main.

**Scenarios:** In a disposable Git checkout a real Claude review of a rename produced an implementation stamp. Restoring the old path made that review stale. A separate boundary check accepted 262,144 bytes and refused 262,145 bytes.

**Refactor:** The same review packet and receipt flow now carries the removed file's original text and its deletion status. Its replacement still needs coverage.

**PR Scope:** ✅ PR #123 covers review capture, target selection, receipts, the prompt, tests and generated copies. No piggybacked changes. Combined-branch runs in this record predate the split.

In a nested checkout, the trusted status lookup lost the event revision and rejected the release target. Forwarding the GitHub revision made dispatch and status resolve the same release commit. The filtered environment still excludes unrelated variables.

**Dep Drift:** The removal fix changed no dependency. The combined branch has the same 12 Bun advisories as main.

**Parent Epic:** N/A

## Independent review

Claude approved the 16-file change in review `92320339-284b-4df5-bce7-949c3f288e30`. The review raised checks about the CI base, the size limit and generated prompts. The CI base selection reads the event from the process environment. The file boundary passed the separate check above. The generated surface check passed, including the lifecycle fixture. The committed plugin releases remain unchanged.

The live move was reviewed separately in `15fed200-04aa-4aba-8f5e-3655b95c8bfd`. Neither review covers the combined branch. Binary files, unresolved versions of the same path, paths with an unavailable base and files above the size limit still fail verification.

The acceptance run exposed an extra empty field on three ordinary review responses and a lockfile scenario that did not supply the current Git base. Commit `82b41bff` emits the removal field only when needed. The scenario now derives and checks its own base. Claude approved the response and scenario update in `8c70771a-dddd-4c69-a39a-a2311285be5f`. I then added the suggested assertions that the base exists and matches the receipt. The original exact-key assertions remain in place.
