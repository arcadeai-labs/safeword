# Design: Bug-Shape-Driven `formal-methods` Skill Architecture (Final v5)

## 1. Decision Summary

**Goal:** Construct Safeword's `formal-methods` skill around **15 concrete production bug shapes** so coding agents (Claude Code, OpenAI Codex, Cursor, and OpenCode) pick the cheapest check that catches high-cost product ambiguities, concurrency/retry/crash/upgrade/cache/DAG/rollback bugs, and policy, security, arithmetic, or refactor defects—without crowding the always-on skill picker, yak-shaving formal models on routine CRUD, or exposing academic jargon to non-technical users.

**Chosen Architecture (Option 3):** One top-level `formal-methods` skill entry (`SKILL.md`, ~145 lines) acting as a **3-Gate Squeeze Test (including Rung-0 Type Elimination & stop-loss)**, **15-Bug-Shape Matcher & 3-way router**, **anti-vacuity contract**, and **plain-English verdict contract**, paired with **three flat 1-level sibling reference modules** loaded on demand:

- `packages/cli/templates/skills/formal-methods/SKILL.md`
- `packages/cli/templates/skills/formal-methods/SPEC_DISAMBIGUATION.md`
- `packages/cli/templates/skills/formal-methods/STATE_EXPLORATION.md` *(replaces `EXAMPLE.md`)*
- `packages/cli/templates/skills/formal-methods/CONSTRAINTS_AND_PROOFS.md`

*(Out of scope: Native Antigravity `.agents/skills/` delivery is tracked as a separate project; flat 1-level siblings stay forward-compatible with it.)*

---

## 2. Complete 15-Bug-Shape Coverage Map

| # | Bug Shape | Best-Fit Cheapest Check | Module |
| --- | --- | --- | --- |
| **0** | **Illegal flag soup, crossed IDs, or resource lifecycle misuse** | Discriminated unions + exhaustive `never`, branded IDs (`TenantId` vs `UserId`), typestate | `SKILL.md` (Rung 0) |
| **1** | **Unstated rule collisions** across cancel, retry, timeout, or roles | `(State x Event)` Gap/Fork Matrix + 2–4 step Distinguishing Traces | `SPEC_DISAMBIGUATION.md` |
| **2** | **Forgotten cells in a small discrete input table** (`<= 500` combos) | Cartesian enumeration & set-difference against existing scenarios | `SPEC_DISAMBIGUATION.md` |
| **3** | **Stale-token `ABA`, duplicate, or out-of-order delivery** | Product-state `(specKey, implSnapshot)` BFS or Stateful PBT (`fast-check`, `Hypothesis`, `proptest`, `rapid`) | `STATE_EXPLORATION.md` |
| **4** | **Mid-write crash, concurrent resume, or rolling `v1/v2` upgrade mismatch** | Split interruption steps, `2`-racer resume check, `read_v2(write_v1)` / `read_v1(write_v2)` & double-migrate | `STATE_EXPLORATION.md` |
| **5** | **Multi-step partial failure & broken saga rollback** | Fault injection at each step `1..N` (and inside cleanup) asserting clean rollback or durable reconciliation | `STATE_EXPLORATION.md` |
| **6** | **Stale cache, optimistic-UI rollback, or denormalized-counter drift** | `assertInvariant`: `cached_view == recompute_from_truth(S)` across mutations, rollbacks, and cache-miss races | `STATE_EXPLORATION.md` |
| **7** | **Wedged deadlocks, infinite retry storms, or zombie background work** | Workflow soundness (option to complete, zero leftover timers/workers at `Done`), decreasing fuel, virtual `tick(dt)` | `STATE_EXPLORATION.md` |
| **8** | **Tree/DAG cycles, cascading deletes, & tombstone/slug-reuse collisions** | `3–4` node graph exploration (`create/reparent/soft-delete/restore/reuse`) checking `isAcyclic` & ref integrity | `STATE_EXPLORATION.md` |
| **9** | **Transform, serializer, query, or multi-layer guard drift (no full spec)** | Metamorphic laws (round-trip, idempotence, commutativity, monotonicity) + 5-line brute-force differential oracle | `CONSTRAINTS_AND_PROOFS.md` |
| **10** | **Cross-tenant leak, TOCTOU race, or cross-object confused deputy (`IDOR`)** | 2-trace non-interference, mismatched `(parent_A, child_B)` IDs, and `revoke/edit/spend` interleaved after check | `CONSTRAINTS_AND_PROOFS.md` |
| **11** | **Money rounding, penny-splitting, calendar/DST jumps, & integer overflow** | Integer-cent conservation (`sum(splits) == total`), overflow checks, month-end/leap/DST/clock-backwards cases | `CONSTRAINTS_AND_PROOFS.md` |
| **12** | **Needle-in-a-haystack policy corners & `/refactor` equivalence drift** | SMT / symbolic solver (`z3-solver`, `CrossHair`, `Kani`, `Alloy`) solving `valid(x) && old(x) != new(x)` | `CONSTRAINTS_AND_PROOFS.md` |
| **13** | **Untrusted parser/codec/regex panics, ReDoS, or low-level thread/memory UB** | Native coverage-guided fuzzers (`go test -fuzz`, `cargo-fuzz`) and formal sanitizers (`-race`, `miri`, `TSan`) | `CONSTRAINTS_AND_PROOFS.md` & `STATE_EXPLORATION.md` |
| **14** | **Pre-code distributed protocol flaws & standalone verifier vacuity traps** | `TLC`/`Quint`/`Alloy`/`Dafny`/`Verus` with `.cfg` wiring audit, no spec self-calls, fairness & code bridge | `CONSTRAINTS_AND_PROOFS.md` |

