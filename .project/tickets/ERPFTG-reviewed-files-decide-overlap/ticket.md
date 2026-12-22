---
id: ERPFTG
slug: reviewed-files-decide-overlap
type: patch
phase: intake
status: in_progress
created: 2026-12-22T23:44:30.554Z
last_modified: 2026-12-22T23:44:30.554Z
---

# Stop generated files a review skipped from cancelling its approval

**Goal:** A newer review cancels an older approval only when the two share a file the approving review actually read.

**Why:** Bugbot on arcadeai-labs/safeword#2: review overlap counts every requested target, including large generated files the review excluded, so a newer objection sharing only such a file cancels an unrelated approval and forces an extra review.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-22T23:44:30.554Z Started: Created ticket ERPFTG
