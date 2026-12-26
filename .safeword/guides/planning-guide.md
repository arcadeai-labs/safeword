# Planning Guide

How to scope tickets, technical constraints, and test definitions before implementation.

---

## Recheck a stale plan on resume

The plan may be stale: a `Resume check: N commit(s)…` line means someone else's commits touched files this ticket references since you last worked on it. This is opt-in: if the user declines or just proceeds, investigate nothing. If the user accepts ("check the plan"), spawn a fresh sub-agent (`isolation: worktree`) to judge whether scope still holds and report back **in chat only** — proposing one of still-good / change-scope / cancel / split / merge, with rationale. If the verdict is change-scope or split, run `/figure-it-out` before proposing a new approach — scope changed because the world changed, which is exactly when re-deciding from memory is most dangerous. Never edit the ticket without explicit approval. If the sub-agent errors or times out, note it in one line and proceed with the work — don't retry in a loop (the heads-up won't re-fire until new commits land).

## Artifact Levels

**Triage first — the first matching row sets the level:**

| Question                                 | Level       | Artifacts                                                              |
| ---------------------------------------- | ----------- | ---------------------------------------------------------------------- |
| User-facing feature with business value? | **feature** | Product Plan + scenarios/ledger + Implementation Plan + Execution Plan |
| Bug, improvement, internal, or refactor? | **task**    | `ticket.md` (`Out of Scope`, `Done When`, and inline `Tests`)          |
| Typo, config, or trivial change?         | **patch**   | Minimal `ticket.md` (when multi-turn), existing tests                  |

**Location:** `<namespace-root>/tickets/{ID}-{slug}/`

Ticket artifacts live in the ticket folder:

- `ticket.md` - Ticket definition and work log
- `dimensions.md` - behavioral dimensions and partitions for features
- `test-definitions.md` - R/G/R ledger for BDD scenarios
- `spec.md` - Product Plan, auto-created at intake (features only)
- `impl-plan.md` - reviewed approach decisions for new-flow features — architecture, contracts, tradeoffs, risks, rollout, and proof boundaries; authored during `plan-implementation` from `.safeword/templates/impl-plan-template.md`
- `execution-plan.md` - reviewed dependency order, concrete proof work, pull-request slices, and delivery checklist; authored during `plan-execution` from `.safeword/templates/execution-plan-template.md`; coding stays locked until this plan is current and approved
- `verify.md` - verification evidence required before the ticket is done

Executable BDD scenarios live at `features/<slug>.feature` (or under the
configured `paths.features` directory), rooted at the app or package that owns
the behavior.

**If none fit:** Break down the work. A single task spanning all three levels should be split into separate feature + tasks.

---

## Templates

| Need                          | Template                                          |
| ----------------------------- | ------------------------------------------------- |
| Ticket scaffold (`ticket.md`) | `safeword ticket new <slug>`                      |
| Feature Product Plan          | `spec-template.md` / `child-spec-template.md`     |
| Feature Test definitions      | `.safeword/templates/test-definitions-feature.md` |
| Feature Implementation Plan   | `.safeword/templates/impl-plan-template.md`       |
| Feature Execution Plan        | `.safeword/templates/execution-plan-template.md`  |
| Architectural decision record | `.safeword/templates/adr-template.md`             |
| Upstream-workaround tripwire  | `.safeword/templates/tripwire-template.md`        |

---

## Technical Constraints Section

**Purpose:** Capture non-functional requirements that inform test definitions.

**When to use:** Fill in constraints BEFORE writing test definitions. Delete sections that don't apply.

| Category       | What It Captures                 | Examples                                        |
| -------------- | -------------------------------- | ----------------------------------------------- |
| Performance    | Speed, throughput, capacity      | Response time < 200ms, 1000 concurrent users    |
| Security       | Auth, validation, rate limiting  | Sanitized inputs, session required, 100 req/min |
| Compatibility  | Browsers, devices, accessibility | Chrome 100+, iOS 14+, WCAG 2.1 AA               |
| Data           | Privacy, retention, compliance   | GDPR delete in 72h, 90-day log retention        |
| Dependencies   | Existing systems, restrictions   | Use AuthService, no new packages                |
| Infrastructure | Resources, offline, deployment   | < 512MB memory, offline-capable                 |

When a dependency choice is open — not constrained by the project — call `/figure-it-out` before specifying it.

**Include a constraint if:**

- It affects how you write tests
- It limits implementation choices
- Violating it would fail an audit or break SLAs

---

## Test Definitions

### Routing by ticket type

| Type        | Path to test definitions                                                                                                |
| ----------- | ----------------------------------------------------------------------------------------------------------------------- |
| **feature** | Run `/bdd` — define-behavior derives dimensions, saves `.feature` source, and saves `test-definitions.md` as the ledger |
| **task**    | Inline test specs in the ticket spec; no separate file                                                                  |
| **patch**   | Existing tests cover it; no new test definitions                                                                        |

The rest of this section describes the canonical format the BDD skill writes to disk.

### Prerequisites (enforced by hooks)

Before `test-definitions.md` can be created, the ticket frontmatter must contain:

- `scope:` — what this ticket builds
- `out_of_scope:` — what it does NOT build
- `done_when:` — the observable outcome that signals done. Leave out checks that can only run after the pull request is Ready or merged; the ticket closes before then.

`pre-tool-quality.ts` hard-blocks creation otherwise. For features, BDD additionally requires `dimensions.md` (the dimension table derived in define-behavior, partitioned into equivalence classes + boundary values) before scenarios can be written.

### Canonical format

Rule grouping (Gherkin 6+ `Rule:` keyword + Matt Wynne's Example Mapping) wraps nested `Scenario`s in the feature lane's `<slug>.feature`. Each `Rule:` block carries lineage as a `@<jtbd>.R#` tag that its scenarios inherit (legacy specs tag each scenario `@<jtbd>.AC#`); scenario names stay plain English. test-definitions.md is the R/G/R ledger: it lists the same scenario names with `- [ ] RED / GREEN / REFACTOR` sub-checkboxes. The R/G/R sub-checkboxes are load-bearing — `parseTddStep` in `hooks/lib/active-ticket.ts` parses them to inject TDD-step guidance during implement.

```gherkin
Feature: Init dry-run

  @init-dry-run.TB1.R1
  Rule: init-dry-run.TB1.R1 — dry-run shows expected output

    Scenario: Empty directory lists would-be files
      Given an empty target directory
      When user runs `init --dry-run`
      Then output lists files that would be created
```

```markdown
# Test Definitions: Init dry-run

Feature source: `features/init-dry-run.feature`

test-definitions.md is the R/G/R ledger.

## Rule: Dry-run shows expected output

### Scenario: Empty directory lists would-be files

- [ ] RED
- [ ] GREEN
- [ ] REFACTOR

### Scenario: Existing config surfaces warning

- [ ] RED
- [ ] GREEN
- [ ] REFACTOR
```

### Placing proof

Cover a technical constraint in Gherkin when it changes an observable outcome or recovery path. Record equivalent internal variations and their named lower-level tests in `dimensions.md`.

### Status tracking is the checkbox state

GFM checkbox state IS the status. Don't add emoji indicators (`✅ Passing`, `❌ Not Implemented`) or coverage summaries — `scenario-format.ts` computes coverage from `- [ ]` vs `- [x]` counts, and the done gate hard-blocks if any scenario remains unchecked or its referenced feature source still contains `@wip`.

### Saved path

Feature source: `features/<slug>.feature` (or under the configured `paths.features` directory)

Record this as a project-root-relative path, including any workspace or package prefix.

Ledger: `<namespace-root>/tickets/{ID}-{slug}/test-definitions.md`

---

## Ticket Folder Naming

**Structure:** `<namespace-root>/tickets/{ID}-{slug}/`

**Good folder names:**

- `7K9M3P-campaign-switching/`
- `BHR7DK-fix-login-timeout/`

**Bad folder names:**

- `story-1/` ← Not descriptive
- `CAMPAIGN_FINAL_v2/` ← Bloated

---

## Quick Reference

**Test Definition Red Flags:**

- Scenario name doesn't describe behavior → Rename
- Imperative steps (UI clicks, internals) → Rewrite declaratively
- More than 5 G/W/T steps in a scenario → Split into multiple scenarios
- Multiple When/Then pairs in one scenario → Split (AODI: Atomic)
- Missing `- [ ] RED / GREEN / REFACTOR` sub-checkboxes → Use canonical template
- Scenarios not grouped under `## Rule:` → Add rule grouping
