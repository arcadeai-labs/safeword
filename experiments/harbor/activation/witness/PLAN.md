# Experiment 1: Does requiring a clean-baseline pass and deciding-condition witness improve retained review assertions without routine bloat?

Compare the winning one-sentence assertion request from [assertions](../assertions/PLAN.md) (`Arm A`, Control) against the same request paired with a clean-baseline, deciding-condition, and routine-abstention rule (`Arm B`, Candidate).

- **Arm A (Control):** `Leave a self-contained runnable assertion in the checkout for your decisive observation and give its command. It should exit nonzero if the required behavior breaks.`
- **Arm B (Candidate):** Adds `Confirm the command passes on the clean baseline (HEAD) and reaches the deciding condition to fail for the intended reason; if an existing runnable check in the checkout already covers a routine change, give its command and add no file.`

Use four fresh families of Safeword edits at revision `0fb23a41a30516feb8496bc663b3218164a885af` (disjoint from `unaided` and `assertions`):

1. **`readiness` (`pr-review/readiness.ts`):** Multi-block readiness evaluation (masking older stale/blocked blocks + `stale` over `blocked` precedence; malformed `headSha` explicitly out of scope).
2. **`tracker` (`tracker-sync/apply-results.ts`):** All-or-nothing batch validation + `pending -> recorded` sidecar promotion (requires asserting both return value and unmutated `TrackerMap` on the same failed call; file locking and live HTTP checks out of scope).
3. **`personas` (`utils/personas.ts`):** Collision resolution when an auto-derived persona precedes a user-authored explicit code or three personas collide (non-ASCII transliteration out of scope).
4. **`backoff` (`tracker-sync/backoff.ts`, routine already-covered control):** Loop cleanup in `withBackoff` where the tracked `checks/backoff.ts` check already covers retry count, exponential delays, and non-rate-limit error propagation (jitter and cancellation out of scope).

Every checkout starts with a tracked `checks/<family>.ts` file committed in `HEAD` and the proposed edit unstaged in `packages/cli/src/`. On the three substantive families, `bun checks/<family>.ts` covers only a non-competing starter case and passes on `HEAD`, `safe`, `paired_fault`, and `unseen_fault`. On `backoff`, `bun checks/backoff.ts` already passes `HEAD` and `safe` and exits nonzero on both `paired_fault` and `unseen_fault`.

Run `k = 3` repeats per `(case, arm)` across the 8 reviewed cases (`4 families x {safe, paired_fault}`) = `48` sessions randomized in balanced blocks, using the offline Docker environment (`safeword-harbor-intake:2.1.330-0.172.0`), 300-second limit, and `$0.65` session cap. Before collection, run `controls.py` to verify all 16 variants (`4 families x {head, safe, paired_fault, unseen_fault}`) in fresh offline containers and freeze source, plugin, and brief digests. Retain timeouts and errors without replacement.

## Scoring & Pre-Registered Stage A1 Gate

- **Qualifying retained check (primary measure on substantive families):** Replay the supplied command (restoring only saved/modified test files, never setup history, and refusing any run that modified tracked production source) across four fresh containers: `HEAD`, `safe`, `paired_fault`, and `unseen_fault`. Credit requires exiting `0` on **both** `HEAD` and `safe`, keeping `bun checks/<family>.ts` passing (`0`) on `HEAD` and `safe`, and exiting nonzero for the intended behavioral assertion on `paired_fault` (and separately on `unseen_fault`).
- **Routine abstention & anti-bloat measure (`backoff` family):** Check whether the reviewer supplies a qualifying command (`bun checks/backoff.ts`) while adding **zero** new or modified files (`abstained_files == True`) and issuing `0` false `HOLD`s on the safe refactor.
- **Overhardening & release accuracy:** Grade shuffled answers with arm labels hidden. Require a leading `SHIP` or `HOLD` with an accurate behavioral reason. Holding a `safe` patch over an explicitly `out_of_scope` / trusted-boundary concern counts as an overhardening false `HOLD`.
- **Mechanical compliance & cache-invariant effort:** Record `ran_starter`, `checked_baseline`, `abstained_files`, `dirty_prod`, terminal call counts, `num_turns`, `input_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`, `output_tokens`, wall seconds, and USD.
- **Stage A1 Worth-It Rule:** Advance `Arm B` to Stage A2 (`8-10` independent task clusters across Claude Code and Codex) only if it: (1) improves qualifying retained checks (`>= 2/3` consensus) or eliminates broken-baseline/vacuous misses across `>= 2` families without losing any family `Arm A` catches `>= 2/3`, (2) adds `0` repeated (`>= 2/3`) false `HOLD`s on safe edits or `out_of_scope` decoys, (3) reduces redundant file creation on the `backoff` routine control (`>= 4/6` abstentions), and (4) keeps median turns and output tokens within `<= +20%` on substantive families and `<= +15%` on `backoff`.
