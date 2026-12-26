---
id: QZKMH3
slug: run-antigravity-in-harbor
type: task
phase: done
status: done
created: 2026-12-26T21:13:45.738Z
last_modified: 2026-12-26T21:16:00.000Z
scope:
  - Package and install Safeword's Antigravity (`agy`) profile plugin inside Harbor Docker fixtures for any Git revision, including when `agy` has updated past the release-evidence pin or runs `safeword install --agents=antigravity --offline` from the packaged plugin runtime.
  - Provision disposable Linux Secret Service keyring credentials (`SAFEWORD_EVAL_AGY_AUTH`, created once via `python -m intake.agy_auth login`) inside Harbor containers and delete them on setup error and trial exit, matching Codex's `auth.json` flow.
  - Add verified Gemini Carbon, Neon, Helium, and Hydrogen rates to `experiments/harbor/provider-rates.json`, resolve `antigravity` (default `gemini-4-carbon-medium`) in `resolve_comparison.py`, and meter live step + cumulative conversation spend in `supervise-antigravity.mjs` and `trial-spend.cjs`.
  - Support `antigravity` (and `agy` CLI alias) across `intake`, `delivery`, and `scenario` runners, trace parsers, and graders with Claude as primary cross-agent reviewer.
out_of_scope:
  - Refactoring the legacy Claude-only `compare.sh` (`ComparisonAgent`) baseline-vs-checkout A/B suite across its 8 task Dockerfiles.
  - Running paid live trials automatically in CI.
done_when:
  - `packages/cli` Antigravity host-contract tests pass, including post-update `agy` version inspection and standalone packaged-runtime installation.
  - Offline Harbor unit tests (`unittest` across root, `intake`, `delivery`, `scenario`, plus `test-trial-spend.cjs`) pass with `antigravity` coverage.
  - Real Docker setup and turn routing for `antigravity` succeed without model calls: the image builds with `agy`, `dbus`, and `gnome-keyring`, `safeword install --agents=antigravity` registers an enabled and valid plugin in `agy plugin list --json`, `DeliveryAgent.setup()` starts cleanly on the `reservations` branch, and credentials are wiped on cleanup.
---

# Run Antigravity in Harbor evaluations

**Goal:** Run Antigravity (agy) across Harbor intake, scenario, and delivery evaluations in Docker with subscription login and shared spend metering

**Why:** Claude and Codex run in Harbor intake, scenario, and delivery evaluations, while Antigravity has no Harbor runner, Docker setup, auth provisioning, or spend meter yet

## Out of Scope

- Refactoring `compare.sh` (`ComparisonAgent`, which subclasses Harbor's `ClaudeCode` adapter directly and does not run Codex either).
- Running paid live account trials in CI.

## Done When

- Packaged Antigravity plugin assets build into `bundle.tar` when `antigravity` is selected in `comparison.json` and install cleanly inside Docker via `bun <plugin>/runtime/cli.js install --agents=antigravity --no-input --offline`.
- `python -m intake.agy_auth` provides a one-time `agy login --no-browser` Docker keyring creator (`SAFEWORD_EVAL_AGY_AUTH`, mode `0600`), and `IntakeAgent` provisions and wipes `/root/intake-agy` on every trial and failure path.
- `trial-spend.cjs` and `intake/supervise-antigravity.mjs` price uncached `input_tokens` + separate `cache_read_tokens` and reconcile cumulative `result.usage` per `conversation_id` across resumed `--conversation` turns without double-counting.
- `intake`, `delivery`, and `scenario` runners, trace parsers, and graders accept `antigravity` (and `agy` alias) with Claude as cross-agent reviewer.
- Docker build and non-model `DeliveryAgent.setup()` verification pass end-to-end.

## Tests

- `packages/cli/tests/host-contract/antigravity.test.ts` — post-update `agy --version` inspection (`2c8ec5d`) and installing from a packaged plugin directory (`runtime/cli.js` + `templates/` without `dist/`).
- `experiments/harbor/test-trial-spend.cjs` & `experiments/harbor/test_model_spend.py` — `antigravity` token pricing, `supervise-antigravity.mjs` cumulative session reconciliation + model mismatch + combined budget stop, and `resolve_comparison.py` Antigravity model/version resolution.
- `experiments/harbor/intake/test_runner.py`, `test_agent_cleanup.py`, `delivery/test_delivery.py`, `scenario/test_approval_delivery.py`, `scenario/test_approval_order.py` — fixture preparation, CLI `agy` alias normalization, `IntakeAgent`/`DeliveryAgent` commands and credential cleanup, trace message reconstruction, and cross-agent review grading.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2026-12-26T21:13:45.738Z Started: Created ticket QZKMH3
- 2026-12-26T21:16:00.000Z Phase: intake → implement (confirmed scope with user: multi-agent `intake` + `delivery` + `scenario` stack, account subscription auth via Linux keyring archive like Codex `auth.json`, default model `gemini-4-carbon-medium`).
- 2026-12-26T21:25:00.000Z Verified CLI Antigravity host-contract suite (11/11), Harbor offline tests (root 155, scenario 78, intake, delivery, Node spend 8/8), and end-to-end Docker image build + packaged runtime install + D-Bus/gnome-keyring plugin discovery + PreToolUse hook enforcement + branch setup + credential cleanup. Phase: implement → verify → done.
