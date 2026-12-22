---
id: QKW63E
slug: clear-new-high-advisories
type: patch
phase: done
status: done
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

- 2026-12-22T21:50:00Z Public CI on 7f04aa750: Dependency audit, both full test jobs and Merge ready pass. Implement review 83ba91a1 approved; the implement exit is a maintainer-approved skip citing it (no shared base in this checkout). Moved to verify.
- 2026-12-22T21:20:00Z Pinned domutils 4.1.2 and es-toolkit 1.54.0 in the root overrides (commit 7f04aa750). Audit: 2 high before, none after. svgo run directly still applies selector-driven plugins through css-select on domutils 4. Website and package builds and typecheck pass; one local full run failed only the Go lint SIGHUP cleanup test, which passes alone.
- 2026-12-22T21:08:10.673Z Started: Created ticket QKW63E. The advisories appeared in public CI on the closing commit of QG3R50 (arcadeai-labs/safeword#1) and block Merge ready on every branch. A fix based on main would fail the baseline tests that PR repairs, so it ships in the same PR.
- 2026-12-22T21:08:42.579Z Phase: intake → implement
- 2026-12-22T21:52:42.711Z Phase: implement → verify
- 2026-12-22T21:53:06.954Z Phase: verify → done
