# Verification Report: QZKMH3 — Run Antigravity in Harbor evaluations

## Evidence Summary

1. **CLI Antigravity Profile & Standalone Bundle Installation (`packages/cli`):**
   - `scripts/dev bun run --cwd packages/cli test tests/host-contract/antigravity.test.ts`: **11/11 passed** (including post-update `agy --version` inspection without downgrade requirement and installing into a fresh `$HOME` + project directly from a packaged Antigravity plugin bundle without `dist/`).
   - `scripts/dev npx eslint packages/cli/src/antigravity/profile.ts packages/cli/tests/host-contract/antigravity.test.ts`: **0 errors, 0 warnings**.
   - `scripts/dev bun run --cwd packages/cli typecheck`: **passed**.

2. **Harbor Spend Meter, Model Resolution & Offline Runners (`experiments/harbor`):**
   - `node --test ./test-*.cjs`: **8/8 passed** (including Antigravity uncached `input_tokens` + `cache_read_tokens` pricing, `intake/supervise-antigravity.mjs` live step + cumulative `result.usage` reconciliation across resumed `--conversation` turns without double-counting, `author_model_mismatch` stop, and `combined_cap` stop).
   - `uv run --locked python -m unittest discover` across root (`155` tests), `intake`, `delivery`, and `scenario` (`78` tests): **all passed** (including `resolve_comparison.py` default `gemini-4-carbon-medium` and `agy --version`, `intake.run` `prepare` packaging `antigravity-plugin/` into `bundle.tar` and pinning `ARG AGY_VERSION`, `agy` CLI alias normalization, `IntakeAgent` & `DeliveryAgent` author invocations and `/root/intake-agy` credential cleanup, `scenario` streamed `text_delta` + `ask_question` reconstruction, and `forwarded_event` audit matching).

3. **Real End-to-End Docker Verification (No Model Calls):**
   - Built Harbor Docker image from `intake/csv/environment/Dockerfile` + `delivery` starter with pinned `CLAUDE_VERSION=2.1.337`, `CODEX_VERSION=0.178.0`, and `AGY_VERSION=1.6.4` (including `dbus` and `gnome-keyring`).
   - Verified `HOME=/root/intake-agy bun /opt/intake-assessment/bundle/antigravity-plugin/runtime/cli.js install --agents=antigravity --no-input --offline` enrolls `/app` (`"installAgents": "antigravity"`) and installs `/root/intake-agy/.gemini/config/plugins/safeword`.
   - Verified `/opt/intake-assessment/run-agy.sh plugin validate --strict --json` and `plugin list --json` inside an unprivileged container's D-Bus + unlocked `gnome-keyring-daemon` session report `safeword` enabled with `18` public skills and all `5` lifecycle hooks (`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `Stop`).
   - Verified `safeword status --agents=antigravity` reports loaded skills and hooks on `agy 1.6.4`, installed `PreToolUse` hook denies `killall node` inside `/app`, `DeliveryAgent` branch setup starts cleanly on `reservations` with empty `git status --porcelain`, and `rm -rf /root/intake-agy` removes all credential state.
