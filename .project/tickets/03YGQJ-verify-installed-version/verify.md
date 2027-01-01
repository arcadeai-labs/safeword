# Verify the installed Safeword version

## Verify Checklist

Verified `7b4b89d8` on macOS on 2027-01-01 UTC after merging main
(`0c8ce883`, including #125 and #117) in `ba894630`.

**Test Suite:** ✓ 12499/12499 tests pass among executed cases. CLI 11,993 passed and 32 skipped. Relay 198 passed and one skipped. Collector 153 passed. Harbor 155 passed and six skipped. The Go checker has no test files.
**Gherkin:** ✅ 479 scenarios, 8,982 steps and 45 additional proof checks passed.
**Build:** ✅ Package, website and Go builds passed.
**Lint:** ✅ Repository lint with an 8 GB Node heap, Prettier and Git whitespace checks passed.
**Typecheck:** ✅ TypeScript, website, 110 Python files and the separate four-file routing check passed.
**Scenarios:** The task's inline checks passed. No feature ledger.
**Refactor:** Reused the safe version reader and isolated the Codex setup suggestion rule.
**PR Scope:** ✅ Compared with `0c8ce883`, only installer behavior, its tests, a stale test comment and this task's records changed.
**Dep Drift:** No dependency changes here. Existing dependency docs omit `jsonc-parser` and `mdast-util-from-markdown`. Bun found no issues in 1,335 packages. Python audits passed. Go found no calls to affected code, with one finding in imported packages and 19 in required modules.
**Parent Epic:** N/A.
**Reconcile:** The schema decides whether the project needs the file. A package dependency cannot substitute for a required file.
**Experience:** Ran offline setup as a developer with no agents selected. A successful install adds no steps. Recovery is hardest because some files already changed. The failed result lists completed changes, identifies the version file and points to `safeword doctor --verbose` before a retry. A successful changed install can still suggest Claude even with no agents selected. This fix only changes failure guidance.
**Surface Evidence:** 112 focused tests passed across five suites. Checked the built CLI in 13 fresh projects, including terminal and JSON output.
**Evidence limits:** No live editor, model trial or release test. The check runs at setup completion. It cannot detect later edits or change an existing tag.

## Reproduce

On a clean checkout with the pinned tools and Safeword 3.0.4 installed, use
`scripts/dev bash` to run the full [verification block](../../../packages/cli/codex-plugin/skills/verify/SKILL.md#L104-L238)
in one invocation. It resolves the build, test, type and audit commands. Run
`NODE_OPTIONS=--max-old-space-size=8192 scripts/dev bun run lint` separately.
For the focused checks, run the following offline with vendor commands off PATH.

```sh
scripts/dev bun run --cwd packages/cli test --maxWorkers=1 tests/cli-protocol/setup-convergence.test.ts tests/integration/check-version-sync.test.ts tests/lifecycle/project-version-retirement.test.ts tests/cli-protocol/result.test.ts tests/lifecycle/codex-project-selection.test.ts
```

At `e0d9bf14`, installation incorrectly succeeded in seven of eight cases where
a test adapter removed or replaced the file after setup wrote it. All eight now fail
and preserve the record of completed changes. All eight also exposed misleading
follow-up guidance before the recovery fix. They now check the diagnostic command
and the absence of a Codex setup message.

For the manual controls, run the built CLI with
`install --agents=none --offline --no-input --no-modify --json` in temporary projects.
With copied Claude hooks, both missing and older files became 3.0.4 for each source
version (0.44.8 and 812.0.3). The sources stayed intact. Both plugin-only cases
ended without a version file. A newer installed version survived a refused downgrade.

In six more projects with a matching dependency, a separate observer removed
the required file or replaced its contents with 2.17.43 or invalid text after the
write. Each fault produced exit 1 and the diagnostic command in both terminal and
JSON output. Retrying the three terminal cases with the original options succeeded.
If all installation output disappears, the general configuration error still applies.

## Earlier failures and resolution

On 2026-12-31 the first CLI run had 16 failures. Five checks required a clean
commit. Of the other 11, ten passed on a clean rerun, including timing and process
checks. The OpenCode test kept selecting the installed Claude over the Codex
fixture. The logs cannot establish whether those earlier calls incurred charges.
The test passed with vendor commands excluded. #117 isolated the reviewer fixture.

Python reported 12 errors in five unchanged files and Bun reported 14 findings,
including two high findings for `ws`. #125 repaired the remaining shared failures.
After rebasing onto `06f5c23c`, two of 55 focused checks still used a retired
cloud workflow. Both passed with copied Claude hooks, which require the file.
The full clean run above supersedes those earlier results.
