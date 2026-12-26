# Verify: Rust and Go check plans (ARS2EV and CCP8R8)

Checked on 2026-12-26 on public `main` at `0d286e2369` plus this change. Both tickets ship in one pull request, so this record covers both.

## Verify Checklist

**Test Suite:** ✓ 11915/11915 tests pass (14 skipped) in one run
**Gherkin:** ✅ Acceptance lane passes, 551 of 551 scenarios
**Build:** ✅ Success
**Lint:** ✅ Clean
**Typecheck:** ✅ TypeScript is clean. ⚠️ The local Python check reports 9 missing annotations in three test helpers that are already on `main`. This change does not touch them, and CI does not run that check
**Scenarios:** ⏭️ Skipped — tasks with inline tests
**Refactor:** ✅ No change warranted — one small helper beside its only caller
**PR Scope:** ✅ Diff matches the two tickets' scope
**Dep Drift:** ✅ Clean, no dependency changes
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation
**Experience:** ✅ No new friction. Walked a developer with a Rust command-line app through `safeword project verify`; worst step = nextest older than 0.9.75 rejects the new flag; new steps vs before = 0
**Surface Evidence:** ✅ Plans were run with real tools, below
**Evidence limits:** ⚠️ Not tested on Windows, or with nextest older than 0.9.75. The dependency check reports three moderate notices already on `main`.

## Real tool runs

The plan each version produced was run with cargo 1.98.1, nextest and Go 1.25.14. The number is the exit code.

| Project                                                    | `main`                  | This change             |
| ---------------------------------------------------------- | ----------------------- | ----------------------- |
| Rust command-line app, tests pass                          | 101                     | 0                       |
| Rust app with no tests                                     | 4                       | 0, with a warning       |
| Rust workspace, broken doc test outside the default member | 0                       | 101                     |
| Ordinary Rust library                                      | 0                       | 0                       |
| Go workspace in a folder with a space, tests pass          | 1                       | 0                       |
| Go workspace, tests                                        | 0                       | 0                       |
| Go workspace, security scan                                | 1, "no go.mod file"     | 0, both modules scanned |
| Single Go module, tests and scan                           | 0                       | 0                       |
