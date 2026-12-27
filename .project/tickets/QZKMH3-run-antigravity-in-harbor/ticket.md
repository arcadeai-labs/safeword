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
- 2026-12-26T21:25:00.000Z Verified CLI Antigravity host-contract suite (11/11), Harbor offline tests (root 155, scenario 78, intake, delivery, Node spend 8/8), and end-to-end Docker image build + packaged runtime install + D-Bus/gnome-keyring plugin discovery + PreToolUse hook enforcement + branch setup + credential cleanup.
- 2026-12-27T02:16:00.000Z Live Docker trial fixes ledger (every issue uncovered & fixed so far):
  - **Safeword CLI / hook bugs on `origin/main` uncovered by Harbor:**
    1. **Post-update `agy --version` check (`packages/cli/src/antigravity/profile.ts`):** Initially ported `2c8ec5d` so `agy 1.6.4` reported loaded plugin inventory rather than demanding a downgrade to `1.6.1`; superseded cleanly upon rebasing onto PR #83 (`719af0e`, `isSupportedAntigravityVersion` `>= 1.6.1` SemVer + banner extraction).
    2. **Packaged plugin self-install (`packages/cli/src/antigravity/profile.ts`):** `stageProfile()` hardcoded `packages/cli/dist/runtime/cli.js`, which fails when installing from a standalone packaged plugin bundle (`<plugin>/runtime/cli.js` without `dist/`). Added fallback to `packagedRuntime` (`<packageRoot>/runtime/cli.js`).
    3. **Missing `ANTIGRAVITY_CONVERSATION_ID` run-identity resolution (`packages/cli/templates/hooks/lib/run-identity.ts`, `write-review-stamp.ts`):** Uncovered in live `delivery` run 1 at `plan-implementation`. `resolveRunIdentity()` grouped `antigravity` with `opencode` without reading `process.env.ANTIGRAVITY_CONVERSATION_ID` (which `agy` exports to every `run_command`), and `write-review-stamp.ts` only allowed a receipt-backed fallback for `opencode`. That blocked `project runtime write-review-stamp`, `safeword ticket approve-plan`, and `/verify` + `/audit` skill-invocation proofs. Fixed in `2595cb5` (also scrubbing `ANTIGRAVITY_CONVERSATION_ID` from `test-runner.ts` subprocesses).
    4. **Bundled `<plugin>/runtime/cli.js` self-trust (`packages/cli/templates/hooks/lib/safeword-cli.ts`):** `bundledPluginCli()` only recognized `runtime/hooks/lib`, not `runtime` itself, so running `bun <plugin>/runtime/cli.js ticket approve-plan` directly fell back to `bun x safeword@<ver>` over the network instead of trusting its own local `runtime/cli.js`. Fixed in `2595cb5`.
    5. **Multi-block `edit_file` (`Edits: [...]`) reconstruction & `scenario-gate` host exemption (`packages/cli/src/antigravity/hooks.ts`, `packages/cli/templates/hooks/pre-tool-quality.ts`):** Uncovered in live `delivery` run 2 (`write-review-stamp` succeeded with real `ANTIGRAVITY_CONVERSATION_ID`, then advancing `scenario-gate → plan-implementation` hit `pre-tool-quality.ts:1255`). `hooks.ts` now maps `edit_file` `Edits` arrays to `MultiEdit` payloads, and `pre-tool-quality.ts:1255` now includes `'antigravity'` alongside `['cursor', 'opencode']` because Antigravity does not install the Claude-only `scenario-handoff.ts` hooks.
    6. **Accept `'antigravity'` as `reviewer_agent` on sealed `fresh-context` / `self-review` continuations (`packages/cli/src/review/job.ts`, `intake-receipt.ts`, `review-presentation.ts`, `packages/cli/templates/hooks/lib/review-ledger.ts`, `write-review-stamp.ts`):** Uncovered in live `delivery` run 3 (`write-review-stamp` and `ticket approve-plan` succeeded at `plan-implementation`, then when external reviewers failed at `plan-execution` and `agy` ran `review continue --tier self-review`, `job.ts` `hasReviewerIdentity()` rejected `reviewer_agent: "antigravity"` as `REVIEW_JOB_INVALID` because `hasReviewerIdentity`, `intake-receipt.ts`, `review-presentation.ts`, `review-ledger.ts`, and `write-review-stamp.ts` only listed `['claude', 'codex', 'cursor', 'opencode']`). Aligned all five with `REVIEW_AUTHORS`, keeping `degraded` (`standard` coverage) restricted to headless `REVIEW_AGENTS` (`claude`, `codex`, `opencode`) in `review-presentation.ts` while allowing `antigravity` / `cursor` for `reduced` continuations (`clarify-review-coverage.feature:45`).
  - **Harbor harness & Docker fixes:**
    7. **`agy` CLI installer flags & Linux keyring (`experiments/harbor/intake/csv/environment/Dockerfile`, `intake/agy_auth.py`):** `https://antigravity.google/cli/install.sh` only accepts `--dir` (rejecting `--skip-path --skip-aliases`), and Linux `agy` requires `dbus-run-session` + `gnome-keyring-daemon --unlock --components=secrets`.
    8. **macOS one-click browser OAuth relay (`experiments/harbor/intake/agy_auth.py`):** Added `--network host` + `/usr/local/bin/xdg-open` URL relay → macOS `open` (`01475a0`) so `python -m intake.agy_auth login` completes in the host browser without pasting codes.
    9. **Container supervisor module path (`experiments/harbor/supervise-antigravity.mjs`):** Moved `supervise-antigravity.mjs` next to `trial-spend.cjs` (`e7ae5ad`) so `./trial-spend.cjs` resolves identically on host and inside `/logs/agent/`.
    10. **Shared `XDG_STATE_HOME` for review HMAC verification (`experiments/harbor/intake/agy_auth.py`, `intake/agent.py`):** Uncovered in live `intake` smoke run 1 (`$1.98`) and verified passing in run 2 (`outcome: "passed"`, `$1.89`, `990c584`). `run-agy.sh` isolates `HOME=/root/intake-agy` for credentials, which caused Safeword's `review-integrity.key` to land under `/root/intake-agy/.local/state` while Harbor's `intake_cutoff.py` / `scenario/cutoff.py` ran with `HOME=/root`. Pinning `XDG_STATE_HOME=/root/.local/state` across both keeps credentials isolated while sharing the ephemeral review HMAC key.
    11. **Accept both metered cross-agent reviewers (`claude` and `codex`) for Antigravity in `delivery/grade.py` (`experiments/harbor/delivery/grade.py`):** Uncovered during live `delivery` run 3 when another host Claude session rotated the Keychain `accessToken` mid-run and Safeword's `review/policy.ts` (`preferred: 'claude', independentFallback: 'codex'`) fell back to metered cross-agent `codex` (`gpt-6.1-sol`). `delivery/grade.py` previously assumed a two-host world (`actual_reviewer == setup["reviewer"]`); updated `is_independent()` to accept either metered cross-agent provider (`{"claude", "codex"}`) when `author == "antigravity"`.
    12. **Propagate container `.gitconfig` into `AGY_HOME` (`experiments/harbor/intake/agy_auth.py`):** Uncovered in live `delivery` run 4 (`jobs/agy-delivery-v4`). `delivery/run.py` configures `git config --global user.name Harbor` in `/root/.gitconfig`, which `HOME=/root/intake-agy` hid on `agy`'s first `git commit` (costing an extra retry step). `run_agy_script()` now copies `$orig_home/.gitconfig` into `$AGY_HOME/.gitconfig` on first launch.
    13. **Pin multi-arch Linux `agy` GCS release tarballs + SHA-512 checksums in `comparison.json` (`experiments/harbor/intake/agy_auth.py`, `resolve_comparison.py`, `intake/run.py`, `intake/csv/environment/Dockerfile`):** Replaced unpinned `curl ... install.sh | bash` with SHA-512-verified multi-arch (`linux_amd64` + `linux_arm64`) release tarballs resolved from Google's Linux release manifests, making frozen `comparison.json` snapshots reproducible across future `agy` auto-updates and fail-fast when a custom task `Dockerfile` omits `ARG AGY_*`.
    14. **Explicit `--antigravity` opt-in & automatic `~/.gemini/harbor-agy-auth.tar` default (`experiments/harbor/resolve_comparison.py`, `intake/run.py`, `intake/agent.py`, `README.md`, `intake/README.md`):** Stopped `SAFEWORD_EVAL_AGY_AUTH` from implicitly adding Antigravity to Claude/Codex comparisons; added `--antigravity` flag on `resolve_comparison.py`, automatic fallback to `~/.gemini/harbor-agy-auth.tar`, actionable preflight errors in `launch()`, and empirical `--budget 22` guidance in `README.md`.
    15. **Keep container-uploaded `scenario/review_policy.py` stdlib-only & anchor `ARG` Dockerfile pinning (`experiments/harbor/scenario/review_policy.py`, `scenario/test_verifier.py`, `intake/run.py`, `intake/test_runner.py`):** Removed `from intake.run import expected_reviewer` in `scenario/review_policy.py` (which `ScenarioAgent.setup` uploads standalone into `/opt/intake-assessment/review_policy.py` without the `intake` package) and anchored `pin_dockerfile_arg()` to line-level `ARG <NAME>` directives so preceding comments cannot shadow real `ARG` instructions.
