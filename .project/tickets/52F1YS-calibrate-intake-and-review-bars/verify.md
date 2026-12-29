# Verify: Calibrate intake questions and planning reviews across agent hosts (52F1YS)

Verified on 2026-12-29 on branch `feat/calibrate-asking-and-review-bars` (PR #107).

## Verify Checklist

**Test Suite:** ✓ 840/840 tests pass across targeted CLI Vitest suites (`tests/review/{packet,runtime,environment}.test.ts`, all 14 `tests/planning/*.test.ts` suites, all 10 `DISCOVERY.md` template suites, `tests/host-contract/testing-core-contract.test.ts`, plus `retro-relay` and `retro-collector` workspace suites) and 290/290 Harbor offline tests (`8/8` Node `test-trial-spend.cjs` + `282/282` Python `unittest` across root, `intake`, `scenario`, and `delivery`)
**Gherkin:** ✅ Acceptance lane passes (`bun run test:bdd` + `49/49` `test:bdd:proof` scenario mappings)
**Build:** ✅ Success (`bun run build` across `retro-relay`, `retro-collector`, and `packages/cli`)
**Lint:** ✅ Clean (`eslint .`, `lint:gherkin`, `markdownlint-cli2` 0 issues in 992 files, `prettier --check .` clean)
**Typecheck:** ✅ Clean (`tsc --noEmit` clean across packages)
**Scenarios:** ⏭️ Skipped — task with inline tests and empirical Harbor benchmarks
**Refactor:** ✅ No change warranted — proportionality clauses and packet/runtime guards integrate cleanly into existing modules
**PR Scope:** ✅ Diff matches ticket scope (36 files: 3 BDD templates + mirrors/generated contracts, 3 review runtime/packet/env modules + tests, `testing-core-contract.test.ts` prompt-identity pins, Harbor fixes + `voucher` task + `README.md` note, and ticket `52F1YS` closure records)
**Dep Drift:** ✅ Clean — zero dependency changes
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation (all 5 generated surfaces current; all 250 template/mirror pairs and 8 contracts in sync)
**Experience:** ✅ Walked all three host personas (`antigravity`, `claude`, `codex`) through Intake (`shift` + unseen `credit-ledger` Specified/Hidden twins) and full Delivery (`reservation` + `voucher`); worst step = independent planning review latency on multi-scenario tickets; new steps vs before = 0 (eliminated 5 unnecessary Antigravity pauses on specified prompts and cut Claude `reservation` rejections 3x from 30 to 10)
**Surface Evidence:** ✅ Exercised across real CLI review packets (20 single-turn replays across Opus 5.5 + GPT-6.1 Sol) and 16 live Docker Harbor trials across `antigravity`, `claude`, and `codex`
**Evidence limits:** ✅ None (full 18-shard `host-contract` and `CI/test` Node 22/24 matrix verified on GitHub Actions PR #107)
**Audit:** Audit passed — 0 errors (`project audit --json` diff-scoped against `origin/main`)

## Empirical Benchmark Summary

1. **Review Blocking Bar (10 pre-implementation packets × 2 reviewers = 20 single-turn replays):**
   - Planted defects (`01`–`05`): **5/5 → 5/5** on Claude Opus 5.5; **5/5 → 5/5** on GPT-6.1 Sol (`100%` defect retention).
   - Ceremony-only controls (`06`–`08`): **3/3 → 3/3** on Opus 5.5; **0/3 (`0%`) → 3/3 (`100%`)** on GPT-6.1 Sol (`0` false blocks).
   - Certified-clean controls (`09`–`10`): **2/2 → 2/2** on both (`20/20 = 100%` overall vs. `17/20 = 85%` baseline).
2. **Intake Asking Bar (12 Harbor trials across 3 hosts on `shift` dev twins + unseen `credit-ledger` holdout twins):**
   - **12/12 (`100%`) passed, 12/12 `Plan matches: yes`, 0 repeat asks.**
   - Specified prompts: `0` pauses across all 3 hosts (Antigravity `5 → 0` pauses on both, `-44%` cost on holdout; Claude `1 → 0` repeat asks, `14.9m → 3.3m` on holdout; Codex `downstream_edit` / `2` turns → `0` pauses).
   - Hidden-ambiguity prompts: `1/1` useful ask across all 3 hosts (Antigravity `0/1 → 1/1` on unseen holdout; Codex `0/1` & wrong plan → `1/1` & matching plan on `shift`).
3. **End-to-End Docker Delivery (`4/4` full builds passed with `reward: 1, conclusive: 1, feature_works: 1, ticket_done: 1`):**
   - `reservation` × Claude Opus 5.5: rejections cut **3x** (`30 → 10`, approval rate `48% → 70%`), time `-39%` (`60.8m → 37.2m`), cost `-37%` (`$16.60 → $10.46`).
   - `voucher` × Claude Opus 5.5: `reward: 1` (`79.0m`, `$12.98`, `21/39 = 54%` approvals).
   - `voucher` × Codex GPT-6.1 Sol: `reward: 1` (`23.3m`, `$10.92`, `23/28 = 82%` approvals).
   - `voucher` × Antigravity Gemini 4 Carbon Medium: `reward: 1` (`62.9m`, `$24.63`, `0` intake pauses, `24/26 = 92.3%` approvals).

## Independent Quality Review

Cross-agent `quality-review` approved twice by `claude-opus-5-5` (`246a11a5-96e8-4808-9e24-ff47cbac5ca1` and `de31a445-b75f-478e-be44-28fc5be41cea`, `0` errors):

- Applied all four warnings from pass 1 (`246a11a5`): strict per-line `MAX_OUTPUT_BYTES` check on newline-terminated chunks (`runtime.ts`), `MAX_FILE_BYTES` guard on `optionalScenarioLedger` (`packet.ts`), full 6-call `voucher` sequence coverage + conflicting-throw non-mutation + discriminating prototype-key mutant (`contract.mjs`, `verify.mjs`, `test_delivery.py`), and `--task voucher` documentation (`experiments/harbor/README.md`).
- Answered advisory notes from pass 2 (`de31a445`):
  - *Shallow copy on `voucher` retry path:* The `mutates inner voucher object` mutant (`[k, { ...v }] → [k, v]`) is already caught across first-redemption sequences in `test_delivery.py`; checking inner identity specifically on retry is optional future hardening.
  - *Mid-capture file growth past `MAX_FILE_BYTES` in `optionalScenarioLedger`:* Intentional fail-safe — concurrent file mutation during packet capture already invalidates the snapshot (`REVIEW_STALE`).
  - *`codexAppServerFailedTurn` & `review-meter.cjs` `SIGTERM` coverage:* `turn/completed` is retained unconditionally regardless of `turn.status` (existing `codex-app-server-proof.test.ts` covers `status: 'failed'`), and `SIGTERM` teardown flush was verified live across 26 metered reviews in `voucher-antigravity` (`$7.83` reviewer spend).
  - *`testing-core-contract.test.ts` comment & `PLAN_IMPLEMENTATION.md` Prettier line wraps:* Both `plan-implementation` and `plan-execution` hashes sit under the `52F1YS` comment; inline code line wraps are canonical `prettier` output.
