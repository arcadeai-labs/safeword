---
id: 03YGQJ
slug: verify-installed-version
type: task
phase: done
status: done
created: 2026-12-31T00:06:24.673Z
last_modified: 2027-01-01T02:43:57.000Z
scope:
  - Verify the project version after installation and upgrade using the running installer's version.
  - On failure, direct users to inspect the project before retrying with their selected agents.
out_of_scope:
  - Changing the published tag, forcing a project upgrade, or changing any user's plugin profile.
done_when:
  - Where the schema requires .safeword/version, it must match the running installer after install or upgrade. Fail on a missing or different value even on existing projects. Keep the plugin-only exemption.
  - A failed version check directs the user to safeword doctor --verbose without recommending an agent install.
  - Accept a matching version regardless of the target repository's source version. Leave that source version untouched and retain the existing downgrade refusal for newer installed versions.
---

# Keep the installed version accurate for contributors

**Goal:** Check the version written by the installer, even when development is ahead of the installed release.

**Why:** A stale project version can produce false upgrade warnings and select the wrong tool.

## Tests

- On fresh setup and on existing projects starting with an older or missing marker, replace or remove the marker after installation writes it. Require setup failure naming .safeword/version and preserve completed changes in the result.
- Run the offline installer on projects whose development version is newer or older than the installer. Require success, an exact match to the installer in .safeword/version and unchanged source versions. Recheck normal upgrades from older and missing markers.
- Check the recovery action in the rendered failure and the structured result. Exercise the CLI with no agents and retry with the same options.
- Keep the existing downgrade and malformed marker checks.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2026-12-31T00:06:24.673Z Started: Created ticket 03YGQJ
- 2026-12-31 Reproduced seven false successes in eight offline cases. Setup could accept a stale marker or use a package dependency to hide a missing one. Added a direct check only where the installation schema requires the file. All 57 focused tests passed.
- 2026-12-31 Full verification failed. Five checks require a clean checkout, 11 other review and host checks failed, and the Python and dependency checks reported issues in unchanged inputs. See [verification results](verify.md). Keep this task open.
- 2027-01-01 Reopened implementation for the approved recovery correction. In three real offline installs using `--agents=none`, the CLI rejected a missing file, a stale version and a malformed value but still suggested installing Claude. Retrying with the original options repaired each fixture.
- 2027-01-01 All eight fault cases reproduced the wrong action. The first fix passed 104 tests. Review `8c22b19a-7c8e-405f-b75f-d6950033e35c` flagged an additional Codex handoff message, confirmed in all eight cases. Suppressed setup suggestions on version failures. All 112 tests across five suites passed offline.
- 2027-01-01 Verified the built CLI in 11 temporary projects. A separate observer removed or changed the freshly written marker with a matching dependency. Missing, stale and malformed values all gave exit 1 and the doctor command in both terminal and JSON runs with no agents selected. Three retries using the same options succeeded. Five controls covered copied hooks, plugin-only use, unchanged source versions and downgrade refusal.
- 2027-01-01 Claude Opus approved the refactored implementation in review `26ef7dfa-1863-443b-b881-ec7e80062fec`. Repeated the offline checks in 13 fresh projects, adding both remaining source-version combinations. With a newer source and no marker, the installer wrote its own version and left the source untouched. All 112 focused tests passed after refactoring.
- 2027-01-01 Full verification on `7b4b89d8` passed with 12,499 tests, 479 scenarios and 45 additional proof checks. Repository lint and PR scope passed. Claude Opus approved the [verification record](verify.md) in review `9e001f42-32c4-459c-a089-4a4122f3af93`.
