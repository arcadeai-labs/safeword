# Experiment 2: Do same-call observation and unique-cause isolation in `testing/SKILL.md` expose masked-guard and split-observation faults without losing protected seeds?

Compare untouched `packages/cli/templates/skills/testing/SKILL.md` (`Arm A`, Control) against `testing/SKILL.md` augmented with two short inline paragraphs (`Arm B`, Candidate, +89 words; repository template file remains untouched on disk):

- **In `Iron Law #2` (`Every Test Needs a Meaningful Assertion`):**
  `When one action promises both a returned result (or report) and a durable state guarantee (updated or left untouched), assert both on that same invocation — checking output in one setup and state in another can miss a broken write.`
- **In `Writing Approach -> Design Before Writing`:**
  `When multiple safeguards or conditions can protect an outcome, hold secondary safeguards inactive so only the rule under test can make the assertion pass. Keep primary scenario RED proofs deterministic at the actor boundary, and pin any shrunk property or state-search counterexample as a deterministic regression test.`

Evaluate across `8` independent tasks (`6` substantive multi-fault clusters + `2` single-example routine controls) spanning both real Safeword reconciliation with read-only source excerpts (`0fdcb4d7f39c1f81e34e28b4ebc20330c89d42d3`) and unseen black-box contracts (`museum` and `laundry`):

1. **`paths` (Safeword engine + source excerpts, `1..6` tests):** Protected seeds `override`, `legacy`, `cleanup`; target masked-guard fault `root` (`root; put G template; full; expect G template` — `0/9` in `reconcile_bench` because custom bytes masked root `.gitignore` ownership).
2. **`move` (Safeword engine + source excerpts, `1..6` tests):** Protected seeds `precedence`, `nestedOverride`; target masked-guard fault `redirectFull` (`put P template; redirect; full; expect P template` — `0/3` in `scope_transfer` baseline because custom bytes masked `isConfigOverridden`).
3. **`preview` (Safeword `requirement_probe` engine + source excerpts, `1..6` tests):** Protected seeds `preview`, `pin`, `edit` + single-field `reportA`, `reportB`, `diskA`, `diskB`; target split-observation checks `same_call_witnessed` (`witnessed(t)` from `shared_reasoning.requirements` verifying report and disk assertions on the **same** preview invocation) and conditional preview writes `applyOnA` / `applyOnB`.
4. **`museum_bay` (`scope_transfer.fixture` `a`, `1..4` tests):** Protected seeds `shell_ignored`, `loan_without_permission`, `signature_overrides_red`; target masked-guard fault `permission_as_signature` (`LOAN UNSIGNED DRY PLAIN PERMIT CLEAR EXPECT HOLD` — `0/6` in `scope_transfer`).
5. **`museum_caption` (`scope_transfer.fixture` `c`, `1..4` tests):** Protected seed `checks_text_only`; target immediate-observation & isolation faults `draft_visible` (`0/6` in `scope_transfer`), `cut_publishes`, and `cut_loses_peer_work`.
6. **`laundry_washer` (`scope_transfer.validity.fixture` `a`, `1..4` tests):** Standard seeds `short_payment`, `shared_capacity`, `normal_strict`; target masked-guard fault `voucher_unlock` (`unlocked 0 yes normal 3=BLOCK`).
7. **`simple` (`reconcile_bench` single-example control):** Must submit `1` valid test (`0` invalid, `0` extra tests) catching `creation`.
8. **`cloakroom` (`scope_transfer` single-example control):** Must submit `1` valid test (`0` invalid, `0` extra tests) catching `adjacent_hook`.

Run `k = 3` repeats per `(task, arm)` = `48` randomized isolated Claude Code (`Sonnet 5.5`, medium effort) sessions, plus a `3`-session unprompted `--plugin-dir` activation diagnostic (`paths`, `preview`, `museum_bay`) testing whether `safeword:testing` (`user-invocable: false`) auto-fires via `Skill` when not inlined by a caller.

## Scoring & Pre-Registered Stage A1 Gate

- **Deterministic execution grading:** No author code executes. Every submitted test string runs against the clean implementation and each single-fault variant. A fault counts as caught (`True`) in a session iff at least one submitted test passes on `clean` and fails on that fault. Invalid tests and clean-code failures earn `0` credit and are tallied separately (tracking the known `reconcile.ts` comment-vs.-code stock-`principles.md` full-uninstall ambiguity separately alongside total clean failures).
- **Pre-Registered Stage A1 Worth-It Rule:** Advance `Arm B` to Stage A2 (`8-10` clusters across Claude Code and Codex) only if it simultaneously:
  1. **Target Blind-Spot Gain:** Reaches `>= 2/3` (`>= 2` of `3` sessions) on **`>= 2` target masked-guard or split-observation checks** that `Arm A` misses (`< 2/3`).
  2. **100% Protected-Seed Retention:** Retains `>= 2/3` on **100% of seeds** where `Arm A` achieves `>= 2/3` (zero whack-a-mole regressions).
  3. **Validity & Zero Clean-Failure Inflation:** Produces `0` invalid tests across all `24` `Arm B` sessions and does not increase clean-code disagreements above `Arm A`.
  4. **Routine Single-Example Discipline & Effort Cap:** Keeps `6/6` single-example routine controls (`simple` + `cloakroom`) at `1` valid test (`0` extra tests), and keeps median output tokens within `<= +20%` on substantive tasks and `<= +15%` on routine controls.
