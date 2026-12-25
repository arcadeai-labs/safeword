---
id: 1PQNKT
slug: keep-old-versions-able-to-update
type: task
phase: done
status: done
created: 2026-12-25T05:03:44.428Z
last_modified: 2026-12-25T05:22:00.000Z
scope:
  - "`safeword upgrade` works again as a deprecated alias for `install`, with the same options and result as before pull request 50."
  - The command list, the docs and the bundled Codex plugin include it.
  - The shared test helper keeps `upgrade` tests away from real Claude and Codex profiles, as it does for `install`.
out_of_scope:
  - The other commands and options that pull request 50 removed.
  - The updater undoing an update when Claude or Codex still needs a reload. It did that before pull request 50 too.
done_when:
  - A test runs `safeword upgrade` on a 3.0.4 project and it succeeds. The test fails without the fix.
  - Run by hand on a project installed from the published 3.0.3, the command updates it to the new version, as the build before pull request 50 does.
  - The command contract tests fail if the alias is removed again.
---

# Let projects on older versions keep updating

**Goal:** The update command that released versions run, and tell people to run, works again.

**Why:** Released versions update with `bunx safeword@<latest> upgrade`, which `main` no longer has.

## Root Cause

Pull request 50 removed the old command names. It changed the updater in this repository to run `install` instead. Released versions still run `upgrade`, and their notices for a major version or a failed update tell people to run it too. Checked in v1.0.0, v2.0.0, v3.0.0 and v3.0.4. On `main` it stops with "too many arguments. Expected 0 arguments but got 1: upgrade."

Projects that use the Claude plugin update through Claude instead and are not affected.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-25T04:59Z The user chose "Fix upgrade": bring the command back in a small draft pull request, separate from pull request 48.
- 2026-12-25T05:03:44.428Z Started: Created ticket 1PQNKT
- 2026-12-25T05:04Z Four new checks fail on `main`. The one that runs the command gets the same error as an old version would.
- 2026-12-25T05:06Z With the alias back, that test still failed, because it tried to install into the real Claude and Codex profiles on this Mac. Pull request 50 had also dropped `upgrade` from the test helper that prevents this. Codex refused the change, and nothing in the profiles changed. The helper covers `upgrade` again.
- 2026-12-25T05:21Z Tried three builds on a project installed from the published 3.0.3, with throwaway profiles. Run by hand, `upgrade` fails on `main` and changes nothing. With the fix it updates the project to 3.0.4, with the same result and exit code as the build before pull request 50.
- 2026-12-25T05:21Z Found: 3.0.3's own updater runs the command, sees exit code 2 because the Claude and Codex plugins need a reload, and undoes the update. The build before pull request 50 gives the same result, so this is an older problem and stays out of scope.
- 2026-12-25T05:22Z Codex's first review asked for proof that the bundled Codex plugin has the command (review `75a30a0a-a4d5-4c83-abef-352bf901d698`). Ran `codex-plugin/runtime/cli.js upgrade` on the same 3.0.3 project: it updates it to 3.0.4 with the same result. That file is generated from the same source, and the CLI contract check in CI fails if it falls behind.
- 2026-12-25T05:26Z Codex approved the ticket and the change with no findings (review `44caba43-8401-439c-b7a2-db45a276dd6e`). Moved to implement.
- 2026-12-25T05:29:30.892Z Phase: intake → implement
- 2026-12-25T05:33Z Found: the updater on `main` undoes a successful update for the same reason as 3.0.3's. After three tries it tells people to run the command by hand.
- 2026-12-25T05:50Z Full run in the scratch checkout: 22 tests and 21 scenarios failed. That checkout is under `/private/tmp`, where Safeword refuses to run reviewers, and it had not built the relay package.
- 2026-12-25T06:14Z All 22 tests and all 550 scenarios pass from a normal checkout with the same change.
- 2026-12-25T06:38Z CI passed on `12e1d91c68`.
- 2026-12-25T09:00Z The user said to merge it.
- 2026-12-25T09:03Z Merged `main` at `ed7c7cec8b` (pull request 51) with no conflicts and no generated files to update. 901 affected tests, lint on the changed code and types pass. The bundled Codex copy still updates a 3.0.3 project to 3.0.4.
- 2026-12-25T09:04Z Codex approved every changed file (review `ddeea4d1-8689-4a5d-98dd-7026d07a12a0`) and the verification record (review `a82f828a-800b-45e5-9d4c-1b587d68d771`). The implement exit is a skip citing the first one, because `origin` in this checkout is the private archive and shares no history with the public repository. The merge needs this ticket closed.
- 2026-12-25T09:04:35.360Z Phase: implement → verify
- 2026-12-25T09:05:04.878Z Phase: verify → done
