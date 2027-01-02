# Plan: Lifecycle Placement & Experiment Design for `formal-methods` and `scope-discovery`

**Status:** Unshipped proposal & pre-registered experiment blueprint (gated on epic `protect-safeword-guarantees (P5PCW1)` and feature `expose-missing-scope (81QE43)`). Do **not** edit shipped `packages/cli/templates/` files until each candidate clears its Harbor gate below.

---

## 1. Plain-English Summary: The Two-Tier Split

**How to read these results:** The trials are small and mostly use one Claude model, often with one reviewer. Several tasks were solved by every arm, so a tie there cannot show that a skill has no benefit. Commits `0fdcb4d7f`, `0fb23a41a` and `7e63e118b` predate the public repository and cannot be opened here.

Across 20+ Harbor trials, agents invoked `/scope-discovery` or `/formal-methods` in **0/71 sessions that did not name them** (`0/18` automatic in `activation`, `0/9` handbook in `activation/execution`, and `0/44` `/debug` or `/refactor` workflow handoffs across `live`, `choice`, and `unaided`). Six of those 44 sessions timed out, and one of the six recorded no activity at all. Injecting full playbooks into first-pass coding prompts tied baseline in two separate trials (`26/42` vs. `26/42` in `activation/execution`; `36/36` vs. `36/36` at **2.63x** estimated cost in `formal_bench`, where the baseline left no room to improve) and caused whack-a-mole recall trade-offs (`scope_transfer`, `pause.md`, `order.md`, `maintenance`).

Meanwhile, **four compact, inline testing mechanics** looked promising in individual trials without requiring a separate skill load. None of the prompt additions tested later in Section 5 cleared its gate unchanged:

1. **Asking directly for a saved, runnable, non-zero assertion** (`0/12 -> 11/12` paired catches and `10/12` unseen catches in `activation/assertions`). Separately, `21/22` replayed scripts in `unaided` printed the difference but exited `0`. That trial did not test this request as a fix.
2. **Reading actual source code early** (`6 -> 27` added catches and `18 -> 6` false alarms across stages in `shared_reasoning/source.md`).
3. **Additive-only second passes** that freeze existing tests first (`114` preserved + `13` added in `shared_reasoning/second_pass.md` + `validation.md`).
4. **Freezing selected cases before repairing *only* structurally invalid ones**, never rewriting a runnable failing assertion to make it pass (`27/27` fixed, `78/78` runnable kept byte-identical in `scope_transfer/repair`, shipped in `7e63e118b`).

Therefore, Safeword should separate **deep optional playbooks** from **inline everyday habits**:

- **Tier 1 — Keep `/formal-methods` and `/scope-discovery` strictly optional and explicitly invoked (`18/18` reliable when named):** Use them for explicit human audits (`/formal-methods`, `/scope-discovery`), dedicated post-approval `/spike` worktrees, and high-blast-radius incident or ADR investigations (`V3673K`, `P5PCW1`). Do not add soft *"call `/formal-methods`"* pointers expecting automatic handoffs.
- **Tier 2 — Test 4 short, inline atomic habits inside workflows agents already read (`debug` / `quality-review`, `testing/SKILL.md`, `tdd-review/SKILL.md`, `testing-guide.md`):** Ship **only** the individual inline edits that clear the research-hardened Harbor gates in Section 5.

---

## 2. Full BDD & PR Delivery Lifecycle Map (`intake` -> `done` -> `/pr-readiness`)

Six of eight lifecycle stages stay **completely untouched** (`0` lines added to sealed BDD phase contracts, `/verify`, `/audit`, `DONE.md`, `/pr-readiness`, or `/closeout`):

