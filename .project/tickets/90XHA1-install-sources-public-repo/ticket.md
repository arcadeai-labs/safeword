---
id: 90XHA1
slug: install-sources-public-repo
type: task
phase: done
status: done
created: 2026-12-23T00:59:19.428Z
last_modified: 2026-12-23T07:27:00.000Z
scope:
  - Claude plugin installs add the marketplace from arcadeai-labs/safeword and move an ArcadeAI/safeword registration (git URL or GitHub shorthand) there, keeping the existing ref rules
  - A project install also moves a user-level ArcadeAI/safeword entry, even when the project already uses the public repository, because Claude refuses a project marketplace whose source differs from the user-level entry
  - If replacing the project's old address fails, the user-level entry is restored with it. After any other partial failure, running the install again finishes the move
  - The install preview and result name the change to the user's Claude settings, and a settings file that is a symlink is updated through the link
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
- 2026-12-23T15:45Z The maintainer asked for a check that nothing here is brittle or annoying before merging. Trying it with the real CLIs in throwaway profiles found two problems, both fixed with tests that failed first:
  - Linked settings: when the Claude user settings file was a symlink, as dotfiles setups make it, the install stopped with "Claude profile metadata is not a regular file". Claude itself writes through the link, so the move now does too. This removes the known limit logged at 05:55Z.
  - Silent preview: `safeword plan install` did not say that the user's own settings would change. The preview and the result now both say "safeword marketplace address in your Claude user settings".
  - The real Codex CLI 0.178.0 replaced the old address and installed plugin 3.0.4, which until then only the fake runtime had shown.
- 2026-12-23T16:41Z Rebased the check onto the branch of arcadeai-labs/safeword PR 13, which merges first. Codex review 89fd721e requested one change:
  - Fixed: when the project already used the public repository, an install left the old user-level entry in place, although the preview could say it would move. Any install now moves it, and `claudeInstallRequiresMutation` counts it as work to do. The new test failed first. The real Claude CLI moved the entry, kept the plugin enabled, and a second preview listed no more changes.
- 2026-12-23T16:41Z Codex review 16ac6657 asked for the user-level entry to be put back when a later step fails while the project is already on the public address. Not changed, for the reason logged at 02:27Z for a newly added marketplace: the project stays on the public address, so restoring the entry would bring back an address the user cannot reach and a mismatch Claude refuses. The scope now covers partial failures.
- 2026-12-23T16:50Z Codex approved the ticket (review 780b2064) and raised one more partial failure in the code (review 5fc6d663): the public marketplace is added, then writing the auto-update setting to the same file fails, and the user-level entry goes back to the old address. Not changed. It needs a disk error between two writes to one file, the install reports the failure, and running it again moves the entry, which is the case the 16:41Z test covers. The scope sentence it cited promised more than that and is now narrower.
- 2026-12-23T17:05Z Codex approved the ticket (ee9cdde5) and `verify.md` (97a0a509) and requested two code changes (review 09756fdf). Both are fixed, each with a test that failed first:
  - Linked settings, user scope: `safeword claude install --scope user` still stopped when the user settings file was a symlink, because only the project install resolved it. The shared settings-path helper now resolves the user settings for every step. A linked project settings file is still refused, as before.
  - Missing from a failed result: some errors are thrown without the list of finished changes, so a settings move that had already happened was reported as "changed: false". A failed install now always reports its own running list.
  - The real Claude CLI 2.1.337, installing for the user with linked settings on the old address, kept the link and the other settings, moved the address, and installed and enabled plugin 3.0.4.
- 2026-12-23T17:10Z Codex review 8ecea07f asked for a refusal when the project is already on the public address but the user-level entry pins the old one to a version newer than this CLI. Not changed, as decided at 03:10Z: that pin names a version the user cannot fetch, the entry is left alone, and the plugin on the public address keeps working. Claude itself refuses the mismatch if the marketplace is added again.
- 2026-12-23T17:20Z Closed. Codex approved the ticket (c8840a26) and `verify.md` (a1ceb1e2). The user asked for this to be finished and merged when green.
- 2026-12-23T17:15:39.201Z Phase: verify → done
- 2026-12-23T17:55Z Bugbot found that a failed move off the old Codex address tried to put that address back and printed a recovery command for it, which public users cannot fetch. Fixed: the move now retries the public address and any printed command names it. When the retry works the install carries on, which Codex review bb8bbca0 asked for. Two new tests failed first; Codex review f7f56f57 approved the result.
