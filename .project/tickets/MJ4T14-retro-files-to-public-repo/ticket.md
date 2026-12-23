---
id: MJ4T14
slug: retro-files-to-public-repo
type: task
phase: done
status: done
created: 2026-12-22T23:55:26.248Z
last_modified: 2026-12-22T23:55:26.248Z
scope:
  - "Point the retro's GitHub REST filing, duplicate search and fix-landed checks at arcadeai-labs/safeword"
  - "Point the retro filer agent, the retro-filer skill, the retro and self-report-filing guides, and the stop hook's filing message at arcadeai-labs/safeword"
  - "Point this repository's check-retros maintainer skill, which lists and reads retro issues, at arcadeai-labs/safeword"
  - "Regenerate the Codex bundle, historical catalogue, lifecycle fixtures and this repository's installed copies, including the Cursor copy of the filer agent"
out_of_scope:
  - "Plugin marketplace sources, README links and package metadata that still name ArcadeAI/safeword"
  - "Historical references in tickets, learnings, designs, the Codex migration backup and the disabled relay's readiness evidence"
  - "Filing the findings already queued on this machine"
done_when:
  - "The retro's REST calls, filer prompts, guides and stop-hook message name arcadeai-labs/safeword, and no retro filing surface still names ArcadeAI/safeword"
  - "Retro, wiring and schema tests pass, and all 5 generated surfaces are current"
---

# File Safeword's retro findings on the public repository

**Goal:** Retro findings and their duplicate checks go to arcadeai-labs/safeword, the public repository users can see.

**Why:** The retro still targets ArcadeAI/safeword, which now redirects to the private development archive. Filing fails for anyone without access to it, so findings stay queued and the stop hook keeps asking to file them.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-23T00:22:00Z Implement review b04b82d7 (Codex, cross-agent) approved all 12 hand-edited files. The stamp writer refused to bind it ("did not cover the work") because this checkout's `origin` shares no history with the public repository, so the implement exit is a skip citing that review.
- 2026-12-23T00:12:00Z Intake review 80dbe8ab found `.claude/skills/check-retros/SKILL.md` still lists and reads retro issues on ArcadeAI/safeword. Retargeted it and added it to scope. Also synced `.cursor/agents/safeword-retro-filer.md`, which `safeword install` left on the old name; it now matches its template byte for byte.
- 2026-12-23T00:02:00Z Retargeted the retro: `UPSTREAM_REPO` in `packages/cli/src/retro/github-rest.ts`, the shared filing invariant in `schema.ts`, and five templates (filer agent, retro-filer skill, retro and self-report-filing guides, `retro-filing-gate.ts`). RED first: six tests in `github-rest.test.ts`, `retro-filer-agent-defs.test.ts` and `retro-filing-gate.test.ts` failed on the old name, then passed. Regenerated surfaces and the dogfood install; reverted the unrelated Harbor dev-dependency additions `safeword install` made. Retro, wiring and schema tests: 707 passed in 23 files.
- 2026-12-22T23:55:26.248Z Found: `gh api repos/ArcadeAI/safeword` resolves to the private `arcadeai-labs/safeword-archive`, so the retro filer could not see the tracker and 5 findings stayed queued.
- 2026-12-22T23:55:26.248Z Started: Created ticket MJ4T14
- 2026-12-23T00:10:44.340Z Phase: intake → implement
- 2026-12-23T00:16:38.270Z Phase: implement → verify
- 2026-12-23T00:58:11.090Z Phase: verify → done