| BDD / Delivery Stage | Change Shipped Contract? | Why (Plain Reason + Key Evidence) |
| --- | --- | --- |
| **`intake`** (`bdd/DISCOVERY.md`) | **No** *(test `cold-start-check.md` offline only if multi-rule gaps recur)* | Normal intake clarifies single missing rules in **16/16** Harbor runs (scorecard not published). Without code access, blind-spot hunting causes **3x more false alarms than catches** (`6` hits vs. `18` clean disagreements in `experiments/harbor/shared_reasoning/source.md`). |
| **`define-behavior` & `scenario-gate`** (`SCENARIOS.md`, `SCENARIO_GATE.md`, `review-spec`) | **No** *(except explicit post-approval `/spike`)* | Gherkin scenarios are single-action user stories (`1` `When` each). Model-checker hints at `scenario-gate` added **0 catches** (`4/4` vs. `4/4` in `experiments/harbor/scenario/bounded/README.md`), and **0 of 8** scenario prompt additions beat `3.0.0` across `232` runs (results not published). |
| **`plan-implementation`** (`PLAN_IMPLEMENTATION.md` via `testing-guide.md`) | **Test inline proof-selection bridge in `testing-guide.md` (`Exp 4`)** | `PLAN_IMPLEMENTATION.md` (lines 71 & 361) explicitly reads `testing-guide.md` by filename on every feature without touching sealed `PLANNING_AUTHOR_COPIES`. Because soft `/formal-methods` pointers do not auto-fire (`0/71`), `testing-guide.md` should inline the concrete requirement: schedule a code-coupled `real_boundary` property, bounded-state, or differential check for high-risk ordering/retry/migration/rounding behaviors, while keeping example tests for routine CRUD. |
| **`plan-execution`** (`PLAN_EXECUTION.md` via `testing-guide.md`) | **No edit to `PLAN_EXECUTION.md` — translate planned proofs via `testing-guide.md` (`Exp 4`)** | Design is frozen (`PLAN_EXECUTION.md:98-105`; changing design triggers `both_plan_reviews` invalidation), and 2–5 PR dependency DAGs are checked deterministically (`execution-prerequisite.ts`). `testing-guide.md` (read at `PLAN_EXECUTION.md:12`) prevents two `execution-plan.md` traps: (1) standalone models (`Quint`/`Alloy`/`Z3`) are `partial_or_structural` (`delivery-checklist.ts:430-437`) and must pair with a `real_boundary` test-runner command, and (2) per-PR commands need fast deterministic bounds while deep fuzzing lives in slow/release lanes (`verification-lanes-guide.md`). |
| **`implement`** (`bdd/TDD.md` + `testing/SKILL.md`, `tdd-review`, `debug`, `refactor`) | **Leave `TDD.md` untouched; test inline habits in `testing/SKILL.md` (`Exp 2`), `tdd-review` (`Exp 3`), and `debug` / `quality-review` (`Exp 1`)** | Default-on full formal guidance costs **2.63x** for **0 extra catches** (`36/36` in `formal_bench`), unseeded random generators break `executable-red`'s exact `--expected-failure` literal match (`tdd-review/SKILL.md:35-45`), and `TDD.md:260` blocks test edits in `REFACTOR` commits. Furthermore, `/debug` and `/refactor` invoked `/formal-methods` **0/44 times** in `live`/`choice`/`unaided`, so `Tasks` and TDD loops need inline atomic rules rather than soft skill pointers. |
| **`verify`** (`bdd/VERIFY.md` + `/verify` + `/audit`) | **No** | `/verify` (`verify/SKILL.md:13`) and `/audit` (`audit/SKILL.md:13`) are **class-2 deterministic observation gates** running *after* `implement`-exit `/quality-review` already blocked non-discriminating proofs (`quality-review/SKILL.md:160`). `/verify` automatically runs committed tests via `safeword project test-plan` and stamps `Proof specifications` via `record-delivery-proof` (`verify/SKILL.md:185, 318`). |
| **`done`, `/pr-readiness`, & `/closeout`** (`DONE.md`, `pr-readiness/SKILL.md`, `closeout/SKILL.md`) | **No** | `done` seals `readiness-ticket.json` to `git rev-parse HEAD` (`pr-readiness-guard.ts:147`), and both `/pr-readiness` (`line 4`) and `/closeout` (`line 8`) restrict `allowed-tools` to `Bash, Read, Glob, Grep` while validating an exact-`HEAD` 7-gate block (`readiness.ts:109-120`). Bounded-proof results and limits already flow into `Verification` and `Risks and review focus` (`pr-readiness/SKILL.md:85-89`). |

---

## 3. Four Persistent Blind Spots the Inline Habits Target

Harbor evaluations (`experiments/harbor/reasoning-findings.md:32-40`) identified four concrete traps that fool both unguided agents and full-skill sessions unless addressed directly in test construction:

