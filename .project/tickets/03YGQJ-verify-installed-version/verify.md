# Verify the installed Safeword version

Checked on 2026-12-31 UTC in the isolated checkout based on `e0d9bf14`.

## Verify Checklist

**Test Suite:** ❌ 16 failures in the full CLI suite.
**Gherkin:** ✅ 538 scenarios, 11,141 steps and 47 proof checks passed.
**Build:** ✅ The package, website and Go builds passed.
**Lint:** ✅ Repository lint passed with an 8 GB Node heap after the default heap ran out. Prettier passed on both changed TypeScript files.
**Typecheck:** ❌ Python reported 12 errors in five unchanged files.
**Scenarios:** The task's inline checks passed. No feature ledger.
**Refactor:** Extracted the version check and reused the existing safe file reader.
**PR Scope:** ✅ Only the installer, setup tests and this task's records changed.
**Dep Drift:** ⚠️ No package or lockfile changes. Existing dependency docs omit packages including `jsonc-parser` and `mdast-util-from-markdown`.
**Parent Epic:** N/A.
**Reconcile:** The existing installation schema decides where the file is required.
**Experience:** Walked a contributor through offline setup. A successful install adds no steps. Recovering from a bad write is the hardest step. The error identifies the file and the result lists changes already made.
**Surface Evidence:** All 57 focused tests passed across three files, including offline CLI installs and direct setup checks.
**Evidence limits:** No live editor, CI or published release test. The full local run exited 1.

## Full local verification before commit

The CLI suite passed 12,374 tests, failed 16 and skipped 16. The relay passed 198
with one skip. The collector passed all 153. Harbor ran 161 offline tests with six
skips and no failures. The Go checker had no tests.

Five failures came from the headless qualification runner refusing uncommitted changes
before it could check the fixtures. The other 11 involved reviewer selection, timing,
process cleanup and grader fixtures across six files. One fallback command probe also
failed in one of ten isolated attempts. The fixture in
`packages/cli/tests/review/surface-parity.test.ts:262` substitutes logging scripts
for Bun and Bunx, so this probe runs without the installer.

TypeScript and Astro passed. Nine Python errors were in three CLI test helpers and three were in Harbor's
`intake/test_agent_cleanup.py` and `scenario/agent.py`. The separate workflow routing
type check passed. Bun reported 14 dependency findings, including two high for `ws`.
The Python audits reported none. Go reported no affected calls. The Python files,
dependency manifests and locks match the starting revision.

Keep verification open. Rerun the failed files serially and check the five
qualification cases on a clean commit before drawing conclusions about them.

## Reproduce

```sh
scripts/dev bun run --cwd packages/cli test tests/cli-protocol/setup-convergence.test.ts tests/integration/check-version-sync.test.ts tests/lifecycle/project-version-retirement.test.ts
scripts/dev bun scripts/check-version-sync.ts
```

The installer at `e0d9bf14` incorrectly accepted seven of eight offline cases where the version
was removed or replaced after setup wrote it. After the fix, all eight refused the faulty
installation. A matching package dependency could not hide a missing required file.

The cloud test workflow requires the file. With development sources at 0.1.0 and 999.0.0,
the 3.0.4 installer recorded 3.0.4 and left the source versions alone. Plugin-only setups
that omit the file by design still succeed, preserving the behavior of PZ3KSC.

The installer uses its build version or falls back to its own package version
(`packages/cli/src/version.ts`). The file-specific error
applies when the rest of the installation remains present. If all installation output
disappears, setup still fails with the general configuration error.

The check runs at the end of setup. It does not monitor later edits, compare a branch's
version with a developer's plugin, or rewrite release tags.
