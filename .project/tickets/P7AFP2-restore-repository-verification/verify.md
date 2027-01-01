# Restore local verification for contributors

Verified commit `76b7ed0c` against `588d98a2` on macOS, 2026-12-31 UTC.

## Verify Checklist

**Test Suite:** ✓ 12489/12489 tests pass among executed cases. CLI 11,983 passed and 32 skipped. Relay 198 passed and one skipped. Collector 153 passed. Harbor 155 passed and six skipped. The Go checker has no test files.
**Gherkin:** ✅ 479 scenarios, 8,982 steps and 45 additional proof checks passed.
**Build:** ✅ Package, website and Go builds passed.
**Lint:** ✅ Repository lint with an 8 GB Node heap, Python lint and formatting, Prettier and Git whitespace checks passed.
**Typecheck:** ✅ TypeScript, website, 110 Python files and the separate four-file routing check passed.
**Scenarios:** All three inline ticket checks passed. This task has no feature ledger.
**Refactor:** No further change warranted. Removed an ineffective type suppression and used the existing configuration constant directly.
**PR Scope:** ✅ Reviewed the complete diff against main. Only the five Python files, workspace manifest, generated lockfile and ticket records changed.
**Dep Drift:** Existing documentation gaps include jsonc-parser and mdast-util-from-markdown. No direct dependency added. The full Bun audit found zero issues in 1,335 packages. Both uv audits and pip-audit passed. The Go scanner found no affected calls but reported findings outside the call graph.
**Parent Epic:** N/A.
**Reconcile:** Uses existing workspace overrides and the project's strict type settings.
**Experience:** Walked a contributor through frozen installation and the two failing commands. The slowest step is the full suite. No new steps.
**Surface Evidence:** The native terminal reader returned the child output and status. Three focused host suites passed 51 tests. GitHub ran the Harbor harness and both Node versions.
**Evidence limits:** No live agent or credential tests. The full local run excluded installed vendor commands from the inherited search path. The package lock delayed the focused run once before any tests started. The subsequent run completed normally.

## Reproduction and compatibility

On the original main, `scripts/dev uv run --locked mypy .` reported 12 errors. The unfiltered `scripts/dev bun audit` reported eight moderate and four low findings. On the repair, `scripts/dev bun install --frozen-lockfile` and both checks passed. The full Safeword verification sequence exited zero.

The glob override moves consumers of versions 10 and 13 to 15. Tested OpenCode's asynchronous and synchronous searches, positive and negative matches, npm workspace discovery, nested CSS and a tar round trip in temporary directories. Both Node import and require paths through rimraf removed only the matched directories. Recheck this override when upgrading the consuming packages.
