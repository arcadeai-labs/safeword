---
id: YY2GZ7
slug: retro-posting-opt-in
type: task
phase: done
status: done
created: 2026-12-23T07:43:31.677Z
last_modified: 2026-12-23T08:01:00.000Z
scope:
  - "`selfReport.file` defaults to `false`; only an explicit `true` in `.safeword/config.json` lets Safeword open GitHub issues from the user's account. A missing or malformed config leaves it off"
  - "While it is off, `safeword retro` still extracts and saves findings, opens no GitHub issues, and says so and how to turn posting on"
  - "While it is off, the prompt and stop hooks do not ask the agent to file, and closeout does not report saved findings as unfiled work"
  - "The retro and self-report-filing guides, the retro skill, README and the configuration reference describe the opt-in and that issues come from the user's GitHub account"
  - "This repository's own checked-in `.safeword/config.json` sets `selfReport.file: false`, so cloning it doesn't opt anyone in"
out_of_scope:
  - "The public retro collector (`publicRetrospectiveCollection`), a separate documented setting that is on by default and sends sanitized findings to Safeword's collector. This change leaves its behavior alone, and no text here may claim that findings never leave the machine"
  - "The server-side filing route, which stays disabled until its production checks pass"
  - "Local capture and surfacing, which stay on, and the end-of-session extraction, which still runs"
  - "Filing or deleting findings already saved on a machine"
done_when:
  - "With no `selfReport.file` setting, or a malformed config, a retro with findings makes no GitHub request and saves them locally"
  - "With `selfReport.file: true`, posting works as before"
  - "Retro, self-report, closeout, wiring and schema tests and the acceptance scenarios pass, and all 5 generated surfaces are current"
---

# Post Safeword findings publicly only when a project opts in

**Goal:** Safeword opens public GitHub issues about its own problems only for projects that turned that on.

**Why:** Those issues come from the user's own GitHub account. People don't expect a development tool to do that without asking.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-23T07:43:31.677Z Started: Created ticket YY2GZ7
- 2026-12-23T07:46Z Decided by the maintainer: opening public GitHub issues becomes opt-in ("Make it optin"). It ships in the pull request that points posting at the public repository, because that change would otherwise turn on public posting for everyone.
- 2026-12-23T07:46Z Built in a scratch copy of `9f453ae0b` while this checkout held another change: the new tests failed first (8 failed, 326 passed), then passed with the code. Older tests that expect posting now opt in explicitly. Combined onto this branch after merging public main `ac5479508`, with no conflicts.
- 2026-12-23T07:55Z Codex approved the first version of this ticket (review 5d780bf9) and requested one change to the code (review 9dcc43b9): the public retro collector can still send sanitized findings while posting is off, so "on this machine only" was false.
  - Fixed: the message, guides and skill now say that findings are saved and that no GitHub issues are opened. The tests failed first on the old wording.
  - Clarified: this ticket now covers GitHub issues only, which is what the maintainer decided. Whether the collector should also be opt-in is a separate question for the maintainer.
- 2026-12-23T07:57Z The full run found three older tests that assumed posting was on by default: one in `codex-hook.test.ts`, one in `scenario-handoff.test.ts`, and ORR-010 in the relay's `cli-wiring.integration.test.ts`. Each now opts in explicitly; no product code changed. The two CLI files pass 126/126 and the relay suite passes 198.
- 2026-12-23T07:59Z Codex reviewed those three files (review 12a282b0) and requested one change: the relay tests' shared fixture never opts in, but the relay still files. Answered without a code change:
  - The server-side relay is out of scope here. Shipped builds have it switched off (`relay-readiness-manifest.json` has `enabled: false`), and it needs four credentials set by hand.
  - The review expected those assertions to fail; they pass, because the relay never reads `selfReport.file`. Whoever turns the relay on must decide whether it should. The pull request lists this as a risk.
- 2026-12-23T08:00:29.340Z Phase: intake → implement
- 2026-12-23T08:00:31.829Z Phase: implement → verify
- 2026-12-23T14:12Z Decided by the maintainer: this repository's own config stops posting too ("Turn it off"). It is written as `false` rather than removed, because released versions up to 3.0.4 treat a missing setting as on.
- 2026-12-23T15:20Z Phase: verify → done. The maintainer approved closing the ticket. Codex approved the config change with the ticket text (review 258616c2) and the verification record (review e9422a13).
- 2026-12-23T15:16:48.971Z Phase: verify → done
- 2026-12-23T16:00Z Fixed after closing (Cursor Bugbot on arcadeai-labs/safeword PR 13): when closeout had already asked for filing and the project then turned posting off, closeout reused its saved receipt and kept reporting a filing failure for up to 24 hours. `retroObservationFromReceipt` now treats that receipt as complete while posting is off, and the findings stay on disk. The new test failed first (`complete: false, failure: "filing"`).
- 2026-12-23T16:00Z Review 1b5e15f6 (Codex) asked for the same rule on a fresh run that reports `agent_filing_needed: true`. Not changed, because closeout cannot get that result while posting is off. `fileDirectly` in `commands/retro.ts` returns `agentFilingNeeded: false`. The server route needs `--public-retro`, which closeout never passes. The relay is switched off (`relay-readiness-manifest.json` has `enabled: false`) and out of scope here; if someone turns it on, a `true` from it is a failed delivery that `selfReport.file` does not govern, so closeout should still report it.
