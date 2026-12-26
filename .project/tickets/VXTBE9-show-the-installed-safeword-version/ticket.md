---
id: VXTBE9
slug: show-the-installed-safeword-version
type: patch
phase: done
status: done
created: 2026-12-26T03:18:09.158Z
last_modified: 2026-12-26T03:18:09.158Z
---

# Show contributors the Safeword version this repository uses

**Goal:** The session banner and status name version 3.0.4 instead of 1.2.0.

**Why:** The version file was never updated, so every session named an old version and status reported an update that was already in place.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2026-12-26T03:18:09.158Z Started: Created ticket VXTBE9
- 2026-12-26T03:19:00.000Z Set `.safeword/version` to 3.0.4. The banner now names v3.0.4, `safeword status` no longer reports an available update, and the 72 tests covering how the file is read pass. The full suite runs in CI.
- 2026-12-26T15:57:03.562Z Phase: intake → done
