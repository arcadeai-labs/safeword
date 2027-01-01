---
id: 5K7SG1
slug: isolate-opencode-review-test
type: task
phase: done
status: done
created: 2026-12-31T16:48:54.402Z
last_modified: 2027-01-01T01:23:34.000Z
scope:
  - Isolate the generated OpenCode and Claude review workflow tests that share the Codex fixture.
out_of_scope:
  - Production routing, plugin snapshots, contributor profiles and the installer version fix.
done_when:
  - Neither workflow can launch a contributor's reviewer from the inherited search path.
  - The generated commands still run their packaged runtimes and reach the fixture Codex reviewer.
---

# Keep contributor review tools out of offline workflow tests

**Goal:** Run generated review workflows with only the fixture reviewer, even if Claude is installed.

**Why:** OpenCode prefers Claude and can invoke a contributor's installed client during an ordinary test.

## Tests

- In both workflow tests, put harmless recording commands for Claude, OpenCode and Codex on a controlled parent search path. Even a version or help probe must fail the test if it reaches one of them. Confirm OpenCode reaches the fake Claude before the fix.
- Keep the review subprocess independent of contributor routing settings and credentials.
- Run the full self-contained workflow file offline. Preserve checks on the review packet, selected reviewer, result and absence of project-local runtime files.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2026-12-31T16:48:54.402Z Started: Created ticket 5K7SG1
- 2026-12-31 Reproduced offline. The original launcher appended the contributor's search path. OpenCode invoked the recording Claude executable twice, failing the new assertion even though the fixture Codex could still answer.
- 2026-12-31 Limited the child to the fixture tools and a temporary home. Neither workflow reached a recording command. The original packet and runtime checks still pass.
- 2027-01-01 Full verification and lint passed after merging the shared repair. Review `dee4c0af-02de-484e-87f2-981d4f573b69` approved [the results](verify.md). Both workflows use the same launcher. OpenCode exposed the original leak because its policy tries Claude first.
