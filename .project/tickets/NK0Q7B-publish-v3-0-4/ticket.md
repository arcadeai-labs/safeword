---
id: NK0Q7B
slug: publish-v3-0-4
type: patch
phase: done
status: done
created: 2026-12-22T23:26:54.215Z
last_modified: 2026-12-22T23:26:54.215Z
scope:
  - "Bump the three hand-edited version sources to 3.0.4: packages/cli/package.json, .claude-plugin/marketplace.json plugins[0].version, and packages/cli/codex-plugin/.codex-plugin/plugin.json"
  - "Regenerate the version carriers (Codex bundle, Claude plugin snapshot under plugin/) and refresh bun.lock's workspace version"
  - "Merge the release pull request through the merge queue, then push an annotated v3.0.4 tag on the merge commit so the Release workflow publishes to npm"
out_of_scope:
  - "Any code or behavior change beyond the version bump"
  - "Changes to the Release workflow, npm trusted-publisher settings or repository settings"
done_when:
  - "Version sync, the Claude plugin release check and all 5 generated surfaces pass, and the Codex headless-activation test passes"
  - "The release-gate tests pass locally (public CI's full suite and Merge ready are required checks that gate the merge itself)"
---

# Publish the review-precedence fix and advisory pins to npm as v3.0.4

**Goal:** Users who install or auto-upgrade Safeword get the review-precedence fix and the patched domutils and es-toolkit pins as version 3.0.4.

**Why:** Both changes land on main (arcadeai-labs/safeword#1 and arcadeai-labs/safeword#2), but npm still serves 3.0.3, so installs and patch auto-upgrades do not get them.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-22T23:48:00Z Found (verify review 53caafd5): the regenerated Claude plugin snapshot carries more than the two merged PRs. This repository's exported source matches development commit 05e3e2d8b, three changes past the source npm 3.0.3 was built from, so 3.0.4 also ships: "Complete Rust-first Safeword installs with missing manifests", "Keep startup diagnostics and architecture accurate" and "Stop flagging cleanly exiting hooks as failed when they skip their input". All three are fixes, so the release stays a patch. The changed plugin hooks match main's templates line for line, and `check:claude-plugin` confirms the snapshot equals a fresh build.
- 2026-12-22T23:42:00Z Dropped "public CI passes" from done_when: the ticket must be closed in the pull request's final commit, so CI evidence for that commit cannot exist when it closes, and waiting for it costs a second full CI run. Branch protection already requires the full suite and Merge ready before merge. Closed on local evidence instead.
- 2026-12-22T23:40:00Z Bumped the three version sources to 3.0.4 and regenerated the carriers (`fix:generated-surfaces`, `bun install`). Version sync, `check:claude-plugin` ("current at 3.0.4") and all 5 generated surfaces pass; headless-activation test 5/5; release-gate tests 84/84; no 3.0.3 left in the version carriers.
- 2026-12-22T23:38:00Z Corrected done_when: merging and publishing need this ticket closed first (Ticket closure is required before merge), so they cannot be completion criteria. They stay in scope; the tag, the Release workflow result and `npm view safeword version` are recorded in this log after merge.
- 2026-12-22T23:30:00Z Cursor Bugbot flagged arcadeai-labs/safeword#2 after it merged: `sameWorkReviews` counts overlap on targets the review excluded as oversized generated files, so a newer objection sharing only such a file can supersede an approval. It errs toward blocking (a fresh review clears it). Maintainer decision 2026-12-22: ship 3.0.4 with it unchanged and fix it in 3.0.5.
- 2026-12-22T23:26:54.215Z Started: Created ticket NK0Q7B
- 2026-12-22T23:27:46.024Z Phase: intake → implement
- 2026-12-22T23:31:07.397Z Phase: implement → verify
- 2026-12-22T23:42:31.147Z Phase: verify → done
