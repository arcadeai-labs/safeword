# LLM Evals Guide

How to evaluate AI features: deterministic checks, reference/rubric/trace scorers, datasets, calibration, cost controls, and failure triage.

---

## Eval Decision Tree

Use evals only for probabilistic AI quality (reasoning, factuality against context, extraction/summarization fidelity, tool selection, tone/policy adherence). Never spend model calls on deterministic behavior that unit, integration, schema, or E2E tests prove faster.

First matching row wins (ordered cheapest/most-deterministic → most model-graded):

| If…                                                                             | Approach                                                                                                                                    |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| a normal deterministic test can fully prove the behavior                        | Unit, integration, E2E, or migration test                                                                                                   |
| a deterministic assertion proves part of the AI output contract                 | Run that assertion (JSON schema, required fields, regex/citations) **before** any model-graded scorer                                       |
| there is a known correct output, label, or fact set                             | Reference-based eval                                                                                                                        |
| you are optimizing a skill's _prompt_ and can seed one known defect per fixture | Seeded-defect corpus with deterministic set-matching (decoupled recall floor + clean-base false-alarm gate, `⌈2N/3⌉` multi-trial consensus) |
| comparing two outputs is easier than scoring one absolutely                     | Pairwise comparison eval                                                                                                                    |
| quality is subjective but describable                                           | Binary rubric-based LLM-as-judge eval                                                                                                       |
| the path matters (multi-step tools, retrieval queries, clarification, safety)   | Trace / trajectory eval                                                                                                                     |

Before writing an eval, define its **Objective** (user-visible failure prevented), **Inputs**, **Dataset**, **Scorer**, **Threshold**, **Cadence**, and **Triage owner**. If any is missing, tighten the acceptance criteria first.

---

## Scorer Design & Calibration

Treat scorers as production test code:

1. **Binary `PASS` / `FAIL` over vague 1–5 scales:** Release-gating rubrics must state concrete `PASS` requirements and explicit `FAIL` examples (e.g. _"PASS if it states the 30-day refund limit and refuses a 45-day exception; FAIL if it offers an exception or omits the window"_).
2. **One dimension per scorer:** Split `factuality`, `completeness`, `tone`, and `safety` into separate single-purpose scorers instead of bundling them into one composite prompt.
3. **Observable trace assertions only:** Grade observable agent actions (_"calls search before answering policy question"_, _"uses `user_id` from session context, not user text"_, _"asks confirmation before sending email"_), never unobservable internal phrasing (_"thinks carefully"_).
4. **Calibrate before gating:** Run every LLM-as-judge rubric against human-labeled good **and** bad examples, inspect disagreements, tighten failure examples, and never let an uncalibrated judge block releases.

---

## Dataset Design & Privacy

An eval is only as strong as its cases:

- **Mix:** Include happy-path cases, boundary/ambiguous prompts, adversarial inputs, historical regression bugs, domain-expert examples, and untouched **holdout cases** (so prompts aren't overfit to the tuning set).
- **Right-size by stage:**
  - `5–10 cases` → fast smoke eval during prompt iteration
  - `20–50 cases` → PR / feature gate
  - `100+ cases` → release, scheduled drift, or model-migration gate
- **Privacy scrubbing:** Before turning production logs into fixtures, strip PII, secrets, tokens, emails, and account IDs while preserving the structural edge case that caused the failure. Never send unscrubbed production data to third-party eval tools.

---

## Cadence & Cost Controls

Eval cost multiplies as `cases × prompts × models × scorers × repetitions`. Control runtime and spend:

- Never hide model-graded evals inside default unit test commands (`bun run test` / `npm test`).
- Gate model-graded scorers behind fast deterministic schema/substring checks.
- Run **smoke evals (`5–10` cases + known regressions)** on PRs; reserve **full task/retrieval evals** for prompt, model, retrieval-corpus, or release changes, and use **sampled online evals** for production drift monitoring.
- Use smaller judge models for low-risk rubrics, enable response caching where supported, and reserve multi-trial repetitions for nondeterminism-sensitive tasks.

---

## Failure Triage & Regression Loop

Never weaken a scorer just because the model failed — first prove whether the requirement or rubric is wrong.

| Failure Source    | Symptom                                         | First Action                                        |
| ----------------- | ----------------------------------------------- | --------------------------------------------------- |
| Prompt            | Same model consistently misses an instruction   | Clarify prompt or few-shot examples                 |
| Model             | Regression appears after model/version upgrade  | Compare old vs. new model on the same dataset       |
| Retrieval         | Answer lacks facts context should have supplied | Inspect retrieval query and chunking                |
| Tool use          | Wrong tool chosen or malformed arguments        | Add trace assertion and tool-schema contract tests  |
| Scorer            | Human labels disagree with judge verdict        | Re-calibrate rubric against labeled failure cases   |
| Dataset / Product | Expected behavior legitimately changed          | Update acceptance criteria first, then eval fixture |

**Production bug → regression case:** Scrub sensitive data from the captured input/context/trace → add a failing eval case → confirm RED → fix prompt, retrieval, tool contract, or model → confirm GREEN and keep the case in the regression set.

Document project eval commands, dataset paths, required keys, cost expectations, and release-blocking thresholds in `evals/README.md` or `tests/AGENTS.md`.