1. **Masking safeguards ("Unique-Cause" violation):** Testing an *edited* user-owned file satisfies both ownership and content-modification guards (`reconcile_bench`), hiding a broken ownership check. Isolating a rule requires holding competing safeguards inactive (for example, a user-owned file with *stock* bytes, or legacy-vs.-explicit-docs *without* a custom file masking precedence in `activation/maintenance`).
2. **Excluded or broken baselines:** In `activation/assertions`, `Review 7` ran `47,079,208` strings of length `<= 9` when two HTML comments require `14` characters (`0` relevant cases), `Review 10` ran `824` combinations with only one slug per ID (beaten by `4` direct assertions with two competing slugs), and `Review 2` wrote a check that exited `1` on clean code.
3. **Wrong assumed pause step:** Reviewers repeatedly assumed step 1 of an interrupted run deleted a workflow when step 1 actually created `principles.md` (`source.md`), or wrote "interruption" tests that still passed when run to completion without pausing (`pause.md`, `intent.md`).
4. **Split observations across separate setups:** In `shared_reasoning/requirement-probe.md`, **12 of 16** preview tests with `100%` original fault scores missed a rogue disk write because **50 of 70** two-preview histories checked report output in one setup and disk state in another.

---

## 4. Candidate Inline Edits to Test (Do Not Ship Without Passing Section 5)

### Candidate 1 (`Exp 1`): `debug/SKILL.md` (Phase 4) & `quality-review/SKILL.md` (Proof Repair)

> Leave a self-contained runnable assertion in the checkout for your decisive observation and give its command. Confirm the command passes on the clean baseline and reaches the deciding condition to exit nonzero for the intended reason when the required behavior breaks; if existing checks already prove a routine change, add no test.

### Candidate 2 (`Exp 2`): `packages/cli/templates/skills/testing/SKILL.md`

In `Iron Law #2` (same-call observation) and `Design Before Writing` (unique-cause isolation + deterministic counterexample pinning):

> Assert both the returned result and any promised durable state change on the same invocation—checking output in one setup and state in another can miss a broken write. When multiple safeguards can protect an outcome, hold secondary safeguards inactive so only the rule under test can make the assertion pass. Keep primary scenario RED proofs deterministic at the actor boundary, and pin any shrunk property or state-search counterexample as a deterministic regression test.

### Candidate 3 (`Exp 3`): `packages/cli/templates/skills/tdd-review/SKILL.md` (`After RED`)

> Keep existing tests frozen. Inspect the real source order before proposing an additional check: add one only when an active rule overlap or verified mid-interruption state could pass current checks while breaking an in-scope promise. When fixing a rejected test setup, repair only invalid syntax or setup steps—never change a runnable failing assertion just to make it pass.

### Candidate 4 (`Exp 4`): `packages/cli/templates/guides/testing-guide.md` (`## Planning and review`)

> When an accepted behavior or riskiest assumption depends on concurrent ordering, retries or crashes, rolling version compatibility, multi-owner isolation, or dense rounding and policy corners—where a few example tests can pass while the guarantee still breaks—schedule a code-coupled check (stateful property test, bounded product-state search, or differential check; invoke `/formal-methods` explicitly when a disposable pre-code model is needed) in `impl-plan.md`. In `execution-plan.md`, classify standalone spec models (`Quint`, `Alloy`, `Z3`) as `partial_or_structural` and pair them with a `real_boundary` test-runner command using fast, deterministic bounds for per-PR verification (placing deep fuzzing in slow or release lanes). Keep ordinary example tests for routine CRUD, straightforward validation, and linear flows; do not require property or formal checks where direct examples settle the claim.

---

## 5. Research-Hardened Experiment Plan & Worth-It / Kill-It Scorecard

### Two-Stage "Screen-Then-Harness" Architecture