---

## 3. Hard Authoring Guardrails & Execution Checklist

1. **Codex Metadata Ceiling:** Keep `description <= 240` chars (`7,740 / 8,000` repo budget).
2. **Banned Shipped Tokens:** Never write `PRINCIPLES`, `NTB`/`TBU`, `.safeword/`, `.claude/`, `.codex/`, `.opencode/`, `CLAUDE_PLUGIN_ROOT`, `CODEX_HOME`, or `[SKILL.md](SKILL.md)` back-links inside sibling files.
3. **Hashed BDD Planning Contracts Untouched:** Do not edit `bdd/DISCOVERY.md` or `bdd/PLAN_IMPLEMENTATION.md`; route via `SAFEWORD.md`, `debug/SKILL.md`, and `refactor/SKILL.md`.
4. **Build & Verification Order:** Format canonical templates (`prettier` + `markdownlint-cli2`) -> `parity-check.ts --fix` -> `check-generated-surfaces.ts --fix` -> inspect `+2` file delta in `tests/fixtures/lifecycle-origin-main` -> verify non-`--fix` `check-generated-surfaces.ts` & `parity-check.ts` -> run Vitest (`formal-methods.test.ts`, `shipped-skill-document-references.test.ts`, `codex-plugin/catalogue.test.ts`, `claude-plugin/catalogue.test.ts`, `schema.test.ts`, `parity.test.ts`).

---

## 4. Scientific References

- *SkillJuror* (2026): <https://arxiv.org/abs/2606.11543> | <https://openalex.org/W7164331416>
- *SkillsBench* (2026): <https://arxiv.org/abs/2602.12670> | <https://openalex.org/W7129079999>
- *What Should a Skill Remember?* (2026): <https://arxiv.org/abs/2606.09421>
- *Demystifying Agent Skills* (2026): <https://arxiv.org/abs/2608.14036>
- *Signal or Noise? / WebDev-Skills-Bench* (2026): <https://arxiv.org/abs/2608.23067>
- *SkillRouter* (2026): <https://openalex.org/W7140299599> | <https://doi.org/10.52202/087202-0422>
- *ModCore Skills* (2026): <https://openalex.org/W7252819289> | <https://doi.org/10.5281/zenodo.25378908>
- *IFScale* (2025): <https://arxiv.org/abs/2507.11538>
- *ARTEMIS* (ICSE 2026): <https://doi.org/10.1145/3744916.3787815> | <https://openalex.org/W7212253207>
- *SpecLens* (2026): <https://arxiv.org/abs/2609.38752> | <https://openalex.org/W7215070083>
- *ClarEval* (2026): <https://arxiv.org/abs/2603.00187>
- *Spec-Driven PBT* (2026): <https://arxiv.org/abs/2611.15920> | <https://openalex.org/W7226018811>
- *Agentic Property-Based Testing* (2025): <https://arxiv.org/abs/2510.09907>
- *AMoRE Metamorphic Web Testing* (2026): <https://arxiv.org/abs/2611.37418>
- *Differential Testing of Policy Interception Points* (2026): <https://arxiv.org/abs/2611.40820>
- *Are We Testing the Target or the Stub?* (2026): <https://arxiv.org/abs/2612.19864>
- *Typestate-Guided Bug Detection Agent* (2026): <https://arxiv.org/abs/2612.12419>
- *SWE-Fuzz* (2026): <https://arxiv.org/abs/2612.11350>
- *Type-Level Property-Based Testing* (2024): <https://arxiv.org/abs/2407.12726>
- *Resume Means Resume* (2026): <https://arxiv.org/abs/2608.03836> | <https://openalex.org/W7172481142>
- *LM2Alloy* (2026): <https://arxiv.org/abs/2607.18555>
- *Reparo* (2026): <https://arxiv.org/abs/2610.41800> | <https://openalex.org/W7225099629>
- *TLA+-Bench* (2026): <https://arxiv.org/abs/2607.23425>
- *NASA DDMR-26 Verifier-Guided TLA+ Repair* (2026): <https://arxiv.org/abs/2612.04376>
- *When Verification Is Not Agreement (Cross-Agent Dafny)* (2026): <https://arxiv.org/abs/2611.07073>
- *TLA-Verus* (2026): <https://arxiv.org/abs/2610.14923> | <https://openalex.org/W7221803416>
