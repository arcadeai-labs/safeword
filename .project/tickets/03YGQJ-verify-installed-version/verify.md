# Verify the installed Safeword version

## Focused recheck on 2026-12-31 UTC

After rebasing onto `06f5c23c`, 53 of 55 tests passed. The two failures expected
the retired cloud workflow to require a version file. Both now use copied Claude
hooks, which still read the file. The installer and assertions are unchanged.

All 55 tests across the three files below passed offline. Main removed two
cloud workflow cases from `project-version-retirement.test.ts`, reducing the
previous count of 57 to 55. CLI typechecking, ESLint, Prettier and the version
sync check passed. The full suite was not repeated after the rebase.

## Verify Checklist

**Before the rebase:** This checklist and the two runs below describe the earlier checkout based on `e0d9bf14`.

**Test Suite:** ❌ The full CLI run had 16 failures. Fifteen passed on ordinary reruns. One passed only with networking off and vendor commands unavailable.
**Gherkin:** ✅ 538 scenarios, 11,141 steps and 47 proof checks passed.
**Build:** ✅ The package, website and Go builds passed.
**Lint:** ✅ Repository lint passed with an 8 GB Node heap after the default heap ran out. Prettier passed on both changed TypeScript files.
**Typecheck:** ❌ Python reported 12 errors in five unchanged files.
**Scenarios:** The task's inline checks passed. No feature ledger.
**Refactor:** Extracted the version check and reused the existing safe file reader.
**PR Scope:** ✅ Only `project-install.ts`, `setup-convergence.test.ts` and this task's records changed.
**Dep Drift:** ⚠️ No package or lockfile changes. Existing dependency docs omit packages including `jsonc-parser` and `mdast-util-from-markdown`.
**Parent Epic:** N/A.
**Reconcile:** The existing installation schema decides where the file is required.
**Experience:** Walked a contributor through offline setup. A successful install adds no steps. Recovering from a bad write is the hardest step. The error identifies the file and the result lists changes already made.
**Surface Evidence:** Before rebasing, all 57 focused tests passed across three files.
**Evidence limits:** No live editor, CI or published release test. The full local run exited 1.

### Full local verification before commit

The CLI suite passed 12,374 tests, failed 16 and skipped 16. The relay passed 198
with one skip. The collector passed all 153. Harbor ran 161 offline tests with six
skips and no failures. The Go checker had no tests.

Five failures came from the headless qualification runner refusing uncommitted changes
before it could check the fixtures. The other 11 involved reviewer selection, timing,
process cleanup and grader fixtures across six files. One of those 11, the fallback
command probe, also failed in one of ten isolated attempts. The fixture in
`packages/cli/tests/review/surface-parity.test.ts:262` substitutes logging scripts
for Bun and Bunx, so this probe runs without the installer.

TypeScript and Astro passed. Nine Python errors were in three CLI test helpers and three were in Harbor's
`intake/test_agent_cleanup.py` and `scenario/agent.py`. The separate workflow routing
type check passed. Bun reported 14 dependency findings, including two high for `ws`.
The Python audits reported none. Go reported no affected calls. The Python files,
dependency manifests and locks match the starting revision.

### Clean checkout at `112d8bbd`

Commit `112d8bbd` adds this fix to `e0d9bf14`. Both reruns used one Vitest worker.

- **81 of 82 passed.** Ten of the 11 failures cleared across `surface-parity`,
  `isolated-grader-transport`, `codex-wiring-calibration`, `review-process-cleanup`,
  `degraded-explanation` and `self-contained-agent-workflows`.
- **75 of 76 passed.** This run repeated `self-contained-agent-workflows` alongside
  `headless-qualification` and the three files in the reproduction command below.
  All five previously blocked cases and all 57 focused tests passed.

The same OpenCode test failed in both runs. It expected Codex but reported Claude.
The fixture in `packages/cli/tests/integration/self-contained-agent-workflows.test.ts:386`
substitutes a Codex executable and inherits the rest of the search path. OpenCode
prefers Claude when available (`packages/cli/src/review/policy.ts:35`). Claude was
installed on this Mac. The logs do not establish whether those calls incurred charges.

With networking disabled and vendor commands excluded from the search path,
all 10 tests in that file passed without changing the assertions or timeouts.
Keep verification open. The ordinary run still exposes the reviewer selection issue,
and the Python type errors and dependency findings remain unresolved.

## Reproduce

```sh
scripts/dev bun run --cwd packages/cli test tests/cli-protocol/setup-convergence.test.ts tests/integration/check-version-sync.test.ts tests/lifecycle/project-version-retirement.test.ts
scripts/dev bun scripts/check-version-sync.ts
```

The installer at `e0d9bf14` incorrectly accepted seven of eight offline cases where the version
was removed or replaced after setup wrote it. After the fix, all eight refused the faulty
installation. A matching package dependency could not hide a missing required file.

Projects with copied Claude hooks require the file. With development sources at 0.1.0 and 999.0.0,
the 3.0.4 installer recorded 3.0.4 and left the source versions alone. Plugin-only setups
that omit the file by design still succeed, preserving the behavior of PZ3KSC.

The installer uses its build version or falls back to its own package version
(`packages/cli/src/version.ts`). The file-specific error
applies when the rest of the installation remains present. If all installation output
disappears, setup still fails with the general configuration error.

The check runs at the end of setup. It does not monitor later edits, compare a branch's
version with a developer's plugin, or rewrite release tags.
