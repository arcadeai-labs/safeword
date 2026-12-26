---
id: PZ3KSC
slug: stop-pinning-safeword-in-plugin-projects
type: task
phase: done
status: done
scope: Install, status and uninstall stop expecting `.safeword/version` in projects no copied hook or cloud test workflow reads it from, and updating removes an old copy. In those projects the `safeword` entry in `package.json` answers for the project's version in status, the downgrade check and the new-release notice. Error reports name the running plugin's version.
out_of_scope: Removing the file from projects that run copied hooks (old Claude or Codex setups, Cursor) or have the cloud test workflow. The `safeword` entry in `package.json`. Bun, Node, Go and Python pins. Changing the cloud test workflow. Any release or version bump.
done_when: A new plugin project has no `.safeword/version` and `safeword status` is healthy. Updating an older plugin project removes the file. An older Safeword still refuses to install over a newer project. The new-release notice still finds a release. Projects with copied hooks or the cloud test workflow keep the file.
created: 2026-12-26T03:26:43.416Z
last_modified: 2026-12-26T03:27:00.000Z
---

# Stop tracking a stale Safeword version file in plugin projects

**Goal:** Projects that run Safeword only from a host plugin no longer carry `.safeword/version`, and nothing they relied on stops working.

**Why:** The plugin carries its own version, so the file only went stale. `package.json` already records the project's Safeword version.

## Decisions

- **Same rule as the handbook copy.** `projectLifecycleSchema` already retires `.safeword/SAFEWORD.md` where no copied hook reads it. The version file follows that rule, plus one more reader: the cloud test workflow.
- **Setting up the cloud test workflow creates the file.** The workflow stops if the file is missing, so `project test-execution remote setup` writes it for an enrolled project that has none, and reports it. A project Safeword isn't installed in gets the file from `safeword install`, the same as on `main`. If `package.json` names a newer Safeword than the one running, the file gets the newer version.
- **`package.json` replaces the file.** Without a replacement, an older Safeword could silently downgrade a project, and the new-release notice would compare against version 0.0.0.
- **Major release.** Safeword 3.x reports the missing file as drift. It also reads a missing file as version 0.0.0, so running its `install` over an updated project puts the project back on 3.x. We can't change released versions, so teammates should move together.

## Tests

- `packages/cli/tests/lifecycle/project-version-retirement.test.ts`
- `packages/cli/tests/hooks/auto-upgrade-project.test.ts`
- `packages/cli/tests/cli-protocol/test-execution-wiring.test.ts`

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2026-12-26T03:26:43.416Z Started: Created ticket PZ3KSC
- 2026-12-26T03:27:00.000Z Tried a fresh project without the file: linting works, and `safeword status` fails only because the file is missing. Without the `package.json` entry, linting breaks.
- 2026-12-26T04:11:17Z First full run: two lint hook tests failed because their shared helper ran hooks as if copied into a project that has none. The helper now runs them the way the plugin does. One scenario planted a folder at `.safeword/version` to break a project; it now uses `.safeword/enrolled`. Install still refuses such a folder and leaves it alone.
- 2026-12-26T04:11:17Z Found while checking who reads the file: adding the cloud test workflow to a plugin project left it without the file. Fixed, with a test that fails without the fix.
- 2026-12-26T10:16:22Z Merged `main` at `03e8b92e2a`. It dropped the defaults written only on a first install, so the check that kept a repeat install from resetting them, its test and its Done When line are gone too.
- 2026-12-26T16:11:00.000Z Merged `main` at `2861cb94c2`, which stopped automatic installs. The updater now only announces releases, so the scope says "new-release notice".
- 2026-12-26T16:11:00.000Z Codex reviews found two problems, both fixed. An acceptance step still expected the handbook copy, which `main` already removes. Setting up the cloud test workflow with an older Safeword hid a newer project's version, so the next install could downgrade it; a new test fails without the fix.
- 2026-12-26T16:11:00.000Z Declined one Codex finding: workflow setup writes no version file where Safeword isn't installed. Tried it: `safeword install` then creates the file.
- 2026-12-26T18:07:00.000Z Merged `main` at `4c564fbc93`; only a generated file conflicted. Repeated the five real installs with the same results. The user gave the go-ahead to close this, mark the pull request Ready and merge it.
- 2026-12-26T18:24:00.000Z Declined a second Codex finding as out of scope: with a folder at `.safeword/version`, workflow setup still says it is ready. Tried it on `main`: the same happens there, so this change doesn't cause it. Normal use never creates that folder, and the next `safeword install` refuses it by name.
- 2026-12-26T18:24:24.862Z Phase: intake → done
