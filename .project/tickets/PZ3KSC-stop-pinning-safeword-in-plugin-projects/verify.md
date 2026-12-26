# Verify: no version file in plugin projects (PZ3KSC)

Checked on 2026-12-26 on public `main` at `4c564fbc93` plus this change. The full run also included the code of the open Rust and Go fix ([pull request 69](https://github.com/arcadeai-labs/safeword/pull/69)), which shares no code with this one.

## Verify Checklist

**Test Suite:** ✓ 11443/11443 tests pass (14 skipped)
**Gherkin:** ✅ Acceptance lane passes, 540 of 540 scenarios
**Build:** ✅ Success
**Lint:** ✅ Clean
**Typecheck:** ✅ TypeScript is clean. ⚠️ The local Python check reports 9 missing annotations in three test helpers that are already on `main`. This change does not touch them, and CI does not run that check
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

Run once, before `main` at `2861cb94c2` was merged in: 1,869 of 1,877 passed on a Mac (2 skipped). Of the eight failures:

- Five in `headless-qualification.test.ts` repeat on `main` without this change.
- Two in `propagation-cursor-cli-policy.test.ts` pass when rerun.
- `propagation-opencode-policy.test.ts` ran over its 120-second limit twice. Alone it passes, in 99 seconds with this change and 91 on `main`.

CI runs this group on Linux.

## Real installs

Each ran `safeword install --agents=none` in a throwaway project with a throwaway home folder. Repeated from scratch on the final code.

| Project                                       | Result                                                               |
| --------------------------------------------- | -------------------------------------------------------------------- |
| New                                           | No version file                                                      |
| Has an old version file                       | File removed, and the plan lists the removal                         |
| Has the cloud test workflow                   | File kept                                                            |
| `package.json` names a newer Safeword         | Refused, as before                                                   |
| Has a folder where the version file should be | Refused, and the folder is untouched                                 |

The recorded install, upgrade and uninstall results for Claude, Codex and Grok Build were compared with and without this change. Only the version file differs.
