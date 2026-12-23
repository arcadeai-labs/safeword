# Verify — stop-red-review-dedup-test-flake (F8F7N9)

Run 2026-12-23 on branch `fix-flaky-red-review-dedup-test`, commit `3b1f6e4`, based on `main` at `ac54795`. Node 24.18.1 on macOS.

## Verify Checklist

**Test Suite:** ✓ 109/109 tests pass in `packages/cli/tests/review/job.test.ts`, the only code file changed. The full suite was not run locally. CI on arcadeai-labs/safeword#42 runs it on Node 22 and 24, and the merge queue requires it on the final commit.
**Gherkin:** ⏭️ Skipped locally: no scenario or product code changed. CI runs the acceptance lane.
**Build:** ✅ Success (the CLI package, built by the test runner before each run).
**Lint:** ✅ Clean (`eslint` and `prettier` on the changed file, `markdownlint` on the ticket, pre-commit hooks).
**Typecheck:** ✅ Clean (`tsc` for the CLI package, which includes its tests).
**Scenarios:** ⏭️ Skipped (patch ticket, no test-definitions.md). Inline `done_when`: 5/5 met.
**Refactor:** ✅ No change warranted. The fix sits in the shared fake worker, and the five waits reuse the `vi.waitFor` pattern already in the file.
**PR Scope:** ✅ Diff matches ticket scope. One test file and this ticket; no product code, time limit or other test file changed.
**Dep Drift:** ✅ Clean (no dependency manifest changes).
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation.
**Experience:** ⏭️ N/A (test-only change, not persona-facing).
**Surface Evidence:** ⏭️ N/A (no affected product surface).
**Evidence limits:** ⚠️ See below.

## Forced-delay results

The delays came from preload scripts that are not part of this change.

| Condition                                                          | Before                                   | Final version |
| ------------------------------------------------------------------ | ---------------------------------------- | ------------- |
| Launcher paused before saving the worker's ID, every review        | 58 of 109 fail (first version)           | 109/109       |
| Launcher paused 400 ms after spawn, and worker takes 600 ms to exit | 5 of 109 fail (second version)           | 109/109       |
| Worker takes 600 ms to exit, normal launcher, the five exposed tests | 5 of 5 fail (first version)             | 5/5           |
| Launcher paused 25 s after spawn, original test                    | fails (third version, with a retry limit) | passes        |
| Normal timing                                                      | 109/109                                  | 109/109       |
| Normal timing, original test repeated                              | not run                                  | 25/25         |
| Launcher dies before registering the worker                        | not run                                  | worker exits about 3 ms later, publishes nothing |

On `main`'s version, the original test fails 5 of 5 with the launcher paused 400 ms after spawn, at CI's line and with CI's error.

**Evidence limits:**

- The CI logs do not show the saved process ID, so the link to the two public failures is inferred from the identical line and error.
- The five exposed tests with a slow exit and a normal launcher were rerun on the third version. The final version changed only the wait's stopping rule, and the whole file passes on it with a slow launcher and the same slow exit.

**Audit:** Audit passed (diff-scoped against `ac54795`: no dependency violations; one test file changed).

**Quality review:** Codex (cross-agent) approved the final test file with no findings (f762d9de-5313-41b0-b086-112f4cf142c8). An earlier Codex review (aad980af-9451-4d71-90d9-1824550da896) asked for the retry limit to go, and it did.
