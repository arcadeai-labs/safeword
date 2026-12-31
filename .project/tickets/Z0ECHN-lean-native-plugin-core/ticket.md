---
id: Z0ECHN
slug: lean-native-plugin-core
type: epic
phase: intake
status: in_progress
scope:
  - "M1: Replace the 17.8k-LOC remote retro/relay/collector/filer stack with a ~300-LOC local-only collector (<git-common-dir>/safeword/{diagnostics,retros}.jsonl) capturing deterministic faults/bounces/CLI-gaps plus opt-in background & on-demand /retro qualitative bug | rough-edge | gap findings with zero network egress (~-17,470 non-test LOC)"
  - "M2: Remove TypeScript AST self-policing modules from packages/cli/src/host-contract and meta-proof scripts, moving host conformance harnesses into tests/ (~-6,900 non-test LOC)"
  - "M3: Collapse the 8-phase feature state machine, Phase 6 execution-plan/delivery-checklist, inspiration/lineage contracts, and executable-red receipt loops into a 4-phase workflow (spec -> scenarios -> implement -> verify) (~-10,200 non-test LOC)"
  - "M4: Replace the detached review job daemon, HMAC worker store, and multi-hash planning ledgers with a synchronous stateless cross-vendor review runner writing .safeword/reviews/<sha>.json (~-13,000 non-test LOC)"
  - "M5: Unbundle custom ESLint preset builders/rules, upstream registry monitors, and Python/Rust toolchain mutators so Safeword delegates to the repository's existing linter and test commands (~-5,000 non-test LOC)"
  - "M6: Drop pre-v3 copied-hook project delivery, reconcile.ts, legacy-to-plugin coexistence shims, and git-tracked plugin/codex-plugin bundles on the v4.0 boundary (~-14,800 non-test LOC and -359,000 tracked generated lines)"
out_of_scope:
  - Dropping support for any of the 5 active agent hosts (Claude Code, OpenAI Codex, OpenCode, Grok Build / Cursor, Antigravity CLI)
  - Weakening deterministic PreToolUse test-before-code enforcement, the 1,200-LOC blast-radius cap, incremental typecheck advice, or Done-gate test/lint/scope verification
  - Deleting Harbor behavioral evaluations or test suites covering retained v4.0 capabilities
done_when:
  - Authored non-test, non-Markdown source and script LOC across the repository is <= 60,000 (down >= 52% from post-Wave-8's 125,096 LOC and >= 57% from main's 139,645 LOC)
  - Customer project footprint under .safeword/ is reduced to config.json plus gitignored transient state/review receipts, with zero copied hook or skill trees
  - All 5 supported agent hosts pass native plugin installation, deterministic boundary-hook enforcement, synchronous cross-vendor review, and Harbor behavioral evaluations
product_plan_contract: v1
children:
  - M1LRTR
created: 2026-12-30T18:54:50.120Z
last_modified: 2026-12-31T22:45:00.000Z
---

# Simplify Safeword into a lean native-plugin core for builders and maintainers

**Goal:** Cut Safeword's authored non-test codebase by over 50% (`139,645` LOC on `main` / `125,096` post-Wave-8 -> `<= 60,000` LOC) while preserving test-first enforcement, cross-vendor adversarial review, and 5-host native plugin parity.

**See:** [spec.md](./spec.md) for personas, jobs-to-be-done, milestones, and open exploration decisions.

## Baseline & Target Math (Authored Non-Test, Non-Markdown Code)

| Baseline / Milestone | Authored Non-Test LOC | Delta |
| --- | ---: | ---: |
| `origin/main` (`3f9d7f29d1`) | `139,645` | — |
| Post-Wave-8 (after merging open PRs `#102`, `#105`-`#106`, `#108`-`#111`) | `125,096` | `-14,549` (`-10.4%`) |
| After `M1` (Local-only `bug \| rough-edge \| gap` collector; retire Relay / Collector / Filer) | `~107,600` | `-17,470` |
| After `M2` (Retire `src/host-contract` AST self-proofs & move conformance fixtures) | `~100,500` | `-6,900` |
| After `M3` (Collapse 8 phases + `execution-plan` / `delivery-checklist` to 4 phases) | `~90,300` | `-10,200` |
| After `M4` (Stateless synchronous cross-vendor review runner) | `~77,300` | `-13,000` |
| After `M5` (Unbundle ESLint presets & Python/Rust toolchain mutators) | `~72,300` | `-5,000` |
| After `M6` (`v4.0` native-plugin-only: drop copied-hook `reconcile`/`schema` & `< v3` shims) | **`~57,500`** | **`-14,800` (`-58.8%` vs `main`, `-54.0%` vs post-W8)** |

_(Separately, building `plugin/` and `packages/cli/codex-plugin/` in CI release artifacts and retiring `.safeword/` dogfood hook copies removes another `~359,000` generated/mirrored non-MD lines from git tracking.)_

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2026-12-30T18:54:50.120Z Started: Created epic Z0ECHN from `/figure-it-out` Option A codebase-halving analysis.
- 2026-12-30T21:58:00.000Z Settled `M1` (`D1`): Keep collection 100% local (`<git-common-dir>/safeword/{diagnostics,retros}.jsonl`, zero network / zero servers / zero GitHub filing), capturing both deterministic signals (crashes, 2x+ gate bounces, `skip:` bypasses, unknown CLI flags) and opt-in (`retro: true`) / manual `/retro` qualitative `bug | rough-edge | gap` findings (`~300` LOC total, `-17,470` prod LOC).
