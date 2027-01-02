---
id: 5P3F4R
slug: catch-bypassed-edit-checks-directly
type: task
phase: done
status: done
created: 2027-01-02T15:33:53.541Z
last_modified: 2027-01-02T15:33:53.541Z
---

# Catch Codex and Grok edits that slip past Safeword's checks

**Goal:** Direct tests fail if Codex checks the wrong project or Grok skips the shared edit check

**Why:** Only the source checker or unrelated tests catch these today, and [issue 139](https://github.com/arcadeai-labs/safeword/issues/139) (Part 2) retires the checker

**Out of Scope:** Removing the source checker, the other replacements listed in Part 2, and any change to shipped code.

**Done When:** With each fault put back, at least one of the new tests fails. Without the faults, they all pass.

**Tests:** `packages/cli/tests/commands/codex-hook.test.ts` runs the real Codex hook from a separate plugin directory. `packages/cli/tests/integration/cursor-pretooluse-gate.test.ts` runs the real Grok adapter with one review option turned off.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2027-01-02T15:33:53.541Z Started: Created ticket 5P3F4R
- The existing Codex test for the launch checkout runs the hook from inside the project, so it can't see this fault. Real Codex runs the hook from the plugin directory.
- In a Git project, an ordinary code edit is still blocked with the Codex fault in place, because the shared gate finds the project from the edited file. Closing a feature with no scenarios is allowed, and so is a code edit outside Git. The tests cover those two.
- `crossModelReview` is the third option the source checker watches. Nothing outside the checker reads it any more, so there is no test for it.
- 2027-01-02T15:37:56.249Z Phase: intake → done
- Loosened the Codex cases after closing: they matched long phrases from the block messages, so rewording a message would have failed them. They now check for a block that names `test-definitions.md`, and both still fail with the Codex fault in place.
