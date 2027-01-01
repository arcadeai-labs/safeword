---
id: 8NDHW0
slug: merge-independent-template-changes
type: task
phase: verify
status: in_progress
created: 2027-01-01T21:12:37.430Z
last_modified: 2027-01-01T21:40:00Z
external_issue: https://github.com/arcadeai-labs/safeword/issues/153
scope:
  - Check whether the existing v3 generated-file workflow can recover a conflicted manifest and catalogue. Document and test the smallest safe recovery path.
  - Preserve expected lifecycle results and flag changes that require a maintainer's judgment.
out_of_scope:
  - Resolving handwritten conflicts, approving changed fixture results, updating closed releases or changing Git settings for contributors.
  - New merge infrastructure or changes to downstream projects.
done_when: Both recorded examples work in either order without manual hash edits. The lifecycle contract and catalogue check pass, and a changed result or unresolved source conflict stops recovery.
---

# Let maintainers merge independent template changes without hand-editing generated hashes

**Goal:** Let maintainers combine compatible template changes while keeping lifecycle results and release history independently verifiable.

**Why:** All ten pairs of five overlapping Safeword pull requests conflicted on the template hash. All ten passed focused checks after regeneration with the expected results unchanged.

## Reproduction

On January 1, 2027, the ten pairs drawn from Safeword PRs #136, #134, #123, #122 and #119 all conflicted on `templatesSha256` in `packages/cli/tests/fixtures/lifecycle-origin-main/manifest.json`. The pairs were selected for overlap. Only #136 with #119 also conflicted in `packages/cli/src/claude-plugin/historical-catalogue.generated.ts`, on the entry for `stop-quality.ts`.

With the commits available locally, both commands return exit 1. The first reports the manifest alone. The second reports both files.

```sh
a=9d10aa42072deac40cf62fd11a687fc6adb4e180
git merge-tree --write-tree --name-only --no-messages "$a" 92e46e5f2c12bf740f0e2a3ace5b8651a8e99873
git merge-tree --write-tree --name-only --no-messages "$a" 2e676772b3ddddef7204ab444be7abd9703fcf90
```

In disposable copies, recomputing the manifest hash with `lifecycleFixtureTemplatesDigest` and regenerating the catalogue where necessary left expected results unchanged. All ten combinations passed the catalogue check, the lifecycle contract and one changed test suite from each PR (50–96 tests per pair).

First try the supported `fix:generated-surfaces` workflow from a conflicted checkout. Check that it preserves the expected results before relying on it. Revisit the need for this task if [the v4 migration](https://github.com/arcadeai-labs/safeword/issues/143) removes these files first.

## Tests

- [x] Both merge orders keep the source edits from each PR and yield the same generated content. Repeating the workflow produces no further changes.
- [x] With fixture updates disabled, the lifecycle contract and catalogue check pass. The expected results, closed release records and unrelated files stay intact.
- [x] A changed or missing fixture result, conflicting expectations or handwritten conflict leaves the decision to the maintainer and identifies the affected paths.
- [x] A failed or skipped verification never counts as a successful resolution.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2027-01-01T21:12:37.430Z Created the task based on the ten-pair experiment.
- 2027-01-01T21:13:59Z Reproduced both examples with pinned commits and verified the published [GitHub issue](https://github.com/arcadeai-labs/safeword/issues/153). Implementation remains open.
- 2027-01-01T21:40:00Z The normal fixer failed to import the conflicted catalogue. Its manifest-only path requests fixture updates before verification. Added a recovery command with read-only expectations and verified both examples in both directions. Issue #143 remained open.
