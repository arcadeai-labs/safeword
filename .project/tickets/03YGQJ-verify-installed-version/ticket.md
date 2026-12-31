---
id: 03YGQJ
slug: verify-installed-version
type: task
phase: verify
status: in_progress
created: 2026-12-31T00:06:24.673Z
last_modified: 2026-12-31T00:06:24.673Z
scope:
  - Verify the project version after installation and upgrade using the running installer's version.
out_of_scope:
  - Changing the published tag, forcing a project upgrade, or changing any user's plugin profile.
done_when:
  - After an explicit install or upgrade, .safeword/version must match the running installer's own build or package version. Fail setup if missing or different, even on existing projects.
  - Accept a matching version regardless of the target repository's source version. Leave that source version untouched and retain the existing downgrade refusal for newer installed versions.
---

# Keep the installed version accurate for contributors

**Goal:** Check the version written by the installer, even when development is ahead of the installed release.

**Why:** A stale project version can produce false upgrade warnings and select the wrong tool.

## Tests

- On fresh setup and on existing projects starting with an older or missing marker, replace or remove the marker after installation writes it. Require setup failure naming .safeword/version and preserve completed changes in the result.
- Run the offline installer on projects whose development version is newer or older than the installer. Require success, an exact match to the installer in .safeword/version and unchanged source versions. Recheck normal upgrades from older and missing markers.
- Keep the existing downgrade and malformed marker checks.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2026-12-31T00:06:24.673Z Started: Created ticket 03YGQJ
- 2026-12-31 Reproduced seven false successes in eight offline cases. Setup could accept a stale marker or use a package dependency to hide a missing one. Added a direct check only where the installation schema requires the file. All 57 focused tests passed.
- 2026-12-31 Full verification failed. Five checks require a clean checkout, 11 other review and host checks failed, and the Python and dependency checks reported issues in unchanged inputs. See [verification results](verify.md). Keep this task open.
