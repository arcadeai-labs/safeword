# Verify — restore-public-test-baseline (QG3R50)

Run 2026-12-22 on branch `restore-public-baseline`, base `18085bda8` (the public repository's v3.0.3 export). Local runs and public CI on the code at `a160fc80a`.

## Verify Checklist

**Test Suite:** ✓ 12409/12409 tests pass in one clean local full run (23 skipped), with the pinned go1.25.14 and `--maxWorkers=8`; retro-relay 198/198 and retro-collector 153/153 in the same run. Three earlier full runs at the default 17 workers, under a machine load average near 10, each failed a different set of timing-sensitive tests (timeouts, reviewer deadlines, lock ordering), none in files this change touches. Public CI's full-suite jobs on `a160fc80a` passed on Node 22 and 24 (run 51152503392). Harbor: 138 tests run, OK, 6 skipped (the 4 study tests without their ticket folders, plus 2 skipped before this change).
**Gherkin:** ✅ Acceptance lane passes: 601 scenarios (601 passed), 12429 steps.
**Build:** ✅ Success (CLI, plugin and website builds).
**Lint:** ✅ Clean (eslint and Prettier through the pre-commit hook on `a160fc80a`; public CI lint, including the architecture-doc freshness check, passed on `a160fc80a`).
**Typecheck:** ✅ Clean (`tsc --noEmit`: 0 errors; mypy: no issues in 101 and 4 source files; Harbor mypy: no issues in 54 source files).
**Scenarios:** ⏭️ Skipped (task ticket, no test-definitions.md). Inline `done_when`: 4/4 met for closing. The first item's last part, Ticket closure, runs only once the PR is Ready and must pass before merge.
**Refactor:** ✅ No change warranted. The change is test plumbing and one generator fallback.
**PR Scope:** ✅ Diff matches ticket scope. Six generated architecture docs restored; two deleted tests and four trimmed checks that audited internal ticket wording; two tests moved to temporary projects; the released-file fixture and its reader replacing tag reads; the catalogue generator's tagless path and its pinned digest; the released-payload install test's skip; the Harbor study skip; and this ticket.
**Dep Drift:** ✅ Clean (no dependency manifest changes).
**Parent Epic:** N/A
**Reconcile:** N/A (no new pattern).
**Experience:** ⏭️ N/A — not persona-facing; contributors see required checks pass instead of fail.
**Surface Evidence:** ⏭️ N/A — no product surface changes.
**Evidence limits:** ⚠️ The clean local run needed 8 workers; at the default worker count this machine's load caused timing failures. Ticket closure runs only after Ready.

**Supply chain:** ✅ No known vulnerabilities (bun audit, 1164 packages; uv audit, 39 and 102 packages; govulncheck clean).

## done_when evidence

| Criterion | Evidence | Result |
| --- | --- | --- |
| Required checks that run before Ready pass on a public PR; Ticket closure passes before merge | `a160fc80a`: Dogfood parity, CLI contract and Merge ready passed, with every other check that ran (lint, harness, both full test jobs). The closing commit adds only this ticket's two files; PR readiness rechecks CI on that head before Ready. Ticket closure: checked before merge | pass for closing; Ticket closure before merge |
| Tagless catalogue check still fails on a missing release entry | With a stand-in `git` that lists no tags: intact catalogue exits 0; one 0.72.0 entry removed exits 1 on the pinned digest; with tags, the same damage exits 1 naming the file | pass |
| CI clone without release tags still fails the released-payload test | `CI=true` with a stand-in `git` listing no tags: test fails; with only v3.0.3: skips | pass |
| Repaired suites, Harbor and full suite pass locally | Six repaired suites 114/114; Harbor 138 OK; clean local full run 12409/12409 (see Test Suite) | pass |

**Quality review:** Codex (cross-agent). Intake review d6cac0dd approved the ticket. Implement review 9715d22f requested changes (the tagless catalogue check compared the 0.x records with themselves); fixed with a pinned digest, and 4a9c89d3 approved all 18 changed files. The implement exit is recorded as a maintainer-approved skip because this checkout has no base branch that shares history with the public repository. The later Harbor skip change was reviewed on its own: 95a5ca6e approved. Earlier, 880074c5 approved the PR diff.
