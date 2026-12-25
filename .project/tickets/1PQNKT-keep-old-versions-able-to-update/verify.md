# Verify: Let projects on older versions keep updating (1PQNKT)

Checked on 2026-12-25 against `main` at `e78c4b13fb` plus this change.

## Verify Checklist

**Test Suite:** ✓ 12258/12258 tests pass (23 skipped). In the full run, 22 failed because of the temp folder it ran in. All 22 passed from a normal checkout with the same change. See Evidence limits.
**Gherkin:** ✅ Acceptance lane passes, 550 of 550 scenarios from the normal checkout
**Build:** ✅ Success
**Lint:** ✅ Clean
**Typecheck:** ✅ Clean
**Scenarios:** ⏭️ Skipped — a task with inline tests
**Refactor:** ✅ No change warranted — one alias, built the same way as the aliases beside it
**PR Scope:** ✅ Diff matches ticket scope
**Dep Drift:** ✅ Clean, no dependency changes
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation
**Experience:** ✅ No new friction. Walked someone on 3.0.3 through running `upgrade` by hand; worst step = reloading Claude and restarting Codex afterwards, same as before pull request 50; new steps vs before = 0
**Surface Evidence:** ✅ 2/2 affected surfaces have recorded proof
**Evidence limits:** ⚠️ The full run used a checkout under `/private/tmp`

## Evidence limits

- 21 of the 22 failed tests loaded `packages/retro-relay/dist`, which that new checkout had not built yet.
- The last one, "keeps active implement/TDD prompts free of the decision-brief demand", passed on the rerun. Its cause is not known. This change doesn't touch the hook it tests.
- 21 scenarios failed there. Safeword refuses to run a reviewer from a folder that anyone can write to, and the stand-in reviewers were under `/private/tmp`.
- The dependency check reports one known moderate notice, GHSA-67xj-gfww-g738, which is also on `main`.

## Surface evidence

| Affected surface     | Check                                                                         | Result                                    |
| -------------------- | ----------------------------------------------------------------------------- | ----------------------------------------- |
| Safeword CLI         | Ran `upgrade` on a project installed from the published 3.0.3                 | Updated to 3.0.4. `main` refuses to run it |
| Bundled Codex plugin | Ran `codex-plugin/runtime/cli.js upgrade` on a second copy of the same project | Updated to 3.0.4                          |
