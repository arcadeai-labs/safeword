---
id: FGH9HC
slug: verify-typescript-before-completion
type: task
phase: done
status: done
created: 2027-01-02T06:18:00.551Z
last_modified: 2027-01-02T14:49:54Z
external_prs: [https://github.com/arcadeai-labs/safeword/pull/152]
scope:
  - Verify changed TypeScript files, project references and direct compiler scripts with the local compiler.
  - Keep completion and PR evidence current and suppress unchanged advice within a session.
  - Correct integration fixtures that count setup files as user edits.
out_of_scope:
  - Sharing verification results across languages, removing Stop checks or changing the release snapshots.
done_when:
  - A missed caller, a missing check or a new ignored declaration prevents stale completion.
  - Covered direct checks pass and identical warnings stay quiet until the failure changes.
  - Focused tests, local verification and both CI runtimes pass.
---

# Prevent false TypeScript completion for developers

**Goal:** Verify that PR #152 rejects stale or incomplete TypeScript checks and accepts valid checks without repeated warnings.

**Why:** A package script passed with a broken caller, whereas valid direct compiler checks were rejected and some hosts repeated unchanged warnings.

This ticket tracks delivery of the [TypeScript design](../../backlog/typescript-verification.md) and the issues found during [review](../../backlog/typescript-verification-red-team.md).

## Tests

- Check a project reference chain with a broken caller and a configless package with a direct compiler command. Try skipping a file and disabling checking.
- Change, delete and add ignored declarations after a pass. Check both ticket completion and PR readiness against the same source.
- Repeat identical failures in Claude Code, Codex and Grok Build. Change the failure and switch sessions. Try closing an unfinished feature and a feature without TypeScript proof in OpenCode.
- Run the affected integration cases with a committed install baseline. Leave full and acceptance suites to CI.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2027-01-02T06:18:00.551Z Started: Created ticket FGH9HC
- 2027-01-02T06:37:52Z Linked the existing branch during delivery. The earlier CI run failed 14 cases on each Node version. Setup files were counted as edits. The isolated fixtures passed locally.
- 2027-01-02T06:37:52Z Reproduced the repeat, OpenCode close, configless and ignored declaration failures. Rechecked these changes after integrating the shared state writer from main.
- 2027-01-02T06:37:52Z Independent review found false rejections on orphan deletions, shared options and first-run generation. All three regression tests failed before the changes and passed afterward.
- 2027-01-02T06:37:52Z Reproduced two false passes in real projects. An extending project skipped the base project's own sources, and a referenced caller had no workspace root config. Separating inheritance from build references surfaced TS2322 and TS18047.
- 2027-01-02T06:37:52Z Added red tests for an ignored generated import and an inherited base.json. Both failed before the fix and passed with it. Local verification passed. The six most affected files passed again after the fix.
- 2027-01-02T06:49:02Z Exercised the initial commit on main, a later README edit and an OpenCode close combined with source or config edits. Corrected fixture baselines and passed 603 focused tests.
- 2027-01-02T06:49:02Z Reproduced the OpenCode status-only edit bypass and changed the adapter to classify the resulting ticket. Independent review approved the two affected hooks. See verify.md for limits.
- 2027-01-02T14:48:39Z Closed after independent review and [CI on 586ff79f](https://github.com/arcadeai-labs/safeword/actions/runs/53268371505). The host fixtures now separate installed files from the ticket change. Relative edits resolve from the host working directory, and editing an already closed ticket no longer triggers another completion check. Both Node versions and all 480 acceptance scenarios passed.
