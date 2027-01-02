# Product Plan: Simplify Safeword into a lean native-plugin core for builders and maintainers

<!-- safeword:product-plan-contract:v1 -->

## Product Bet

- **Problem / Why now:** Even after Waves 5–8 (`-14,549` non-test LOC across 8 pruning PRs), Safeword carries `125,096` lines of authored non-test code (`139,645` on `main`) plus `359,369` lines of git-tracked plugin bundles and dogfood copies. Over half of that code maintains subsystems that no longer earn their complexity: a `17.2k`-LOC retro/relay/collector telemetry stack whose public routing is compiled off, `24.4k` LOC of dual `< v3.0` copied-hook reconciliation and legacy-to-plugin coexistence shims, a `15.4k`-LOC detached review job daemon with six context-hashing layers, a `9.1k`-LOC 8-phase planning/checklist state machine, `6.9k` LOC of TypeScript-AST self-policing inside `src/` and `cli/scripts/`, and `5.0k` LOC of bundled ESLint rules and virtualenv mutators.
- **Expected outcome:** Safeword ships `v4.0` at `<= 60,000` authored non-test LOC (`~57,500` target, `-59%` from `main`) with one native-plugin delivery architecture across all 5 hosts, one 4-phase feature workflow (`spec -> scenarios -> implement -> verify`), one synchronous stateless cross-vendor review command, zero background telemetry services, and zero copied `.safeword/hooks/` trees in customer repositories.
- **Persona outcome inventory:**
  - **Technical Builder (TBU):** Installs Safeword as a native host plugin that leaves only `.safeword/config.json` and `.project/tickets/` in their repository, respects their existing linter/test toolchain without mutating configs or virtualenvs, runs fast boundary hooks, and completes cross-vendor reviews via a single foreground CLI command; if no alternate reviewer CLI is installed, gets an explicit degraded/skip path without hanging background workers.
  - **Non-Technical Builder (NTB):** Keeps deterministic protection against untested code, runaway 1,200+ LOC diffs, and unverified `Done` claims across Claude Code, Codex, OpenCode, Grok Build, and Antigravity, with plain-language blocks, zero background network calls or surprise token burn (unless `retro: true` is explicitly opted in for local friction logging), and half the phase ceremony before coding starts.
  - **Safeword Maintainer (SWM):** Works in a single-architecture `<= 60k`-LOC codebase where skills and hooks compile from one portable source into native plugins at build/release time, without hand-maintaining dual copied-hook migrations, 18-shard AST variable-name proofs, or 327k lines of committed bundle diffs on feature branches.
- **Known facts:**
  - Exact `git ls-files` census on `origin/main` (`3f9d7f29d1`): `139,645` authored non-test non-MD LOC (`126,338` in `packages/*/src` + `templates/`, `13,307` in build/repo scripts), dropping to `125,096` LOC once open PRs `#102`, `#105`–`#106`, and `#108`–`#111` merge.
  - Public routing to `packages/retro-collector` and `packages/retro-relay` is compiled off in current releases while accounting for `17,224` non-test LOC end-to-end.
  - `packages/cli/src/host-contract/source-ownership.ts` (`1,291` LOC) and `owner-inventory.ts` (`935` LOC) embed TypeScript AST self-tests inside `packages/cli/src/` with zero runtime CLI callers outside `packages/cli/scripts/check-host-contract.ts`.
  - All 5 supported agent hosts now support native plugin/package surfaces (`plugin/`, `codex-plugin/`, `opencode-v2-plugin/`, Grok Build/Cursor plugin, Antigravity profile plugin).
- **Assumptions:**
  - Running `safeword review run` synchronously as a foreground agent CLI tool call (5–10 minute host Bash timeout) rather than inside a 30-second `PreToolUse` hook avoids host timeouts without needing `review/job.ts`'s detached worker daemon.
  - Pre-`v3.0` copied-hook repositories can transition cleanly through a final `npx safeword@3` migration command before upgrading to `v4.0`, rather than carrying `< v3.0` migration machinery inside `v4.0` forever.
