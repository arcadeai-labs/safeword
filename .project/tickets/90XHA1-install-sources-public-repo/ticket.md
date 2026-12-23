---
id: 90XHA1
slug: install-sources-public-repo
type: task
phase: verify
status: in_progress
created: 2026-12-23T00:59:19.428Z
last_modified: 2026-12-23T07:27:00.000Z
scope:
  - Claude plugin installs add the marketplace from arcadeai-labs/safeword and move an ArcadeAI/safeword registration (git URL or GitHub shorthand) there, keeping the existing ref rules
  - A project install also moves a user-level ArcadeAI/safeword entry, restoring it if the move fails, because Claude refuses a project marketplace whose source differs from the user-level entry
  - Codex plugin installs add the marketplace from arcadeai-labs/safeword and replace an ArcadeAI/safeword registration with it
  - Public links that point users at the repository (README, docs site footers, docs site GitHub and edit links, the authored plugin/README.md, Claude catalogue and Codex plugin metadata, this repo's dogfood marketplace declaration)
  - Install tests and step fixtures that assert the official source
out_of_scope:
  - The generated Claude release snapshot under plugin/ (regenerated at the next version bump)
  - Retro filing (retro-files-to-public-repo, MJ4T14) and the disabled retro relay
  - Fixtures that use ArcadeAI/safeword only as an example repository, historical tickets and docs
  - Accepting other spellings of the repository than the forms already recognised
done_when:
  - A fresh Claude or Codex install adds arcadeai-labs/safeword, and an install registered from ArcadeAI/safeword is replaced by it the next time Safeword installs or updates that plugin
  - Any other foreign marketplace source is still refused, unchanged
  - Install, migration and wiring tests pass, and all 5 generated surfaces are current
---

# Let public users install the Safeword plugins from the public repository

**Goal:** New Claude and Codex plugin installs use arcadeai-labs/safeword, and installs registered from ArcadeAI/safeword move to it on their next install or upgrade.

**Why:** ArcadeAI/safeword now resolves to the private development archive, so anyone without archive access cannot add the Safeword marketplace: clone, API and raw reads all fail without credentials.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-23T00:59:19.428Z Started: Created ticket 90XHA1
- 2026-12-23T01:10Z Found: install tests fail once their fixtures name arcadeai-labs/safeword (RED); after retargeting `profile.ts` and `operations.ts`, 302/302 pass in 6 install test files.
- 2026-12-23T01:22Z Found: the dogfood install with the new code failed and rolled back cleanly. The real Claude CLI refuses `marketplace add … --scope project` while user settings declare `safeword` from another source ("its source doesn't match its extraKnownMarketplaces entry in user or managed settings"). A sandbox probe with CLAUDE_CONFIG_DIR confirmed the add succeeds once the user entry names the public repo. Users who followed the old docs have exactly that user-level entry, so the project install must move it too.
- 2026-12-23T01:49Z Complete: `moveLegacyUserDeclaration` in `profile.ts` rewrites a user-level `ArcadeAI/safeword` source to the public repo inside the project install's rollback scope and reports it as a user-level update. Its new test failed first (user entry still named the old repo), then passed; profile-install.test.ts is 51/51 (1 skipped), typecheck and lint clean. A real `safeword claude install` against a throwaway CLAUDE_CONFIG_DIR whose user settings declared the old name moved the user entry (other settings kept), added the project marketplace from arcadeai-labs/safeword and installed the plugin (state action_required: restart Claude).
- 2026-12-23T02:27Z Review (Codex, changes requested), two findings:
  - Fixed: a failure after the marketplace move (plugin payload check) rolled back the project replacement but left the user-level entry moved. `ensureMarketplace` now returns a replacement whose rollback also restores the user entry; the rollback test is an `it.each` over an add failure and a later payload failure, and the new case failed first. When the project marketplace is newly added rather than replaced, a later failure keeps both the new marketplace and the moved user entry, as before for the marketplace, so they stay consistent.
  - Not changed: "an enabled Codex plugin at the current version skips the legacy check" depends on `installCodexPlugin({ reportMigrationState: true })`. No caller in src, tests or steps passes `reportMigrationState: true` (`git grep` finds none), so shipped commands only take that early return when recovery is required, which is not an install path.
- 2026-12-23T02:45Z Found: the later-failure case passed alone but failed in the full file. An earlier test's injected `cpSync` failure survived `vi.restoreAllMocks()` (the file spies on `node:fs`), so the checkout restore failed before the user entry was restored. `afterEach` now also calls `vi.resetAllMocks()`; profile-install.test.ts is 52/52 (1 skipped).
- 2026-12-23T03:10Z Reviews b82a9a99 (implementation) and b6721034 (intake) approved, but both are degraded: Codex refused every request with a workspace spend-cap error, so Claude reviewed. Generated surfaces regenerated and verified (only the Codex runtime bundle changed). Answers to their warnings:
  - Codex "replaced on the next install": `safeword codex install` always reaches `refreshOfficialGitMarketplace`, which replaces an old-name source whatever the plugin version. The lifecycle planner (`codexInstallRequiresMutation`) skips a Codex plugin that is enabled and current, as it already does for an outdated marketplace ref, so `safeword install` replaces the source at the next plugin update. The plugin can only be current from the old name if the archive publishes the new version.
  - User-level ref and `autoUpdate`: the move must write the canonical source, ref included, because Claude refuses a project marketplace whose source differs from the user-level entry. Only `source` is rewritten, so `autoUpdate` and other keys are kept. A user entry pinned to a newer archive tag is rare and cannot be fetched publicly, so no refusal path was added.
- 2026-12-23T05:55Z Fast-forwarded the uncommitted change onto public main `e61c333f5`, regenerated the surfaces and ran every /verify lane:
  - Found: 27 of 601 acceptance scenarios failed. Three step files under `packages/cli/features/steps/` still faked the old address, so the new code refused their installs. After retargeting them, 601/601 pass (four cucumber shards), and the proof-tag tests pass.
  - Found: the docs site's GitHub and edit links and the install command in the authored `plugin/README.md` still named the old repository. Both now name arcadeai-labs/safeword, and the scope says so.
  - CLI suite, run before those two fixes: 12433 passed, 1 failed, 23 skipped. The failure, in `tests/integration/plan-design-approval.test.ts`, passed when rerun alone (47/47); arcadeai-labs/safeword PR 22 fixes that file's timing. After the fixes, the 5 test files that cover the edited files pass (222 passed, 1 skipped), as do typecheck, lint, the website build and all 5 generated surfaces.
  - Relay, collector, Harbor and build pass. `bun audit` reports only the known moderate `postcss-selector-parser` advisory.
  - Checked with the real Claude CLI in a throwaway profile: once the user-level entry has moved, a second project that still declares the old name can add the public source.
  - Known limit: if the user settings file is a symlink and still names the old address, the install stops with "not a regular file" and leaves the file unchanged.
- 2026-12-23T07:18Z Reviews 4bbdb488 (implementation) and 4335b565 (this ticket) approved, both degraded: Codex was at its spend cap and OpenCode timed out, so Claude reviewed. Codex answers again, so both are being repeated there. Fast-forwarded onto public main `ac5479508` (no overlapping files). Answers to their warnings:
  - Fixed: moving the user-level entry was also listed as a network action, though it only rewrites a local settings file. The network list now takes marketplace changes from the install's own scope; the new assertion failed first (`[ 'user', 'project', 'project' ]`).
  - Clarified: done_when now says "the next time Safeword installs or updates that plugin", because `safeword install` leaves an enabled, current Codex plugin alone.
  - Not changed: if restoring the replaced checkout itself throws, the user entry stays moved and is still reported. That needs a second failure during rollback, and the entry then names an address that works.
  - Not changed: a project install now reads the user settings file, so malformed settings stop it. Claude rejects the same file, and the error names it.
- 2026-12-23T07:27Z Codex approved this ticket independently (review 315801bb) and requested one change to the code (review da89e327):
  - Fixed: a user-level entry pinned to a version newer than this CLI was moved, which silently dropped the pin. `moveLegacyUserDeclaration` now applies the existing ref rules and leaves an entry they refuse untouched. The new test failed first (`v99.0.0` had become `stable`), then profile-install and migrate-codex-plugin passed 150/150 (1 skipped). All 5 generated surfaces verified.
  - This replaces the 03:10Z decision to add no refusal path. With the pin kept, Claude itself refuses the project marketplace, because its source differs from the user-level entry.
- 2026-12-23T07:25:48.879Z Phase: intake → implement
- 2026-12-23T07:42Z Codex review 50ab4c79 (cross-agent) approved all 27 hand-edited files. The stamp writer cannot bind it here ("did not cover the work"), because this checkout's `origin` shares no history with the public repository, so the implement exit is a skip citing that review. Every check is recorded in verify.md: 601/601 acceptance scenarios; the full CLI suite passed 12438 and its 3 failures passed when their files were rerun.
- 2026-12-23T07:41:20.094Z Phase: implement → verify
