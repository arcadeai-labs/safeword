# Verify: Catch a child feature spec that never says what it contributes (DE0STQ)

Checked on 2026-12-28 on public `main` at `1d599940ba` plus this change.

## Verify Checklist

**Test Suite:** ✓ 34/34 tests pass in the two files closest to the change. Across 18 related files, 297 passed and 1 failed; see below. The full suite runs in CI on the pull request
**Gherkin:** ⏭️ Skipped locally — the acceptance lane runs in CI on the pull request
**Build:** ✅ Success, as part of the test run
**Lint:** ✅ Clean
**Typecheck:** ✅ Clean
**Scenarios:** ⏭️ Skipped — task with inline tests
**Refactor:** ✅ No change warranted — one added condition
**PR Scope:** ✅ Diff matches the ticket's scope
**Dep Drift:** ✅ Clean, no dependency changes
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation
**Experience:** ✅ Earlier feedback. Walked an agent through its next prompt on a child feature whose spec has no Contribution heading; worst step = one new line naming the gap; new steps vs before = 0
**Surface Evidence:** ✅ Real prompt hook, below
**Evidence limits:** ⚠️ Not tried in a live Claude, Codex or Cursor session

Audit passed. No dependency violations.

## Walk through the real hook

A throwaway child feature in `define-behavior`, running the post-edit hook and then the prompt hook.

| Child spec                 | Before           | After                                                           |
| -------------------------- | ---------------- | --------------------------------------------------------------- |
| No Contribution heading    | Nothing reported | `spec.md Contribution: missing or still placeholder text`       |
| Contribution section filled | Nothing reported | Nothing reported                                                |

## Tests

The missing-heading test failed before the change: the helper reported nothing where it should name `spec.md Contribution`. The empty, placeholder and authored cases already passed and still do.

One of the 18 related files, `child-product-planning-context.test.ts`, had a stand-in reviewer time out while the machine was busy. It passes when run again.