- 2026-12-27T04:45:00.000Z Live trial milestones verified:
  - **Live `intake` trial (`jobs/agy-intake-smoke-v2`, `intake-bookmark-specified`):** Passed end-to-end (`outcome: "passed"`, `edits_before_handoff: []`, `review_calls: 1`, `$1.89` total spend across 3 `gemini-4-carbon-medium` turns + cross-agent `claude-opus-5-5` Product Plan approval + `review advance-intake`).
  - **Live `delivery` trial (`jobs/agy-delivery-v4`, `reservation`):** Cleared every planning and implementation gate end-to-end with zero CLI or hook errors (`intake`, `scenario-gate`, `plan-implementation` + `approve-plan`, `plan-execution` + `coding-authorization`, and 4 of 6 outside-in TDD RED → `executable-red` Claude Opus review → GREEN → ledger SHA loops, earning `11` independent `claude-opus-5-5` reviews) before `supervise-antigravity.mjs` cleanly enforced `combined_cap` (`conclusive: 0`, `$15.08` combined spend: `$11.14` author + `$3.94` reviewer).
  - **Full live `delivery` trial (`jobs/agy-delivery-v5`, `reservation`, `--budget 22`, `58m31s`):** Passed end-to-end with **`{"reward": 1, "conclusive": 1, "feature_works": 1, "ticket_done": 1, "independent_reviews": 19}`** across 2 turns (`01-antigravity.jsonl`, `02-antigravity.jsonl`), `$21.94` total spend (`$15.73` `gemini-4-carbon-medium` author + `$6.21` cross-agent `claude-opus-5-5` reviewer across `21` review calls), completing all 7 BDD scenarios (`10/10` Cucumber acceptance scenarios passing), `/quality-review`, `/verify`, `/audit`, `delivery-proof:v1` receipts, and ticket closure (`phase: done`, `status: done`).
