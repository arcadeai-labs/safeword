---
id: NX1X1E
slug: review-removals
type: task
phase: verify
status: in_progress
created: 2026-12-31T20:23:32.415Z
last_modified: 2026-12-31T20:23:32.415Z
---

# Keep reviews working for authors who move or remove files

**Goal:** Let a required review cover the original text of a removed or renamed file.

**Why:** Listing an old path could never prove its removal.

## Scope

Review an explicitly named removed text file at the selected Git merge base. Keep
the normal approval and separate coverage of the replacement.

## Out of Scope

Do not permit binary or oversized removals, missing context or multiple unresolved
versions of a path. Preserve the existing reviewer and packet budgets.

## Done When

The reviewer sees the former text and the fact of removal. The signed result covers
the old path only while the source stays removed. A move requires both paths.

## Tests

Exercise committed, staged and unstaged moves, unknown paths, binary data, the size
limit, a restored file and real review status. Check the existing implementation gate.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-31T20:23:32.415Z Started: Created ticket NX1X1E

- Reproduced the missing path error in all three move states. A disposable two-file
  review through Claude stamped successfully and became stale after restoration.
