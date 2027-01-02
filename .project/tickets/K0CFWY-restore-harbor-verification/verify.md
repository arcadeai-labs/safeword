# Restore Harbor checks for contributors

## Verify Checklist

Verified `a897c628` locally against `222fe71f` on 2027-01-02 UTC.

**Test Suite:** ✓ 2,125 tests passed and seven skipped in `scripts/dev bun run verify:local`. CLI quick tests passed 1,602, collector 153, relay 198 with one skip and Harbor 172 with six skips. Offline Harbor discovery matched the before-change counts. It covers catalog selection, release pins, login ownership, cleanup on failure and receipt attribution.
**Gherkin:** No feature or step changes. Full and acceptance suites remain for CI on this commit. On the earlier base, all 479 scenarios passed. The full run there had one npm network timeout. The unchanged setup-hooks file passed all 14 tests on retry.
**Build:** ✅ Local verification passed.
**Lint:** ✅ Locked Ruff checks on the five affected files and Git whitespace checks passed.
**Typecheck:** ✅ `scripts/dev uv run --locked mypy .` went from 12 errors in five files to none in 111 files. Package, website and OpenCode checks passed.
**Scenarios:** All inline task checks passed.
**PR Scope:** ✅ The five Harbor Python files and this task's records are the entire diff. Separate Grok and Antigravity variables keep their own types. Cleanup uses a scoped test double. The receipt fixture still checks both authors. No assertion, policy, model or dependency changes. One ineffective ignore removed.
**Dep Drift:** No dependency changes. The repository dependency plan passed, including both uv audits and pip-audit. Go reported no affected calls, with one finding in imported packages and 19 in required modules.
**Parent Epic:** N/A.
**Quality review:** Independent implementation review `dfdb467f-6001-40e6-96fb-12c1368ecc12` approved the same five files before the base update. Their contents did not change during the rebase.
