# Merge independent template changes

## Verify Checklist

**Test Suite:** ✓ 32/32 focused tests pass across merge-lifecycle, lifecycle-fixtures and origin-main-contract.
**Gherkin:** N/A for this tooling task.
**Build:** ✅ Success through the CLI test wrapper.
**Lint:** ✅ Clean on recovery tooling and regression tests.
**Typecheck:** ✅ Clean with the CLI typecheck script.
**Scenarios:** All four inline checks covered.
**Refactor:** Shared the existing template digest and catalogue generator.
**PR Scope:** ✅ Diff matches ticket scope.
**Dep Drift:** ✅ No dependencies changed.
**Parent Epic:** N/A
**Reconcile:** Existing v3 generators and test wrapper.
**Experience:** Maintainers run one command before staging. Waiting for the shared package test lock was the slowest step.
**Surface Evidence:** Both pinned merges passed in both orders.
**Evidence limits:** Focused verification only. The original manifest-only fixer attempt timed out on the shared test lock.

## Reproduction evidence

In disposable worktrees, merged the pinned commits from the ticket with
`git merge --no-commit` in each direction. Ran the recovery script from this
branch against those checkouts. Each run passed all 14 lifecycle checks with
updates disabled and checked nine closed releases. Compared the SHA-256 sums
of both generated files across directions and after a second catalogue check.
The working tree outside those files matched the original merge.

| Pair | Manifest SHA-256 prefix | Catalogue SHA-256 prefix |
| --- | --- | --- |
| #136 and #134 | e292b7fd5de5 | 0e3a0298f0a9 |
| #136 and #119 | 0390b62e903b | e1cf1c687fed |

Repeated recovery on the two-conflict checkout with the update variable set
to 1 in the calling shell. Both checksums matched. Changed and deleted fixture
files and a handwritten conflict each stopped recovery with the path named.
A forced lock timeout restored the original files. The regression suite also
checks missing assertions, skipped verification and conflicting expectations.

## Draft review follow-up

Replayed all four merges with the updated generator and lifecycle test in
the pinned worktrees. Repeated recovery before staging for one direction
of each pair. All six runs passed 14 tests apiece and reproduced the
checksums above. The #119 pair needed its merged lockfile installed for
the CLI build to resolve semver.

The regression suite covers untracked and unstaged templates, edits to
a cleanly merged catalogue, unrelated local work and invocation outside a
merge. Verification uses the checked catalogue digest and per-case Vitest
metadata. Changing a test title no longer invalidates the evidence.
