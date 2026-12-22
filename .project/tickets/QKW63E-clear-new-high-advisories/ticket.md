---
id: QKW63E
slug: clear-new-high-advisories
type: patch
phase: implement
status: in_progress
created: 2026-12-22T21:08:10.673Z
last_modified: 2026-12-22T21:08:10.673Z
scope:
  - "Pin the patched releases through the root package.json overrides, the repository's existing pattern: domutils 4.1.2 (patched in 4.1.0; reached through svgo 4.1.0 → css-select 6, whose ^3 range has no fixed release) and es-toolkit 1.54.0 (patched in 1.53.1; reached through mermaid, whose ^1.45.1 range allows it)"
  - "Refresh bun.lock to match"
out_of_scope:
  - "Ignoring either advisory in the audit command"
  - "Upgrading svgo, mermaid, astro or any other direct dependency"
  - "Advisories below high severity"
done_when:
  - "`bun audit --audit-level high`, run with CI's ignore list, reports no vulnerabilities"
  - "svgo, run directly, still optimizes an SVG through css-select with domutils 4, and the website and CLI builds, typecheck and full test suite pass"
  - "Public CI's Dependency audit and Merge ready pass on the pull request"
---

# Clear two new high-severity dependency advisories that block merging

**Goal:** The dependency audit passes again, so Merge ready can pass on public pull requests.

**Why:** domutils (GHSA-42h4-gpjh-8xhf) and es-toolkit (GHSA-mc5p-3gj7-h877) advisories were published on 2026-12-22, failing the audit that Merge ready requires.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-22T21:08:10.673Z Started: Created ticket QKW63E
- 2026-12-22T21:08:42.579Z Phase: intake → implement