- **Unresolved product decisions:**
  - **D1 (`M1` — RESOLVED):** Keep all retro & friction collection **100% local (`0` network egress, `0` servers, `0` background daemons, `0` vendor transcript scrapers)** in a single unified ledger `<git-common-dir>/safeword/retros.jsonl` (`.safeword/retros.jsonl` fallback outside git) across Claude Code, Codex, Antigravity (`agy`), Grok Build (IDE & CLI), and OpenCode: Writer A (`source: "auto"`) always records deterministic machine signals (hook/CLI crashes, `2x+` gate bounces, `skip:` overrides, invalid CLI flags/subcommands), and Writer B (`source: "agent"`) records qualitative `bug | rough-edge | gap` findings via `safeword retro record` when `retro: true` is opted in (event-driven hook nudges + ticket wrap-up) or `/retro` is invoked (`safeword retro` views/clears locally).
  - **D2 (4-phase vs 5-phase workflow in `M3`):** Fold `impl-plan.md` into `spec.md` (`spec -> scenarios -> implement -> verify`, 4 phases) or keep a lightweight `plan` phase (`spec -> scenarios -> plan -> implement -> verify`, 5 phases) without Phase 6 `plan-execution` / `delivery-checklist`?
  - **D3 (TDD ledger granularity in `M3`):** Check `.feature` / test-file existence + green `Done`-gate execution only, or keep a simplified per-scenario checkbox check without commit-SHA archaeology and `executable-red` review receipts?
  - **D4 (ESLint presets in `M5`):** Extract `packages/cli/src/presets/` (`2,902` LOC) into a standalone `@safeword/eslint-config` package/repo or retire Safeword-authored ESLint presets altogether?
  - **D5 (Release bundle tracking in `M6`):** Keep committed `plugin/` and `codex-plugin/` snapshots only on tagged release branches/artifacts (removing `327k` bundled lines from `main`), or keep marketplace snapshots on a dedicated `marketplace` release branch because Claude/Codex marketplaces clone a git ref directly?
- **Success threshold:** Authored non-test, non-Markdown code across the monorepo is `<= 60,000` LOC (at least a 52% cut from post-Wave-8 and 57% from `main`), `.safeword/` in enrolled customer repos contains zero copied hook/skill files, and Harbor behavioral evals show no regression on test-first compliance or defect escape rate vs. `v3.0.4`.
- **Project non-goals:** Dropping any of the 5 supported agent hosts, removing deterministic `PreToolUse` test-before-code or 1,200-LOC blast-radius enforcement, removing cross-vendor adversarial review, or deleting Harbor behavioral eval coverage for retained workflows.
- **Reversibility:** `one-way: public API and migration` (`M1`–`M3` can ship incrementally on `v3.x`, while `M4`–`M6` cross the `v4.0.0` major semver boundary for CLI subcommands, `.safeword/` layout, and `< v3.0` migration removal).

## Jobs To Be Done

### lean-native-plugin-core.TBU1 — Use Safeword guardrails without repo clutter, toolchain mutation, or multi-stage ceremony

**Persona:** Technical Builder (`TBU`)

> When I enable Safeword on an existing repository in Claude Code, Codex, OpenCode, Grok Build, or Antigravity, I want guardrails and cross-vendor reviews delivered natively from my agent plugin without copying hook trees into my repo, mutating my linter/virtualenv setup, or stepping through eight ticket phases, so I can ship tested features fast with clean diffs.

#### lean-native-plugin-core.TBU1.R1 — Customer repositories carry configuration and tickets, never copied runtime code

Enrolling a project in Safeword `v4.0` writes only `.safeword/config.json` (plus gitignored transient state/review receipts) and project-owned `<namespace-root>/` artifacts — never copied `.safeword/hooks/`, `.safeword/scripts/`, `.safeword/guides/`, or `.venv`/linter rewrites.

#### lean-native-plugin-core.TBU1.R2 — Feature work advances through at most four natural artifact boundaries

A feature ticket progresses from `spec` to `scenarios` to `implement` to `verify` (`done`), gated by artifact completeness, test-before-application-code enforcement, a stateless content-hash-bound review receipt, and green `Done` verification rather than separate `plan-execution`, `delivery-checklist`, or `executable-red` sub-loops.

#### lean-native-plugin-core.TBU1.R3 — Cross-vendor review completes synchronously and verifies via a single content-bound receipt

Running `safeword review run <kind>` invokes an alternate vendor CLI synchronously in the foreground and writes one content-SHA-bound receipt file under `.safeword/reviews/`, which `PreToolUse` phase gates verify in `< 5ms` without spawning `safeword review status` subprocesses or detached background workers.

