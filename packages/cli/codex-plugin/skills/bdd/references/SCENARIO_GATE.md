## Packaged runtime

Resolve [the bundled Safeword runtime](../../../runtime/cli.js) relative to this containing asset, not the project working directory.
Before each shell block, assign SAFEWORD_PLUGIN_RUNTIME to that resolved absolute file path in a separate shell statement ending with a semicolon, then invoke the helper in that same shell call.
Do not use `SAFEWORD_PLUGIN_RUNTIME=... bun "$SAFEWORD_PLUGIN_RUNTIME" ...`: the shell expands the argument before applying that environment assignment.
Keep PROJECT_DIR bound to the actual project. Never substitute a project helper or another agent cache.

# Scenario Quality Gate

**Entry:** Agent enters `scenario-gate` phase.

Before independent review and after any repair, check the saved files.

```bash
safeword project lint-gherkin <feature-file>
safeword doctor
```

Fix every `lint-gherkin` finding on the feature and rerun until clean. This
includes invalid Gherkin, duplicate scenario names or tags, and outlines
without examples. Use `doctor` to check lineage and coverage across the project.
For this gate, resolve findings that affect the ticket's feature, accepted Rules
or inherited references. Report unrelated findings separately.

Fix missing or conflicting lineage tags, stale references and orphans that
break this ticket's Rule-to-scenario links. Cover every accepted Rule. If a
Rule should leave scope, return to intake for the owner's decision. The gate
stays blocked until the Rule is covered or the owner approves the scope change
and the revised scenarios are reviewed. For an untagged affected surface or
a declared Killer Demo, the [drafting guide](SCENARIOS.md) identifies where
to record an explicit `skip: <reason>`. A missing `@rejection` example alone
is advisory. If an accepted Rule requires the rejection, cover that outcome.

For a missing entry in `test-definitions.md`, restore the literal scenario title
under its numbered Rule. Keep existing progress and use one entry per outline.

Load the **`$safeword:review-spec`** skill in **Review mode** — it is the independent gate procedure (vacuous-pass, AODI, determinism risks, adversarial pass + negative-case, cross-cutting checks, and the findings format). It reads the active ticket's `.feature` source when present, alongside the R/G/R ledger and named checks in the supplied evidence, reports findings, and is re-invokable standalone after scenario edits. Its final reconciliation maps material dimensions, affected surfaces, and declared public outcomes to scenarios or explicit deferrals, then challenges whether the planned proof exercises the boundary each load-bearing scenario claims.

Triage the result before editing. If a Must Fix names missing review context, re-dispatch with that file before judging the scenarios. Apply only **Must Fix** findings that name a concrete false pass against an accepted Rule or dimension partition, including vacuous-pass and AODI failures. A Must Fix that says an existing scenario crosses the accepted scope edge is also actionable: drop the scenario, or return it to the user as a scope decision if changing `out_of_scope` is desired. **Should Strengthen** findings are non-blocking and change scenarios only when the user asks. If a finding would add a behavior, public API, threat boundary, lifecycle contract, or test matrix absent from the accepted Rules and dimensions, return it to the user as a scope decision; never incorporate it silently.

Keep one repair list for the current revision. Group reports only when they describe the same accepted obligation and the same failure. Keep distinct failures separate even under one Rule. Preserve each verdict, severity and affected scenario ID. Fix all applicable blockers together, then check that the revised examples still catch the original bugs.

A scenario edit invalidates the review stamp, so the gate re-runs on the complete saved revision within the same accepted scope. Check for remaining and newly introduced defects, including other gaps missed in the first review. Repairing a blocker gives no authority to expand scope.

**Let severity end the loop, not patience.** A re-run with no Must Fix is clean even when Should Strengthen findings remain. Include outstanding suggestions once with the normal handoff. Never request another review for optional suggestions alone.

When the user declines an expansion without edits, record that disposition and re-run independent review against the unchanged accepted scope so the reviewer can evaluate the resolved boundary — pass the recorded disposition as context, so the resolved boundary is reviewed rather than re-proposed. Then complete the plain-language completeness check and exit below.

## When repairing a blocker

Keep the saved feature and ledger in sync. Preserve literal scenario titles under the correct numbered Rule, including outlines. Keep existing progress. Decline equivalent proof requests and optional changes. Do not edit when no correction is warranted.

