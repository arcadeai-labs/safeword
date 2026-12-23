---
id: MCR4QJ
slug: check-build-before-release
type: task
phase: implement
status: blocked
created: 2026-12-23T17:17:14.054Z
last_modified: 2026-12-23T17:17:14.054Z
scope:
  - A Harbor runner in `experiments/harbor/delivery/` that has Claude or Codex build the existing reservation feature with Safeword installed, from request to closed ticket, inside Docker.
  - A verdict with three parts reported separately - the hidden checks pass, a feature ticket is closed, and the other provider approved at least one review.
  - A README section with the commands, saying both hosts must pass on the release commit before a release is tagged.
out_of_scope:
  - Running it in CI or on every pull request. It uses model accounts and costs money.
  - Changing Safeword itself, the planning runs, or their recorded results.
  - New features to build, comparisons without Safeword, and repeated trials.
  - Catching code written to fool the hidden checks, or forged tickets and reviews. The author is trusted, so the checks look for honest mistakes.
  - The release itself.
done_when:
  - The planning runs send the same author command as before, and the build run sends it without the wrapper that stops after planning.
  - The build run answers every stop with one fixed approval, ends when the ticket closes, and stops after a fixed number of replies if it never does.
  - The verdict passes only when all three parts pass, and a trial cut off by its budget without passing is reported as inconclusive.
  - In Docker, the untouched starter fails the hidden checks and a known-good solution passes them.
  - A real Codex run and a real Claude run each produce a verdict. This needs the user's Claude token.
---

# Show Claude and Codex can finish a feature before each release

**Goal:** One command has Claude or Codex build a small feature with Safeword in Docker and reports whether it worked, closed its ticket and was independently reviewed.

**Why:** The Harbor runs stop Codex after planning, so nothing shows Codex can finish a feature with a new Safeword version.

## Design

- **Reuse the planning runner.** It already installs the plugin from a Git revision, sets up the other provider as reviewer, meters one shared budget and saves traces. The only thing that ends its author early is a wrapper around the author command, so the command is split from the wrapper and the build run uses it alone.
- **Settle the product questions in the request.** This run tests delivery. The planning runs test whether the author asks. With nothing left to decide, one fixed approval reply is enough, so no model classifies questions and no run waits for an operator.
- **Use the reservation feature.** Its starter and hidden checks already exist and have been passed by both Safeword and plain runs.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-23T17:17:14.054Z Started: Created ticket MCR4QJ
- 2026-12-23T17:11Z The user approved this work ("Add the Codex run"): test code only, two runs capped at about $3 each, and 3.0.5 waits for both hosts to pass.
- 2026-12-23T17:23Z Exercised the real setup and turn routing in Docker for both hosts, with a placeholder token and no model calls. The Safeword plugin installed, Codex signed in and each host got the other provider as reviewer. With real tickets made by the CLI, `route` replied when there was no ticket, replied while the ticket was open and finished once it closed. The launcher then graded both trials.
- 2026-12-23T17:30Z Codex reviews found a run could end early on ticket body text, and that wrong solutions could pass the hidden checks. The ticket header now decides, and `contract.mjs` compares every sequence of three requests with the rules in the request.
- 2026-12-23T17:34Z The user asked to use their existing Claude login from the keychain instead of a new token. Runs get only its short-lived access token, in memory.
- 2026-12-23T17:38Z Graded five solutions in Docker with the real `test.sh`: the untouched starter and three wrong solutions fail, and a known-good one passes. An earlier run with a closed ticket and an approved review scored reward 1.
- 2026-12-23T17:41Z Compared the planning author command from `main` (7bfb0f299) with this branch for both hosts, a first and later replies, and plain and quoted text. All 12 commands are byte-identical. The hidden check now also retries an early reservation after 100 others.
- 2026-12-23T17:42Z Codex's last review (96fbcba5) found no fault in the code. Its one open point is the real Claude and Codex runs, which come next on a local 3.0.5 build. The full CLI suite passed on this branch: 12,452 passed, 21 skipped.
- 2026-12-23T17:39:03.590Z Phase: intake → implement
- 2026-12-23T17:45Z Blocked until arcadeai-labs/safeword PR 43 merges. The real runs need a 3.0.5 build that contains it.
