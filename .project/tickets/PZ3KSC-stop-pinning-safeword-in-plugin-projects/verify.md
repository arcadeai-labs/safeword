# Verify: no version file in plugin projects (PZ3KSC)

Checked on 2026-12-26 on public `main` at `0d286e2369` plus this change.

## Verify Checklist

**Test Suite:** ✓ 11924/11924 tests pass (14 skipped)
**Gherkin:** ✅ Acceptance lane passes, 551 of 551 scenarios
**Build:** ✅ Success
**Lint:** ✅ Clean
**Typecheck:** ❌ 9 errors in three Python test helpers, already on `main`. TypeScript is clean.
**Scenarios:** ⏭️ Skipped — task with inline tests
**Refactor:** ✅ No change warranted — the version file joins the existing rule for the handbook copy
**PR Scope:** ✅ Diff matches the ticket's scope
**Dep Drift:** ✅ Clean, no dependency changes
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation
**Experience:** ⚠️ One friction point. Walked a developer through updating a plugin project; worst step = a teammate still on Safeword 3.x runs `safeword install` and moves the project back to 3.x; new steps vs before = 0 when the team updates together
**Surface Evidence:** ✅ Installs tried with the real command, below
**Evidence limits:** ⚠️ Not tried against a published release or on Windows. The dependency check reports three moderate notices already on `main`.

## Tests against each coding tool

1,869 of 1,878 passed in one run on a Mac (2 skipped). Rerun alone, seven of the nine failures repeat on `main` without this change, and the other two pass. CI runs this group on Linux.

## Real installs

Each ran `safeword install --agents=none` in a throwaway project with a throwaway home folder.

| Project                                       | Result                                                               |
| --------------------------------------------- | -------------------------------------------------------------------- |
| New                                           | No version file                                                      |
| Has an old version file                       | File removed, and the plan lists the removal                         |
| Has the cloud test workflow                   | File kept                                                            |
| `package.json` names a newer Safeword         | Refused, as before                                                   |
| Has a folder where the version file should be | Refused, and the folder is untouched                                 |

The recorded install, upgrade and uninstall results for Claude, Codex and Grok Build were compared with and without this change. Only the version file differs.