### lean-native-plugin-core.NTB1 — Get deterministic agent safety and transparent local error drafts without background network magic

**Persona:** Non-Technical Builder (`NTB`)

> When I direct an AI coding agent in plain English, I want Safeword to deterministically block untested code and unverified completion claims while never making uninitiated background issue-filing network calls, so I stay in control of what ships and what leaves my machine.

#### lean-native-plugin-core.NTB1.R1 — Deterministic boundary gates hold identically across all five native hosts

Across Claude Code, OpenAI Codex, OpenCode, Grok Build, and Antigravity, agents cannot edit application code on an active feature without scenario tests, exceed the 1,200-LOC uncommitted blast-radius cap, or close work without passing the repository's real test and scope checks.

#### lean-native-plugin-core.NTB1.R2 — Friction and fault collection is strictly local-only and opt-in for AI notes

Safeword never transmits telemetry, scrapes private vendor transcript folders, or files remote GitHub issues; deterministic faults, gate bounces, `skip:` overrides, and invalid CLI calls append locally (`source: "auto"`) to `<git-common-dir>/safeword/retros.jsonl`, while qualitative `bug | rough-edge | gap` notes (`source: "agent"`) are recorded via `safeword retro record` only when `retro: true` is opted in or `/retro` is explicitly invoked across Claude Code, Codex, Antigravity (`agy`), Grok Build, and OpenCode.

### lean-native-plugin-core.SWM1 — Evolve all five host plugins from one `<= 60k`-LOC single-architecture codebase

**Persona:** Safeword Maintainer (`SWM`)

> When I modify a Safeword gate, skill, or host adapter, I want one native-plugin delivery path and behavioral E2E tests instead of dual copied-hook reconciliation, AST variable-name policing, and 327k lines of committed bundle snapshots, so I can ship changes safely with under half the code to maintain.

#### lean-native-plugin-core.SWM1.R1 — Authored non-test codebase remains at or below 60,000 LOC

Total git-tracked authored non-test, non-Markdown code across `packages/` and `scripts/` does not exceed `60,000` LOC once `M1`–`M6` complete.

#### lean-native-plugin-core.SWM1.R2 — `packages/cli/src/` ships zero test harnesses or source-AST self-linters

All host conformance fixtures, mock-LLM/PTY harnesses, and repository structure checks live under `tests/` or `experiments/harbor/`, never compiled into `packages/cli/dist/` or `packages/cli/src/`.

## Shape

### M1 — Unified In-Host Local Friction Ledger (`~-17,590` LOC)

- **Outcome:** Deletes `packages/retro-relay`, `packages/retro-collector`, `@secretlint/*` (28 bundled runtime rule packages), `packages/cli/src/retro/*`, all detached `Stop` transcript extractors/spools/filers (`stop-retro.ts`, `stop-retro-filing.ts`, `retro-extract.ts`, `retro-trigger.ts`, `retro-draft-spool.ts`, `drain-retro-spool.ts`, `retro-filing-gate.ts`, `retro-nudge.ts`, `safeword-retro-filer`), and 4 hosted deploy/reconcile workflows; replaces them with a ~180-LOC zero-network, zero-daemon, zero-transcript-parser unified ledger (`<git-common-dir>/safeword/retros.jsonl`) capturing deterministic `source: "auto"` signals plus opt-in (`retro: true`) event-driven and `/retro` `source: "agent"` `bug | rough-edge | gap` entries natively across Claude, Codex, Antigravity (`agy`), Grok Build (IDE & CLI), and OpenCode (`safeword retro` to view/clear, `safeword retro record` to log).
- **Non-goals:** Any outbound network transmission, GitHub API/MCP issue filing, hosted relay/collector services, or changing `PreToolUse` / `Done` quality gates.

### M2 — Retire Production-Embedded AST Self-Proofs and Move Conformance Harnesses to Tests (`~-6,900` LOC)

- **Outcome:** Deletes `packages/cli/src/host-contract/{source-ownership,owner-inventory,native-handler-discovery}.ts` and `packages/cli/scripts/{check-codex-internal-reference,run-host-contract-proof,check-host-contract,lib/resource-propagation*}.ts`, moves `src/opencode/conformance-fixture.ts` to `tests/`, and leaves a ~800-LOC portable plugin compiler backed by 1 real smoke E2E test per host (`v3.x`-compatible).
- **Non-goals:** Altering user-facing CLI commands or host runtime hook behavior.

