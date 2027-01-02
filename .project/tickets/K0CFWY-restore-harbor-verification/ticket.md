---
id: K0CFWY
slug: restore-harbor-verification
type: task
phase: done
status: done
created: 2027-01-01T23:58:35.488Z
last_modified: 2027-01-02T17:04:29.214Z
scope:
  - Fix local variable types and test doubles in the five Harbor files named by mypy.
out_of_scope:
  - Runtime model selection, auth or installer behavior, live trials, dependency or checker settings, changed assertions and suppressed errors.
done_when:
  - The locked Python check passes with no new exclusions, casts to Any or ignores.
  - Existing offline Harbor tests still pass with the same expectations.
---

# Restore Harbor checks for contributors

**Goal:** Make the locked Python check pass without changing Harbor behavior or hiding diagnostics.

**Why:** Twelve typing errors in five Harbor files block verification on main.

## Tests

- Reproduce on main and rerun `scripts/dev uv run --locked mypy .` after the correction.
- Run the Harbor unittest discovery lane offline. Check the model catalog, pinned artifacts, ownership, failed setup cleanup and cross-agent receipt tests.
- Review the diff for changed decisions, weakened assertions, real credential use or new suppressions.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2027-01-01T23:58:35.488Z Started: Created ticket K0CFWY
- 2027-01-01T23:58:51.000Z Main `c5728f79` reproduced 12 errors across five files in the 111-file Python check.
- 2027-01-01T23:59:23.000Z Intake approved `0480f3da-4e21-4534-92cb-bbd69d84242a`. Scope under experiments/harbor is intake/grok_auth.py, intake/run.py, intake/test_agent_cleanup.py, resolve_comparison.py and scenario/test_score.py. Before changes, `../../scripts/dev uv run --locked python -m unittest discover` from experiments/harbor passed 172 with six skips.
- 2027-01-02T00:01:04.000Z The locked mypy run passed all 111 files and Ruff passed all five changed files. Offline discovery matched the baseline with 172 passes and six skips. Reviewed all 26 inserted and 26 removed lines. No assertions, runtime decisions or audit settings changed. Removed one ineffective ignore. Independent approval `dfdb467f-6001-40e6-96fb-12c1368ecc12`.
- 2027-01-02T01:14:25.000Z Current main `222fe71f` uses `verify:local`. Verified the unchanged patch at `a897c628` with that command and the Python and dependency checks. Verification review `1fbde815-4f9c-4f0c-b80f-bc3fa16f0475` approved.
- 2027-01-02T17:04:29.214Z Checked the five Harbor files again at e6011717 before promotion. The locked type check passed all 111 files, Ruff passed and offline discovery passed 315 tests with six skips. The receipt fixture still uses the Codex reviewer from main. No imports, assertions or dependency choices changed.