Safeword requires exactly one When per scenario or outline. This is a binding authoring rule. Split distinct actions into independent scenarios under the same Rule. Establish the necessary starting state in Given. Preserve every in-scope observation, input combination and named check, including later observations. Several outcomes of one action may share Then and And. Do not disguise a second action as And. Keep one matching tracker title per scenario. End the feature with a single newline.
When a removed limit could simply have moved, repair a concrete counterexample with a discriminating check even if the feedback also asks for excessive proof. Once that shortcut is covered, defer repeated arbitrary increases. Bind each assertion to the exact required observation, including distinct destinations when required. Keep concrete supplementary tests alongside the feature. Each runs in addition to the feature rows. When the rule concerns persisted data, check the real saved state independently after the action for every relevant example. Use a concrete named additional test or a separate read scenario. The current screen may still show cached data. For exclusive assignments check both correct and forbidden attachments. Do not add restrictions to simple inclusion rules. Replace a faulty proxy instead of keeping it as an extra requirement. Remove a check that a correct implementation could fail solely because it uses a different internal design, even if the draft already contained it. Preserve every agreed observation. Make required prior actions explicit in the same session. When separate fields are required, check each field separately. Match each result to the action after which it must hold. When an existing check reopens or reloads real data, extend that check to assert each required surviving value there, in every applicable case. A correct immediate message does not prove a later value. Keep independently required immediate outcomes as well. Use the smallest repair. Copy unaffected rows and test sentences verbatim, including checks of other roles inside the same paragraph. Edit only the defective assertion or add the missing observation. Before returning, compare every removed clause with the original. Keep the same role, full scope, timing and exclusivity of each valid check. Do not turn a page-wide guarantee into a single field check. If a later command must not change a saved value, independently check the required value immediately before that command as well as afterward. Otherwise that command could complete a failed update. Keep those observations separate from a success message. Before saving a repair, test whether an unintended shortcut still gives every expected result. If selection matters, keep the list fixed and change the selected item or otherwise separate selection from position. For a removed ceiling, keep a case beyond the demonstrated replacement and distinguish clamping or constant fallback. If results can vary above the old ceiling, use contrasting expected results there. Reuse existing cases. Do not extend the contract. Check the expected answer independently against the rule for each edited row. For a required transition start from an explicit different state. Preserve the requested action. If selection must be independent of position for several choices, check each choice in the relevant positions. When removing a ceiling include a check beyond double the former ceiling with a distinguishing result, unless equivalent proof already covers it. Check that the test actually exercises the action the job requires on the requested surface. A fixture may supply its inputs but cannot stand in for that action. Keep read-only jobs read-only. When fixing a small-group calculation, check the different possible leftovers for a missed wrong answer. When a separate command works on previously saved data, check it without a prior edit as well as after the required change. Respect explicitly limited sequences. If a minimum result could conceal a rounding error, use a distinguishing input after a full group.

## Scenario Gate Exit

1. The independent `review-spec` Review-mode result confirms each scenario passes the vacuous-pass test and AODI (Atomic, Observable, Deterministic, Independent)
2. Adversarial pass + cross-cutting checks complete, including coverage reconciliation and the proof-claim challenge; findings presented in the findings format (or confirmed clean)
3. Confirm the saved feature and ledger are the revision checked before review.
4. The approved terminal result's provenance is recorded in the `scenario-gate` review stamp; a pending, failed, stale, rejected, or unstamped review cannot exit.
5. **Get human approval of the reviewed set.** On Claude and Codex with native hooks, after stamping the independent specialist review, share the concrete examples, boundaries and reviewer notes in a separate progress update without asking for approval. Then run the packaged helper’s `review status <review-id>` in a separate shell call. Repeat the status check on resume. Only the current hook-supplied brief opens signoff. If it is missing or withheld, keep signoff out of chat and question tools. Resolve a genuine product choice separately, repair the review evidence and rerun the check. An edit to reviewed files, including a ticket work-log entry, requires a fresh check. When the hook supplies a brief, send only the exact hook-supplied brief as your entire final reply. Adding text before or after it prevents a direct “yes” from counting. Keep the reviewed files stable while awaiting the reply. An outstanding request stays visible in session history. The explicit reply records one work-log entry with the reviews current at consent. Reuse a recorded decision on resume.
   On other hosts, present the saved scenarios once and wait for the user's decision. Ask: **Do these scenarios fully describe the intended behavior and important boundaries, or is anything missing? Does any scenario go past what we agreed not to build?** For example: “Independent review cleared the four dry-run scenarios. They cover the output and side effects. A new conflict warning goes past the agreed behavior, so I dropped it. Do you approve these scenarios?” Record acceptance with the review ID in the work log. On resume, reuse acceptance of that same reviewed set.
   A genuine product question can go to the user at any time. If the user requests a change, review the revision before asking again. If the **user** adds behavior or amends `out_of_scope`, return to define-behavior. A reviewer-requested repair within the approved Rules is a scenario edit, not a scope change.
6. **Check for one build-only kill-risk.** Run this checkpoint only here, after
   scenario validation is complete — never during intake or define-behavior.
   Until scenario validation is complete, remain in `scenario-gate`. An
   eligible risk is one that documentation and
   repository code cannot settle, whose failure would materially change the
   plan, and that a bounded executable proof can answer. If one exists, offer
   `$safeword:spike` as the next action. Remain in `scenario-gate`; do not set or advance
   to `plan-implementation`, and do not invoke the spike automatically. Wait for
   the user's explicit choice. If invoked, continue only after its evidence is
   ready to distill. If the user declines, proceed directly to the next item.
   If no eligible risk exists, continue without offering `$safeword:spike` and update
   frontmatter directly to `phase: plan-implementation` in the next item.
7. **Update frontmatter:** `phase: plan-implementation` — implementation design (the accepted approach, proof boundaries, and any durable architecture records) happens there; see `PLAN_IMPLEMENTATION.md`. Execution Planning owns concrete build and proof order.
8. **Work log:** the phase hook stamps the transition with real time (Claude Code — on other harnesses add a short transition entry yourself); optionally add a narrative entry (validation outcome, proof-plan highlights).

## Optional: codify the scenarios

After the gate, `safeword project codify <ticket>` derives implementation stubs from the `.feature` source — a front-loaded "N tests to make pass" board, instead of writing each test at its RED step. Cucumber acceptance proof still comes from matching step definitions and `test:bdd`. When `.safeword/config.json` sets `bdd.conventions`, read that doc and follow its stub shape, verification lane, and tag rules over these defaults.

- Default: a native vitest skeleton — one `describe` per rule, `it.todo` per scenario (`--red` for failing bodies); print to stdout or `--out <path>`.
- `--format gherkin`: prints the feature source when one exists; on legacy tickets, emits a migration `.feature` from markdown scenarios.

Either way `.feature` is the scenario source of truth. test-definitions.md is the R/G/R ledger for checkboxes and hooks.
