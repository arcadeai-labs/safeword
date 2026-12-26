# Verify: healthy Rust and Go projects pass their checks (CCP8R8)

Checked on 2026-12-26 on public `main` at `0d286e2369` plus this change. ARS2EV ships in the same pull request. Its `verify.md` has the table of runs with real tools for both tickets. CI runs 51972836645 and 51979125594 passed on `9d89894a6c` and `d62b099049`. A fix after those is described there too.

## Verify Checklist

**Test Suite:** ✓ 11915/11915 tests pass (14 skipped) in one run, before the last fix. After it, all 179 test-plan tests pass, and CI runs the full suite on the final commit
**Gherkin:** ✅ Acceptance lane passes, 551 of 551 scenarios
**Build:** ✅ Success
**Lint:** ✅ Clean
**Typecheck:** ✅ TypeScript is clean. ⚠️ The local Python check reports 9 missing annotations in three test helpers that are already on `main`. This change does not touch them, and CI does not run that check
**Scenarios:** ⏭️ Skipped — task with inline tests
**Refactor:** ✅ No change warranted — one small helper beside its only caller
**PR Scope:** ✅ Diff matches the scope of CCP8R8 and ARS2EV
**Dep Drift:** ✅ Clean, no dependency changes
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation
**Experience:** ✅ No new friction. Walked a developer with a Rust command-line app through `safeword project verify`; worst step = nextest older than 0.9.75 rejects the new flag; new steps vs before = 0
**Surface Evidence:** ✅ Plans were run with real cargo, nextest and Go
**Evidence limits:** ⚠️ Not tested on Windows, or with nextest older than 0.9.75. The dependency check reports three moderate notices already on `main`.

## A limit that is gone

The ticket's log declined one Codex finding: a workspace of command-line apps still failed if its `workspace.dependencies` named a library by path that no member uses. Safeword now asks Cargo which crates it tests, so that plan passes too. Run with real Cargo: `main` exits 101 and this change exits 0.
