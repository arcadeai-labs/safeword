---
id: PZ3KSC
slug: stop-pinning-safeword-in-plugin-projects
type: task
phase: intake
status: in_progress
scope: Install, status and uninstall stop expecting `.safeword/version` in projects no copied hook or cloud test workflow reads it from, and updating removes an old copy. In those projects the `safeword` entry in `package.json` answers for the project's version in status, the downgrade check and the automatic updater. Error reports name the running plugin's version.
out_of_scope: Removing the file from projects that run copied hooks (old Claude or Codex setups, Cursor) or have the cloud test workflow. The `safeword` entry in `package.json`. Bun, Node, Go and Python pins. Changing the cloud test workflow. Any release or version bump.
done_when: A new plugin project has no `.safeword/version` and `safeword status` is healthy. Updating an older plugin project removes the file. An older Safeword still refuses to install over a newer project. Repeat installs do not reset defaults. The updater still finds an update. Projects with copied hooks or the cloud test workflow keep the file.
created: 2026-12-26T03:26:43.416Z
last_modified: 2026-12-26T03:27:00.000Z
---

# Stop tracking a stale Safeword version file in plugin projects

**Goal:** Projects that run Safeword only from a host plugin no longer carry `.safeword/version`, and nothing they relied on stops working.

**Why:** The plugin carries its own version, so the file only went stale. `package.json` already records the project's Safeword version.

## Decisions

- **Same rule as the handbook copy.** `projectLifecycleSchema` already retires `.safeword/SAFEWORD.md` where no copied hook reads it. The version file follows that rule, plus one more reader: the cloud test workflow.
- **`package.json` replaces the file.** Without a replacement, an older Safeword could silently downgrade a project, and the Grok Build updater would read version 0.0.0 and stop updating.
- **Major release.** Safeword 3.x reports the missing file as drift. It also reads a missing file as version 0.0.0, so running its `install` over an updated project puts the project back on 3.x. We can't change released versions, so teammates should move together.

## Tests

- `packages/cli/tests/lifecycle/project-version-retirement.test.ts`
- `packages/cli/tests/hooks/auto-upgrade-project.test.ts`
- `packages/cli/tests/hooks/self-report.test.ts`

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2026-12-26T03:26:43.416Z Started: Created ticket PZ3KSC
- 2026-12-26T03:27:00.000Z Tried a fresh project without the file: linting works, and `safeword status` fails only because the file is missing. Without the `package.json` entry, linting breaks.