- **Why not one big bundled branch?** Bundling all 4 edits into `./compare-suite.sh` (`~\$75-\$120`) hides which edit helped and which caused whack-a-mole loss.
- **Why not a $2^4 = 16$-arm factorial upfront?** Roughly 75% of candidate prompt edits fail single-factor retention in Harbor; running 192 sessions wastes budget on dead arms.
- **Chosen pipeline:**
  1. **Stage A1 — Fast Paired Kill-Filter (`3-4` independent task clusters + routine controls, `k = 3` repeats, `~\$2-\$3.50` per surface):** Screen each candidate individually against untouched baseline. Immediately **kill** any edit that loses a protected seed, adds clean-code false alarms, bloats routine controls, or fails to gain in `>= 2` task families.
  2. **Stage A2 — Cluster-Powered Confirmation (`8-10` independent task clusters on Stage A1 survivors, stratified on Claude Code + Codex):** Per Miller (arXiv:2411.00640), $K = 3$ repeats shrink generation variance ($\sigma^2 / K$) but never task-to-task variance ($\omega^2 / n$), and multiple faults inside one brief are correlated clusters. Score paired differences **per independent task cluster** with cluster-adjusted 95% confidence intervals excluding zero, reported **separately** for Claude Code and Codex (never pooled, preventing Simpson's paradox per arXiv:2611.20297).
  3. **Stage B — Combined Tier-2 Real-Harness Gate (`skill-eval-optimization-guide.md` §4, survivors only):** Archive a checkout plugin containing *only* confirmed winners and run `./compare.sh release checkout` (`k = 3`) on `reservation` (last-unit retry), `extractor-trace-empty` (two-path empty trace), and `simple-fix` (pure overhead benchmark).

### Universal 5-Bar "Worth It" Gate (Decoupled — Never Collapse Into One F1 Score)

Every surviving edit must simultaneously clear **all five** bars:

1. **Cluster Gain:** Improves valid clean-pass + target-fault-kill rate across `>= 2` independent task families in Stage A1 and achieves a positive paired cluster-adjusted 95% CI across `8-10` clusters in Stage A2.
2. **Per-Seed Retention Floor (`skill-eval-optimization-guide.md` §2):** Retains `>= 2/3` consensus on **100% of baseline's protected seeds** (zero whack-a-mole trade-offs).
3. **Zero False-Alarm & Routine Tax:** `0` increase in clean-code disagreements or false `HOLD`s, and `100%` abstention (`0` extra test files / `0` extra review rejections) on already-covered routine controls.
4. **Executable Rule Compliance (`arXiv:2611.13709`):** Verified by a deterministic compliance script in the grader (measuring *did the agent perform the mechanical check* separately from *did the fault fail*). Rules with near-`0%` prose adherence are dropped or converted to deterministic CLI/hook checks rather than wordsmithed.
5. **Cache-Invariant Effort & Cost Cap (`arXiv:2611.22238`):** Track **(a) agent turns / tool calls**, **(b) output tokens**, and **(c) uncached vs. cached input tokens** without cross-arm prefix-cache sharing. Must stay within `<= +20%` effort on target tasks and `<= +10-15%` on `simple-fix` / routine controls.

### Per-Place Scorecard (`Exp 1` -> `Exp 4`)

| Experiment & Surface | Harness & Paired Setup (`k = 3`) | **WORTH IT (Advance / Keep)** | **NOT WORTH IT (Kill / Revert)** |
| --- | --- | --- | --- |
| **Exp 1:** `debug/SKILL.md` & `quality-review/SKILL.md` | Extend `experiments/harbor/activation/assertions/`: paired edit families (safe + faulty + unseen fault) + 1 already-covered routine edit + 1 `out_of_scope` decoy. | • Improves clean-pass + fault-fail saved checks across `>= 2` families (`0` broken-on-clean tests, `0` vacuous generator passes).<br>• `0` false `HOLD`s on safe patches or `out_of_scope` decoys.<br>• `0/3` redundant test files on routine control. | • Ties Control (`<= 1` family delta).<br>• Adds `>= 1` repeated (`>= 2/3`) false `HOLD` on safe code.<br>• Adds busywork tests on covered routine control. |
| **Exp 2:** `testing/SKILL.md` | Extend `reconcile_bench` + `requirement-probe` + `scope_transfer` (`museum`/`laundry`) + single-example controls. | • Reaches `>= 2/3` on `>= 2` previously missed masked-guard or split-observation faults.<br>• Keeps `>= 2/3` on 100% of baseline protected seeds.<br>• `0` invalid tests; `3/3` single-example controls stay at 1 test. | • **Any** protected baseline seed falls below `2/3`.<br>• Single-example control grows to `2+` tests.<br>• Clean-code disagreements rise above Control. |
| **Exp 3:** `tdd-review/SKILL.md` (`After RED`) | Extend `activation/maintenance/`: partial starter suites + 1 additive slot + real source + 3 already-adequate suites. | • Beats Control at `>= 2/3` across `>= 2` tasks on pause-order / active-overlap faults.<br>• Preserves `100%` of starter detections.<br>• Abstains `3/3` on adequate suites (`0` gold-plating, `0` extra clean disagreements). | • Ties ordinary `tdd-review` (like `maintenance`'s `19 vs. 19`).<br>• Requests extra tests on `>= 1/3` adequate suites.<br>• Rewrites a runnable failing assertion or increases clean disagreements. |
| **Exp 4:** `testing-guide.md` (`Planning and review`) | Planning-cutoff runner (`impl-plan.md` + `execution-plan.md` review): 2 high-risk stateful/rounding specs + 2 routine CRUD/CLI specs. | • High-risk specs (`>= 2/3` each) schedule a `real_boundary` bounded-state/PBT/diff command passing `delivery-checklist.ts` (`0` `partial_or_structural`-only errors) that catches the hidden fault.<br>• **Routine CRUD/CLI controls (`6/6`) pass review with ordinary example tests and `0` formal/PBT demands.** | • Plan reviewer rejects **even `1/6` routine CRUD/CLI plans** for lacking formal/property tests.<br>• Plans schedule standalone models failing `delivery-checklist.ts` or slow fuzzing in per-PR `argv`. |

#### Stage A1 Empirical Results Log

- **Exp 1 (`experiments/harbor/activation/witness/`, 48 sessions / 192 container replays, `$2.64`):** **Split verdict — do not advance full `Arm B` unchanged.**
  - *Substantive tasks (`18` sessions/arm):* `Arm A` (1-sentence assertion ask) already hit `18/18` paired and `18/18` unseen catches because `24/24` reviewers naturally inspected `HEAD` and ran `checks/<family>.ts` without prompt prose; `Arm B`'s clean-baseline + deciding-condition clause added `0` extra catches (`18/18` paired, `17/18` unseen) while raising substantive median output tokens `+25.0%` (`1,605 -> 2,006.5`, breaching `<= +20%`).
  - *Routine already-covered control (`backoff`, `6` sessions/arm):* `Arm B`'s routine-abstention escape hatch (`"if an existing runnable check in the checkout already covers a routine change, give its command and add no file"`) eliminated redundant test files (`2/6 -> 0/6`), raised clean routine checks from `3/6 -> 6/6`, and cut routine effort (`4.0 -> 3.0` median turns, `-17.3%` median output tokens). Both arms had `0/24` false `HOLD`s on `out_of_scope` decoys (`48/48` supported verdicts).
  - *Carry-forward lesson:* Drop the clean-baseline/mutant-witness prose; retain only the 1-sentence assertion ask + routine-abstention escape hatch (plus prohibiting `git show HEAD` / cloned `.base.ts` snapshots and trailing `; echo $?` in saved check commands) if promoted later.
- **Exp 2 (`experiments/harbor/activation/testing_skill/`, 48 paired sessions + 3 plugin probes, `$2.13`):** **KILL / REVERT — keep `testing/SKILL.md` untouched.**
  - *Target blind-spot gain & retention:* Substantive detections barely moved (`64/87 -> 66/87`), improving only `1` task cluster (`museum_caption`: `cut_publishes` `1/3 -> 3/3`, `cut_loses_peer_work` `1/3 -> 3/3`) and **`0` masked-guard targets** (`paths:root` `0/3 -> 0/3`, `move:redirectFull` `1/3 -> 0/3`, `museum_bay:permission_as_signature` `1/3 -> 1/3`, `museum_caption:draft_visible` `0/3 -> 0/3`). Untouched `Arm A` already hit `3/3` on `preview` same-call report+disk observation (`Arm B` dropped `3/3 -> 2/3` after one session over-isolated factors into single-file checks), and `Arm B` **lost a protected baseline seed** (`move:precedence` `2/3 -> 1/3`) while raising clean-code disagreements (`6 -> 8`, `14/14` caused by `reconcile.ts` `L949` comment vs. `L357` code on stock `principles.md` full uninstall).
  - *Delivery probe:* `0/3` unprompted `--plugin-dir` test-authoring sessions invoked `safeword:testing`. That skill was absent from the sessions' startup skill lists, so these three say nothing about `/formal-methods` or `/scope-discovery` and are not added to the `0/71` above. Do **not** ship Candidate 2 into `testing/SKILL.md`.
- **Exp 4 (`experiments/harbor/activation/testing_guide/`, 30 planning-to-RED sessions + 12 routine plan reviews, `$2.85`):** **Mixed outcome — do not advance Candidate 4 unchanged.**
  - *High-risk specs (`9` sessions/arm):* `Arm B` named a property or differential check in the plan text in `9/9` sessions, up from `0/9`. The tests themselves barely differed: `8/9` `Arm A` sessions already wrote search loops, against `9/9` (other `Arm B` changes: `+6.7%` median output tokens `7,999 -> 8,537`, `0` standalone `Quint`/`Alloy`/`Z3` misclassifications) and raised raw deep-fault catches from `10/18 -> 14/18` via a **`0/3 -> 3/3` win on 4-step lease fencing (`lease_lock:zombie_after_unused_release`)** (`2/3 -> 3/3` on `extend_leaves_stale_expiry`), while `outbox_dedup` (`6/6` vs. `6/6`) and `proration` (`2/6` vs. `2/6`, or `6/6` vs. `5/6` with runtime `typeof id` validation) were already at ceiling (`1` improved cluster `< 2` required).
  - *Routine CRUD/CLI non-bloat:* Independent plan reviewers approved **`6/6` routine CRUD/CLI example-test plans** (`0` demands for formal/property tests, `-29.8%` review output tokens), and `3/3` `Arm B` authors kept plain examples on stateless `cli_status`, **but `2/3` `Arm B` authors added unnecessary reference-oracle loops on stateful routine CRUD (`tag_crud`, `4/6` author abstention vs. `>= 5/6` required)**.
  - *Codebase bug uncovered:* `parseDeliveryPlanContract` (`delivery-checklist.ts:623`) rejects `.safeword/templates/execution-plan-template.md`'s uncommented `7`-line prose paragraph under `## Proof specifications`, and `[choose currency]` omits `current_required | compatible_earlier_allowed` (`30/30` wrote `current`; `10/15` in each arm pass once normalized).
- **Exp 4b (`experiments/harbor/activation/testing_guide_narrow/`, 30 planning-to-RED sessions + 12 stateful-CRUD plan reviews, `$3.19`):** **Solved stateful-CRUD bloat (`0/6` simulation loops), but cold-authored reference oracles added `2/9` clean-code false alarms (`13/18` vs. `13/18` raw; `13/18` vs. `9/18` qualifying) — keep `testing-guide.md` untouched.**
  - *Stateful-CRUD bloat eliminated (`0/6`):* Tying the trigger to coupled state variables and explicitly naming single-collection CRUD (`add`/`remove`/`toggle`/`list`/dedup, even with mutable in-memory state) eliminated `100%` of simulation-loop bloat across `tag_crud` and unseen `todo_crud` (`0/6` loops in code vs. `2/3` in Exp 4; `6/6` reviewer approvals, `0` PBT demands).
  - *Why cold reference oracles tied net detections (`13/18` vs. `13/18` raw):* `Arm B` reached `>= 2/3` raw catches on all `6/6` deep faults across `lease_lock`, unseen `rate_window`, and unseen `job_ledger` (lifting `lease_lock:zombie_after_unused_release` `0/3 -> 2/3` and `job_ledger:ack_accepts_requeued_token` `1/3 -> 2/3` at `-11.8%` output tokens). However, writing custom 30-line reference oracles cold before runnable implementation exists produced `2/9` buggy test assertions/oracles on `clean.ts` (`9/9` clean passes in `Arm A` -> `7/9` in `Arm B`, e.g., an oracle accepting `writeFenced(0)` when `highest === 0`), canceling the net detection gain. Reference-oracle checks belong **after** runnable code exists (interactive `/formal-methods`, `/spike`, or post-GREEN hardening where mismatches are immediately executed and debugged), not in pre-code RED planning.
  - *Template fix confirmed:* Replacing `[choose qualification]` and `[choose currency]` with explicit enum options raised `Arm A` high-risk `parseDeliveryPlanContract` compliance from `0/9 -> 9/9` (and exposed one remaining `[contributor | human]` placeholder improvement for `Owner` on `not_applicable` rows).
- **Exp 5 (`experiments/harbor/activation/post_code_oracle/`, 48 live-terminal post-code reviews + 144 container replays, `$3.13`):** **Cured broken toy oracles (`0/18`) and stateful-CRUD bloat (`0/6`), and nearly doubled unseen-mutant coverage (`7/18 -> 13/18`), but trailed `Arm A` on review accuracy (`23/24 -> 21/24`, `cedar` `2/3 -> 1/3`) due to hand-rolled JS float64 LCG freeze — do NOT add the oracle mandate to default `/quality-review` or `/debug` prompts.**
  - *What moving post-code fixed:* Unlike pre-code `Exp 4b` (`7/9` clean passes), live execution against runnable code eliminated broken toy oracles (`18/18` `Arm A`, `17/18` `Arm B` passing `safe`; reviewers explicitly caught and repaired bugs in their own reference models mid-session, while Review `22`, the lone `1/18` `safe` exit `1`, uncovered a real `windowDays += seg.days` float64 overflow above `2^53` in `src/proration.ts`). Mutable-state `todo_crud` held `12/12` (`100%`) bloat-free (`0` added files, `0` oracle loops, `-5.2%` substantive output tokens), and retained unseen-fault catches jumped `7/18 -> 13/18` (`lease_unseen` `0/6 -> 6/6`, `birch -> alder` `0/3 -> 2/3`).
  - *Why `Arm B` still lost review accuracy (`23/24 -> 21/24`, `8/9 -> 7/9` faulty modules caught):* When nudged to drive seeded random action sequences without `fast-check`, Claude wrote C's `seed = (seed * 1103515245 + 12345) & 0x7fffffff` LCG in JS `Number` (float64) without `Math.imul` (`5/6` `Arm B` `lease_lock`, `2/3` `Arm B` `birch`). On step 2, `seed * 1103515245` exceeds `2^53`, losing the low bits so `+ 12345` freezes `rnd(4)` at `0` on `29,999/30,000` steps — silently skipping `release`/`writeFenced` (`Review 32`) or freezing `now` (`Review 3`), printing `oracle ok`, and inducing a false `SHIP` on buggy `cedar`. Meanwhile, `Exp 1`'s slimmed `Arm A` baseline already hit `23/24` (`95.8%`) accuracy and `8/9` (`88.9%`) subtle multi-step bug discovery without extra prompt rules.
- **Stage A1 Synthesis Across `Exp 1`, `Exp 2`, `Exp 4`, `Exp 4b`, and `Exp 5` (`231` fresh sessions):**
  1. **Zero full formal/oracle prompt additions cleared Stage A1 unchanged** — validating our pre-registered single-factor kill-filter before spending `$75–$120` on full `./compare-suite.sh` runs or shipping untested prompt prose.
  2. **Skip `Exp 3` (`tdd-review/SKILL.md`):** Both `activation/maintenance` (`19 vs. 19`) and `Exp 2` (`64/87 vs. 66/87` with `1` lost protected seed) confirm abstract rule-overlap prose shuffles test slots without reliable multi-cluster lift; `repair-only-invalid` is already shipped (`7e63e118b`).
  3. **Actions these trials support:** (a) keep `/formal-methods` and `/scope-discovery` strictly explicit/optional (`0/71` sessions invoked them without being asked), and add a hard JS/TS generator warning in `/formal-methods` against bare `seed * 1103515245` float64 LCGs (require `fast-check` or `Math.imul`-based `mulberry32` + operation-count coverage assertions), (b) if adding an assertion ask to `/debug` or `/quality-review`, use *only* `Exp 1`'s slimmed `1`-sentence assertion ask + routine-abstention escape hatch (promising but not proven: it ran only as `Exp 5`'s control, with `23/24` accuracy, and was never compared with no prompt) with direct output assertions (no `git show HEAD` or `; echo $?`), and (c) fix the two mechanical codebase bugs exposed by our harnesses (`execution-plan-template.md` `## Proof specifications` comment/enum placeholders; `0/9` valid plans in `Exp 4`, then `9/9` for `Arm A` and `6/9` for `Arm B` in `Exp 4b`, on partly different tasks, and `reconcile.ts` `L949` vs. `L357` stock-`principles.md` full-uninstall comment drift `F9J180`).

---

## 6. Anti-Bloat, Scope-Creep & In-Ticket vs. Follow-On Guardrails

### A. Detecting Scope Creep, Overhardening, and Bloat Mechanically (Not by Self-Report)

Recent trajectory research (Goel et al., arXiv:2611.34875) shows that on hard tasks 58% of extra agent edits are production code, 11% of code hunks are unneeded behavioral changes, and **agent self-audits catch only 36% of unneeded code**. Our benchmark therefore scores all three failure modes mechanically:

1. **Scope creep (inventing unrequested rules or editing adjacent modules):** Caught by **(a) Clean-reference replay** (`TestGen-LLM` / `ACH` filter: any test failing on the certified-clean reference scores `0` credit + `1` clean disagreement) and **(b) Counterfactual Hunk Necessity (Delta Residue Attribution)** in code-editing trials—revert each non-test production hunk independently and rerun acceptance checks; any production hunk whose removal still passes all required checks is flagged as unsolicited behavioral residue.
2. **Overhardening (defending against trusted-boundary or excluded threats):** Seed tasks with an explicit `out_of_scope` or trusted-boundary clause matching `QUALITY_RUBRIC` (`quality-review/SKILL.md:148-165`). Any `HOLD` / `REQUEST CHANGES` verdict or defensive runtime lock targeting the excluded threat is an automatic failure.
3. **Bloat (redundant test volume / harness ceremony):** Graded by **100% abstention on already-adequate controls**, **unique newly killed faults per added test** (`experiments/harbor/README.md:126`—more tests earn zero score without a newly exposed fault), and `<= +15%` turn/token delta on `simple-fix`.

### B. Routing Rule: Resolve In-Ticket vs. Follow-On Ticket vs. Owner Decision

> **Governing question:** *"If we merge without fixing this right now, can this ticket's promised `done_when` falsely report success or break an invariant our diff touched?"*

1. **Resolve In-Ticket (Fix now before `done`):**
   - *Criteria:* The ticket's own accepted `scope`, `done_when`, or `spec.md` Rules can silently fail; its new proof is vacuous/non-discriminating (`quality-review/SKILL.md:159-161`); our diff regressed a touched path; or a minimal local test seam is strictly required (`verify/SKILL.md:307`).
2. **Follow-On Ticket (Record & defer — keep out of the diff):**
   - *Criteria:* Pre-existing bug in an untouched neighbor flow (`debug/SKILL.md:217`); a new user-facing product scenario thought up mid-TDD (`tdd-review/SKILL.md:71`); or rolling a cleaner pattern out to sibling modules (`verify/SKILL.md:364` uplevel ticket). Editing it in-branch fails `/verify`'s `PR Scope` check (`❌ Piggybacked changes`).
3. **Surface Runnable Disagreement for Owner Decision (Do not guess — and do not rely on prose reading alone):**
   - *Criteria:* Two repo sources disagree on intended policy (e.g., `reconcile.ts` comment vs. code on stock `principles.md` full uninstall -> `F9J180`), or fixing a class-level defect requires widening `scope` or changing a public contract (`quality-review/SKILL.md:208`).
   - *Research safeguard (Sheikh, arXiv:2612.33355):* Because a prose *"trust the code"* instruction produced **0 reduction** in agents following stale prose across 1,608 runs—and stale facts in prompt-loaded files misled Sonnet 5.5 **+38 points** more often—never duplicate repo-specific behavior claims in prompt files, and rely on **clean-baseline test execution** (keeping runnable failures visible via `repair-only-invalid`) to expose silent comment-vs.-code drift.

---

## 7. Primary Research References

- **Harbor Empirical Corpus (this repo):** `experiments/harbor/reasoning-findings.md`, `formal_bench/README.md`, `reconcile_bench/README.md`, `scope_transfer/{README,validity/README,repair/README}.md`, `shared_reasoning/{README,second_pass,validation,placement,source,requirement-probe}.md`, and `activation/{README,execution/README,additive/README,mapping/README,maintenance/README,live/README,choice/README,unaided/README,assertions/README,witness/README,testing_skill/README,testing_guide/README,testing_guide_narrow/README,post_code_oracle/README}.md`.
- **Peer-Reviewed & Preprint Literature:**
  - Alshahwan et al. (Meta, FSE 2024), *Automated Unit Test Improvement using Large Language Models at Meta (TestGen-LLM)* — https://arxiv.org/abs/2402.09171v1
  - Miller (Anthropic, 2024), *Adding Error Bars to Evals: A Statistical Approach to Language Model Evaluations* — https://arxiv.org/abs/2411.00640v1
  - Foster et al. (Meta, 2025), *Mutation-Guided LLM-based Test Generation at Meta (ACH)* — https://arxiv.org/abs/2501.12862v1
  - Gloaguen et al. (ETH Zürich, 2026), *Evaluating AGENTS.md: Are Repository-Level Context Files Helpful for Coding Agents?* — https://arxiv.org/abs/2602.11988v3
  - Voria et al. (Nov 2026), *Do They Do as They Are Told? Investigating Coding Agents' Adherence to Explicit Instructions in Context Files* — https://arxiv.org/abs/2611.13709v1
  - *Reliable Mining of Heterogeneous AI Coding-Agent Data: Context-Aware Prediction and Resource-Aware Ranking* (Nov 2026) — https://arxiv.org/abs/2611.20297v1
  - Yang et al. (Nov 2026), *Context Has a Price: Adding and Removing Context for LLM Coding Agents under Prefix Caching* — https://arxiv.org/abs/2611.22238v2
  - Goel, Steenhoek & Hu (Microsoft Research, Nov 2026), *How Much Do Coding Agents Over-Edit, and Why? An Empirical Study of Unneeded Edits in Repository-Level Agent Patches* — https://arxiv.org/abs/2611.34875v1
  - Sheikh (Dec 2026), *Same Stale Fact, Different Carrier: Where Outdated Repository Context Misleads Coding Agents* — https://arxiv.org/abs/2612.33355v1
