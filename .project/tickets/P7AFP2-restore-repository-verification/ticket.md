---
id: P7AFP2
slug: restore-repository-verification
type: task
phase: done
status: done
created: 2026-12-31T22:53:40.366Z
last_modified: 2026-12-31T23:56:19.000Z
scope:
  - Repair type errors in the five Python helpers and tests reported on main.
  - Update affected transitive packages in the workspace and regenerate the lockfile.
out_of_scope:
  - Changes to review routing, installation behavior, test expectations, audit thresholds or exclusions.
done_when:
  - The locked Python type check and unfiltered dependency audit both pass.
  - The affected tools still work with a frozen install, including existing Harbor and CLI checks.
---

# Restore local verification for contributors

**Goal:** Let contributors verify clean changes without inherited Python errors or dependency audit failures.

**Why:** The same 12 typing errors and 12 advisory findings block both delivery branches and main.

## Tests

- Run `scripts/dev uv run --locked mypy .` before and after the repair. Run Harbor unit tests without launching agents.
- Run `scripts/dev bun audit` before and after a frozen install. Exercise affected consumers of glob, minimatch, tar and CSS selectors, including previously supported entry points.
- Run repository verification and check the final diff for unrelated changes.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2026-12-31T22:53:40.366Z Started: Created ticket P7AFP2
- 2026-12-31 Reproduced 12 type errors across five files and 12 audit findings (eight moderate and four low) on main at `588d98a2`. Both reports matched each delivery branch byte for byte.
- Intake review `da1ed813-abcb-4356-98da-e117eabb4d35` approved the scope. Keep mypy strict, with no new ignores. The five files are native-pty.py, codex-hook-review.py, codex-workflow-picker.py, test_agent_cleanup.py and scenario/agent.py. The audit reported glob, minimatch, @isaacs/nonrecursive-glob-match, postcss-selector-parser and tar.
- 2026-12-31 Implementation review `91405f30-c933-4817-9360-9809bd2a7a44` approved the seven changed files. The frozen install succeeded, mypy passed 110 files, and Bun reported no vulnerabilities in 1,335 packages. Harbor ran 161 tests with six skips and no failures. All 51 focused Codex host tests passed offline. The terminal fixture returned the child output and exit status.
- Tested the glob upgrade through OpenCode, npm workspace discovery and rimraf. Both import and require removed only the matching temporary directories. Nested CSS and tar round-trip checks passed.
- 2026-12-31 Full local verification and the final scope check passed. Review `586dd085-d21a-470d-9a06-5b8f7f029ec1` approved [verification](verify.md). [CI](https://github.com/arcadeai-labs/safeword/actions/runs/53052470770) and [Harbor](https://github.com/arcadeai-labs/safeword/actions/runs/53052470710) passed on `76b7ed0c`. The larger lint heap and restricted tool search path work around earlier local issues. No adjustments were needed for the two repaired commands.