### M3 — Collapse 8-Phase Planning Bureaucracy to a 4-Phase Workflow (`~-10,200` LOC)

- **Outcome:** Collapses `intake -> define-behavior -> scenario-gate -> plan-implementation -> plan-execution -> implement -> verify -> done` to `spec -> scenarios -> implement -> verify` (absorbing queued `W3-10` + `W4-3`), retiring `src/execution-plan/*`, `commands/{delivery-checklist,plan-approval,advance-intake,ticket-reconcile-parent}`, `ticket-split/`, and `hooks/lib/{inspiration,product-plan-contract,plan-gate,phase-provenance,checkbox-transitions,bash-ledger-writes}.ts`.
- **Non-goals:** Removing `.feature` test-first enforcement, spec `scope`/`done_when` prerequisites, 1,200-LOC blast-radius gating, or `Done`-gate test/scope verification.

### M4 — Stateless Synchronous Cross-Vendor Review Runner (`~-13,000` LOC)

- **Outcome:** Replaces `packages/cli/src/review/job.ts` (detached worker daemon + HMAC job store) and the multi-layer planning hash/handoff stack (`planning-context-identity.ts`, `planning-role-context.ts`, `approval-ledger.ts`, `scenario-handoff.ts`, `execution-plan-output.ts`, `write-review-stamp.ts`, `verify-stamp-claims.ts`) with a ~2,400-LOC synchronous `safeword review run <kind>` that writes `.safeword/reviews/<sha>.json` for `< 5ms` local hook checks.
- **Non-goals:** Dropping cross-vendor reviewer routing (`claude` <-> `codex` <-> `opencode`) or structured adversarial review rubrics.

### M5 — Unbundle ESLint Presets and Toolchain Mutators (`~-5,000` LOC)

- **Outcome:** Extracts or retires `packages/cli/src/presets/` (`2,902` LOC), `src/upstream-monitor/` (`735` LOC), `utils/eslint-auto-patch.ts` (`282` LOC), and `packs/{python,rust}/setup.ts` (`1,463` LOC), keeping lightweight `test-plan` command discovery and post-edit auto-format hooks that delegate to the repository's existing toolchain.
- **Non-goals:** Removing post-edit formatting (`hooks/lib/lint.ts`) or multi-language test/typecheck discovery (`test-plan`).

### M6 — `v4.0` Native-Plugin-Only Delivery & Release Snapshot Diet (`~-14,800` LOC)

- **Outcome:** Ends pre-`v3.0` copied-hook project delivery on the `v4.0.0` major boundary, retiring `reconcile.ts`, 80% of `schema.ts`, `claude-plugin/{cleanup,migration-state,legacy-classifier,catalogue}`, `codex-plugin/{operations,profile-proof,finalization,legacy-config,migration}`, `.safeword/` dogfood hook copies, and `main`-branch tracking of built `plugin/` / `codex-plugin/` bundles (moving marketplace snapshots to release tags or a dedicated release branch).
- **Non-goals:** Breaking native plugin installs on Claude Code, Codex, OpenCode, Grok Build, or Antigravity.

## Killer Demo

> For a **Technical or Non-Technical Builder** starting with a real TypeScript or Python repo, running `safeword install` adds **one** `.safeword/config.json` file (zero copied hook scripts, zero mutated linter/venv files), guides a new feature through 4 crisp steps (`spec -> scenarios -> implement -> verify`) with synchronous cross-vendor review, and blocks an untested edit in `< 20ms` — all powered by a Safeword codebase under **`60,000` non-test LOC** (`< 50%` of `v3.0.4`).

## Surfaces

Affected:

- Safeword CLI
- Agent Plugins 1.0
- Claude Code
- OpenAI Codex
- OpenCode
- Grok Build
- Closeout Cleanup Guard — retired in Wave 8 PR #1 (`#110`) prior to `M1`
- Retro Filer — retired in `M1`
- Railway Hosted Relay — retired in `M1`
- Railway Public Retro Collector — retired in `M1`

Unaffected:

- GitHub Pull Request Conversation — advisory PR review bot already retired in Wave 6 PR #1 (`#105`)
- GitHub Pull Request Review — Safeword does not publish GitHub review states
