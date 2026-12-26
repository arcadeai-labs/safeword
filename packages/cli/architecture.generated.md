---
generator: safeword-architecture
fingerprint: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf
---

# Architecture

## Modules

### antigravity

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/antigravity`

Renders, installs and checks the Antigravity CLI user plugin. Its hook bindings dispatch shared behavior for enrolled projects.

### claude-plugin

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/claude-plugin`

Owns native Claude plugin delivery, exact execution proof, historical ownership classification, and non-blocking transactional legacy contraction.

### cli

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/cli.ts`

Composes the executable and registers public, compatibility, and hidden hook commands.

### cli-protocol

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/cli-protocol`

Defines the typed command catalogue, effect policy, plans, results, rendering, and execution adapters.

### codex-plugin

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/codex-plugin`

Owns Codex profile-plugin installation, proof, legacy authority, migration, finalization, and recovery.

### commands

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/commands`

Implements domain handlers for removal, project workflows, tickets, Codex, and retrospectives; the install/status/doctor lifecycle lives in `src/lifecycle`.

### cursor-plugin

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/cursor-plugin`

Maps Grok Build events to shared hook handlers and translates their decisions back to the host.

### cursor-wrappers

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/cursor-wrappers.ts`

Generates thin Cursor command and rule wrappers from canonical workflow templates.

### execution-plan

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/execution-plan`

Defines Execution Plan delivery obligations, checklist state, and coding prerequisites.

### go-lint

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/go-lint`

Preserves Go lint configuration context and owns linter child-process cleanup.

### health

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/health.ts`

<!-- seeded-purpose: 6a514346e034c47f263a14d1f352d56fe0f1435fb100f8804a19b9b70aebc139 -->

Config-health verification core (ticket 3293WH).

### host-contract

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/host-contract`

Renders canonical workflows for each agent, maps host events to shared handlers and detects competing sources for the same behavior.

### index

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/index.ts`

Exposes the stable library API for version, detection, reconciliation, and ESLint consumers.

### learning-sync

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/learning-sync`

<!-- seeded-purpose: b56dcde39a15d17f52892285e891cbc4a384a735d1cac4e9a4440ed6b7c3e6e6 -->

Learning sync — generates `<namespace-root>/learnings/INDEX.md` from the `*.md` files in that folder so agents can navigate learnings via a Karpathy-style LLM Wiki index (plain markdown + grep)…

### lifecycle

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/lifecycle`

Orchestrates the unified install, plan, status, doctor, and uninstall lifecycle across the project and its selected agent integrations.

### opencode

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/opencode`

Manages the OpenCode profile, checks native CLI and terminal activation, and records conformance evidence. The adapter loads the OpenCode V2 package built from this source tree.

### owned-paths

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/owned-paths.ts`

<!-- seeded-purpose: a7727a2c03309440ca648329be38a5fb0566d597b367b41423d2b09c163d44b0 -->

Derive the set of top-level path prefixes that safeword may write to, sourced from SAFEWORD_SCHEMA at build time.

### packs

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/packs`

Detects supported languages and supplies their files, packages, and setup behavior.

### parity

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/parity.ts`

Checks canonical templates, dogfood mirrors, generated catalogues, and one-way content contracts for drift.

### planning

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/planning`

Defines shared planning authority clauses, typed phase contracts, generated author identities, and installed author-copy integrity checks.

### plugin-bundle

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/plugin-bundle.ts`

Normalizes generated plugin JavaScript so machine-specific Bun install paths do not change bundle
bytes or integrity hashes.

### plugin-runtime-authority

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/plugin-runtime-authority.ts`

<!-- seeded-purpose: d664e608378a545926fba12aeedbc4f2be570d04d049717415b17971f1f8c125 -->

Enforces packaged-runtime authority for native plugin workflow assets.

### pr-review

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/pr-review`

Reviews pull-request evidence, applies conservative routing, and separates model inspection from merge-neutral GitHub publication.

### presets

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/presets`

Publishes conditional JavaScript and TypeScript ESLint presets through the package export.

### project-runtime-helpers

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/project-runtime-helpers.ts`

<!-- seeded-purpose: acaaa3d22a68f19f7903a8d9a6cae85015257f5360180608cc12afe268780e76 -->

Dependency-free inventory of helpers the packaged project runtime may execute.

### project-state

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/project-state.ts`

<!-- seeded-purpose: 4465ec9ae17dbbf1256d87b2df1b8a6dfd5a9f7b4e2152babdf8f58cdb8146c3 -->

Exposes lazy transient-state ignore management to the packaged CLI runtime.

### reconcile

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/reconcile.ts`

<!-- seeded-purpose: 76b396197de407a1fbd82d9825006ca749d81e0faf97ee7d8006ae6583373657 -->

Reconciliation Engine

### retro

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/retro`

Sanitizes, deduplicates, triages, reconciles, and files retrospective findings.

### review

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/review`

Coordinates independent adversarial reviews, including planning contract judgments, runtime discovery, neutral packet construction, policy enforcement, fallback handling, and provenance. Scenario handoff records the operator’s decision against the reviewed files and both reviewer approvals. Planning review packets capture cited architecture records so changes to those records invalidate the review.

### schema

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/schema.ts`

<!-- seeded-purpose: cf6127ae78364456709c16fc16d5bcba85386d254f98d01b24b63dd8a39b9a00 -->

SAFEWORD Schema - Single Source of Truth

### schema-layouts

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/schema-layouts.ts`

Defines paths for Codex workflows, shared testing rules and the files each integration installs.

### self-report-capture

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/self-report-capture.ts`

<!-- seeded-purpose: 1d6ab8a143a63251557b3fecb492adadece7106155c9cfbf6118f1eb235efe63 -->

CLI-side self-observation producer (ticket 5XXQQZ, issues #345 / #720).

### skills

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/skills`

Installs optional third-party language coding skills without owning Safeword workflow skills.

### templates

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/templates`

Builds dynamic configuration and legacy-cleanup content consumed by reconciliation.

### test-execution

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/test-execution`

Resolves Safeword's local versus remote-preferred test-execution choice, including private worktree configuration and its fail-closed validation.

### test-plan

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/test-plan`

Resolves and renders the canonical test, build, typecheck, BDD, and dependency plan for a project.

### testing

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/testing`

Defines shared testing rules and embeds the same version into each workflow that needs them.

### ticket-split

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/ticket-split`

Prepares child tickets from an approved split plan, checks their review packets, and records file changes so an interrupted split can be retried or rolled back.

### ticket-sync

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/ticket-sync`

<!-- seeded-purpose: 5fdae57e79b128bcbf454f6c3fe43a4055247db3add218f54aa2008dc911d08c -->

Ticket sync — generates capability-discovery indexes over the ticket corpus: `<namespace-root>/tickets/INDEX.md` (active tickets, grouped by epic) and `INDEX-completed.md` (the `completed/` archive).

### upstream-monitor

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/upstream-monitor`

Tracks upstream Claude Code, Codex CLI, and Cursor release signals for compatibility review.

### utils

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/utils`

Provides shared architecture, manifest, filesystem, Git, path, detection, Gherkin, and ticket primitives.

### version

<!-- reconciled: aacc61acb66bd3831382d47196d2ac5d1af271fdc6ece6da34f61d3d80d1afcf -->

`src/version.ts`

Reads the Safeword release version from package metadata.
