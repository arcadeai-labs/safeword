# Verify: Rust and Go check plans (ARS2EV and CCP8R8)

Checked on 2026-12-26 on public `main` at `0d286e2369` plus this change. Both tickets ship in one pull request, so this record covers both.

## Verify Checklist

**Test Suite:** ✓ 11915/11915 tests pass (14 skipped) in one run, before the last fix below. After it, all 179 test-plan tests pass, and CI runs the full suite on the final commit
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
| App workspace, broken doc test in `vendor/`, listed as a member | 101 | 101 |
| Same, listed as `vendor/*` | 101 | 101 |
| Same, reached only by a path dependency | 101 | 101 |
| App workspace, passing doc test in `vendor/` | 0 | 0 |
| Workspace of apps listing `.` and `./cli` | 101 | 0 |
| App using a `vendor/` library, no workspace | 101 | 0 |
| Workspace of apps, some of them in `vendor/` | 101 | 0 |
| Workspace whose only library is excluded | 101 | 0 |
| Broken doc test behind another `vendor/` crate | 101 | 101 |
| Broken doc test in a symlinked member | 101 | 101 |
| Broken doc test in a member listed as `vendor/[ab]` | 101 | 101 |

## Last fix

Cursor Bugbot found that a library in a folder Safeword's search skips, such as `vendor/`, lost its documentation tests when every other crate was an app. `main` runs them. Fixing that by following Cargo's workspace rules in our own code left more gaps, which Codex and Bugbot found: excluded members, libraries behind another vendored crate, symlinks and `[ab]` patterns.

Safeword now asks Cargo, with `cargo metadata --no-deps`. It takes about 10 milliseconds and writes nothing. It runs only when the plan uses nextest. If Cargo can't answer, the documentation tests stay in the plan. The last eleven rows above were run on this final code.
