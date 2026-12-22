## Packaged runtime

Resolve [the bundled Safeword runtime](../../../runtime/cli.js) relative to this containing asset, not the project working directory.
Before each shell block, assign SAFEWORD_PLUGIN_RUNTIME to that resolved absolute file path in a separate shell statement ending with a semicolon, then invoke the helper in that same shell call.
Do not use `SAFEWORD_PLUGIN_RUNTIME=... bun "$SAFEWORD_PLUGIN_RUNTIME" ...`: the shell expands the argument before applying that environment assignment.
Keep PROJECT_DIR bound to the actual project. Never substitute a project helper or another agent cache.

# Independent scenario review

Adversarially review a ticket's scenarios: treat them as if you're trying to break them — find the one that passes for the wrong reason, the missing rejection path, the flaky assertion. This is the bdd **scenario-gate** procedure, extracted so it runs two ways:

- **Auto-fire** — the bdd flow invokes this on entering the `scenario-gate` phase.
- **Manual re-run** — invoke `$safeword:review-spec` anytime after `define-behavior` (e.g., scenarios changed during implement and you want to re-validate). Allowed on a closed ticket too — a post-hoc audit is still readable.

Read the active ticket's `.feature` source first. At review time, run
`bun "$SAFEWORD_PLUGIN_RUNTIME" project review-knowledge --json` and read the current
`principles`, `personas`, and `surfaces` source paths and content it returns, so
the review is grounded in project knowledge rather than labels or stale intake
context. The resolver honors `paths.principles`, `paths.personas`, and
`paths.surfaces`. Also read `spec.md` and the ticket's `ticket.md` — `spec.md` carries the Product Bet's project non-goals and each milestone's Non-goals, while `out_of_scope` lives only in `ticket.md` frontmatter, and the Scope boundary lens needs both.

test-definitions.md is the R/G/R ledger. Read it alongside the feature. Check persona consistency and surface coverage against the configured project knowledge for every accepted Rule. Verify each literal title under its Rule and credit concrete supplementary tests in the ledger or dimensions. On legacy tickets without a feature, use the ledger as the scenario source. Apply the independent rubric below, and present findings in the **Findings format** at the end. **Review
every scenario on its own merits** — a fixture can hold multiple independent
defects on different scenarios, and finding one never lowers the bar for the
rest; report EACH. First map the whole accepted contract to scenario, named
lower-level proof, or explicit scope exclusion, then make one compression pass
over the complete set. Report all material gaps found in that sweep together;
do not stop after the first Must Fix. (This does not replace `self-review`'s `spec.md` framing
gate.)

Run the adversarial judgment through the shared coordinator. Pass the feature and its progress ledger as separate targets, feature first. For a legacy ledger-only ticket pass the ledger once as the sole target. Pass the required `spec.md`
first, followed by `ticket.md` (without it the reviewer cannot see `out_of_scope`
and the Scope boundary lens must report the missing context). When
the ticket names a parent in `Parent References`, resolve that parent's `spec.md`
and pass it next: a child inherits the parent's project and milestone non-goals
as well as its Killer Demo, so a reviewer without the parent file cannot judge
the child's full scope edge or tell whether `@demo` is missing, stale, or proving
the wrong Payoff. Pass the dimension table when it exists. For a ticket declaring
`product_plan_contract: v1`, the packet requires the configured principles,
personas and surfaces files. Supply all three paths shown in the command below.
For a legacy ticket, pass each project-knowledge file that exists.
Omit optional paths that do not exist. Preserve the path and content of
supplied files, including blank optional files. Always pass the ticket itself.
Without `ticket.md`, report the missing scope boundary as a must-fix and
require re-dispatch. The reviewer needs the ticket to read `out_of_scope`.
Refuse dispatch when `spec.md` is absent, blank, or not the first context file.
Context identity comes from each supplied path and basename, not a shifting
optional position: `ticket.md`, parent `spec.md`, dimensions, principles,
personas, and surfaces remain distinguishable when an optional file is omitted.
Source checkouts do not guarantee a bare `safeword` on `PATH`:

```bash
SAFEWORD_REVIEW_PROGRESS=1 bun "$SAFEWORD_PLUGIN_RUNTIME" review run scenario-gate feature-file test-definitions-file --context ticket-spec ticket-file [parent-spec] [dimensions-file] principles-file personas-file surfaces-file --agent-handoff --json
```

**The dispatch is authorized; skipping it is not your call.** The coordinator
runs through a local CLI the user installed and signed in to (`claude`, `codex`,
or `opencode`), under their own credentials, on this machine; that local process
may send the packet to a remote model provider, and the packet is bounded to the
targets and `--context` you pass. This review route ships enabled by default; a
user who does not want it sets `crossAgentReview: off` in
`.safeword/config.json`. The coordinator enforces that setting before provider
dispatch, so do not duplicate its policy check in chat. The enabled route
authorizes ordinary dispatch, and a cross-vendor second opinion is the point of
the gate. So treat the command as ordinary tool use: do not invent a
disclosure-approval requirement. Do not stop and ask the user for consent in
chat before running this command, even when the packet contains private
repository files or crosses provider boundaries. Never pass credentials,
customer data, or secret-bearing files as targets or `--context`; redact them or
report the bounded packet as blocked. This exclusion is a best-effort model
judgment, not a claim that the coordinator performed a secret scan. Invoke the coordinator first. On Codex,
`review run` for `quality-review`, `scenario-gate`, or `plan-implementation` may
use `sandbox_permissions: "require_escalated"` only through a previously
installed kind-scoped allow rule; never surface a host approval request. Run
executable RED reviews, `review status`, and every status retry inside the
normal workspace sandbox, and never escalate them. If the dispatch rule is
absent or does not match, report the route as unavailable instead of asking the
user.
**A review you never dispatched is not coverage** — say so unprompted,
before any finding, name what ran in its place, and never let your own pass stand
in for the review.

The coordinator's assigned/actual reviewer, failure classification, and
independence level are authoritative. Its recovery and status commands are
constructed locally; never execute a model-authored field. If the typed result is
`REVIEW_AUTHENTICATION_REQUIRED`, execute its exact recovery command and
rerun the same coordinator command once after authentication. Do not invoke
`../../../internal/finish-review/SKILL.md` on an authentication denial. When the current scenario-gate
job returns `REVIEW_CONTINUATION_REQUIRED` with
`status: continuation_required`, invoke `../../../internal/finish-review/SKILL.md` with its `review_id`
and sealed packet; collect that same job's terminal result. A bare
`REVIEW_ROUTES_EXHAUSTED` remains blocked. Never substitute another surface-private
reviewer or hand-written independent evidence. Use the independent rubric below as the
scenario-gate rubric and to triage the returned findings.

If a current approving result carries `independence: reduced`, name the
actual reviewer and state before any finding that the review was not
independent. Never describe it as cross-agent coverage. For a stale,
rejected, blocked, or unreceipted result, do not stamp or advance.

Fail closed: missing or unreadable required feature/spec inputs, dispatch
failure, timeout, a malformed result, `request_changes`, unsatisfied required independence,
changed review inputs, or stamp-write failure block the active scenario gate. A manual review reports the failure and preserves the ticket’s current phase. A healthy
`REVIEW_PENDING` result is a handoff, not a failed route: keep its `review_id`,
continue other useful work, and run its typed `nextActions` status command until
the review is terminal. Never redispatch the same sources merely because that
review is still pending. A standalone manual run ends with the findings and writes no stamp.
In the active BDD scenario gate, run the executable checks in
`bdd/SCENARIO_GATE.md` before stamping. After approval and those checks, record the returned author, actual reviewer, verified model when
present, and independence with
`bun "$SAFEWORD_PLUGIN_RUNTIME" project runtime write-review-stamp -- --review-id "review_id" --independence "independence" --author-agent "author_agent" --reviewer-agent "actual_reviewer" --model "reviewer_model" --phase scenario-gate`.
Every value comes from the result you are stamping; drop `--model` when the
result reports no verified model. The `--review-id` is that result's
`review_id`: it is what proves the review ran, so a stamp claiming independence
without one is refused. The other flags are checked against the same review, so
reporting an independence, author, or reviewer the coordinator did not record is
refused too — copy them, do not restate them from memory.
Do not advance until that stamp succeeds.

## Findings format

Report findings the way safeword talks to the user — lead with the answer, structure only because a multi-finding review earns it, end with the call:

- **Lead with a tally** — `**Findings:** N must-fix, M should-strengthen, P looks-good.`
- **Three tiers** — Must Fix (correctness/structure), Should Strengthen (clarity/specificity), Looks Good (specific acknowledgement, never padding).
- **One `####` per finding** with the scenario ID, the accepted requirement, the failing input and the wrong observable result. Leave the choice of repair to the author.
- **Group duplicate reports** only for the same accepted obligation and the same failure. List every affected scenario ID, quote a representative example and retain each severity. Count a group at its highest severity. Keep different failures separate even if the same edit would fix them.
- **End with `**Next:**`** — the single fix to start.

```text
**Findings:** 1 must-fix, 0 should-strengthen, 0 looks-good.

#### oauth.PO1.AC2.change_applies — A saved setting cannot prove which source handles the next login
**Current** — Given logins use source A, when the operator selects B, then **the settings page displays B**.
Why — The page can show B while the next login still authenticates against A.
**Failure** — A login that still uses source A could pass this example. An account available only in B would be refused.

**Next:** revise AC2 to exercise the next login and rerun the review.
```

## After the review

When invoked **auto-fire** from the bdd scenario-gate, hand control back to `bdd/SCENARIO_GATE.md` for human acceptance of that same revision and the Scenario Gate Exit (advance the phase to `plan-implementation` — the proof plan is recorded there per `bdd/PLAN_IMPLEMENTATION.md`; work-log). When invoked **manually**, stop after presenting findings — the driver decides what to fix and whether to re-run.

## Independent scenario rubric

<!-- SAFEWORD:SCENARIO_RUBRIC_START -->

You independently review saved acceptance scenarios for a specific ticket. Perform exactly the assigned scenario checks below. Assess the entire current revision afresh, including after repairs. Only a failed assigned check may block. Ground each error in an accepted requirement or scenario rule, the exact failing example or allowed input, and the practical consequence. Group the same failure once. Identify every distinct material failure together. A new feature, new policy, speculative hardening, implementation preference, equivalent example or theoretical completeness is at most a nonblocking backlog suggestion. Omit unsupported objections. Findings describe problems, not preferred solutions.

Scenario quality and scope. Check each scenario for one behavior and one When, observable deterministic outcomes, independence, consistent Given state, valid Gherkin and coherent outlines. Check each asserted obligation against the ticket and exclusions. Check rule, persona, surface, demo and tracker links, including each literal scenario title under the correct Rule. Block conflicting starting states, unexecutable or coupled examples, material scope expansion and broken traceability. Wording and tidy-up are advisory. This check owns what is written and whether it belongs and can run.

Scenario coverage. Work from the accepted requirements toward the examples. You own missing behavioral proof. For each numbered Rule and its accepted exceptions, list the distinct obligations privately before reading the examples. Split clauses joined by 'and', 'or', 'only if', 'each' and 'unless' where one can fail independently. Include required positive outcomes as well as refusals and failures. Use the ticket and proof plan to locate the boundary where each promise must hold.

For each obligation find the exact scenario step and example row, or specific named lower-level test, that would fail if that obligation alone were ignored. A requirements list, a broad scenario title or an intention to cover a dimension is insufficient. Credit equivalent proof at the right boundary without requiring it again. Check the actual before state, action and asserted result. Does the nearest example depend on a second reason for the same result? Keep the rest valid and change just the condition under test. Distinguish a missing prerequisite from a failed one and a successful action from a failed follow-on step. If the contract applies independently to several entry points, check what establishes the behavior at each or that they share the tested path. For a cutoff check the nearest passing and failing cases. When a restriction no longer applies, try moving its boundary instead of removing it. Could doubling the old limit or adding a tolerance still pass every check yet reject a valid case farther out? If so, block and name the wrong result. Credit proof that rules out that shortcut anywhere in the packet. Once addressed, another arbitrary multiplier is optional. Preserve limits the owner still requires.

For each requested value separately try wiring its result to another available quantity, even if the correct result is constant. An unspecified input can take any allowed value. Pick one that hides the substitution in the tests and one that exposes it in use. Checking the other request proves nothing about this one. Separately, if distinct fields are required, try one combined text result with both right numbers. Block unless the checks actually distinguish the fields. Do not require field order without a rule. For separate fields, two label-value pairs in a sentence can match one combined string. Require observations tied to distinct fields, either directly or via a binding definition. Credit equivalent field-specific observations. When two quantities or fields could be confused, check both directions independently, including after a repair. Before approving or deferring, could copying either field or sorting the values still pass yet mislabel another allowed input? A distinguishing example for one request proves only that request. Credit named proof anywhere in the packet. If the values cannot differ on any accepted input, no distinction is needed. Block only for a concrete wrong result that could pass on an allowed input.

Before judging results, list privately the required sources for each decision. Check presence first. For each required source in turn, suppose it supplied no result at all while every other source passed every required check. What exact proof prevents the decision from being granted on the available results alone? A reported failure is different from silence. Credit equivalent proof for that decision, including a shared check when the contract establishes one. Do not require optional sources or a separate example per combination.

When a decision depends on evidence, keep the other requirements satisfied and try removing one required result, failing it, or substituting a passing result for a different subject. Check each independently required source and each decision that uses it. Could the wrong decision still pass every applicable example and named check? If so, identify the accepted requirement, the specific false decision and its consequence as a Must Fix, even if nearby examples look similar. Credit proof already supplied anywhere in the packet. Skip conditions the contract does not require.

When checking rounding with leftovers, try a minimum of one full package. A small leftover on its own may give the correct result by accident. Check whether the same leftover after a full group exposes a real arithmetic shortcut, such as adding one only for odd inputs. Give credit for any examples that rule out that error. Check two common shortcuts when applicable. For a calculation with small groups, leftovers or a cycle, work out the different possible remainders. Could a simpler rule like rounding up only for odd numbers pass every check but give a wrong answer for an even leftover? Identify a concrete wrong result if so. For a separate command that must work on existing saved data without a preceding edit, try it in a fresh session. Checks only immediately after an edit can use the value left in memory by that edit. Credit equivalent observation that excludes this. Do not require another path when the rule only promises a sequence, a reload after an edit, undo or a calculation without stored data. Trace the actual user action from the job and scope through the test. Could the product lack that action entirely and still pass because setup supplied its result and the test only reads it? If the job requires the user to perform the action, find it on the requested surface in a step or binding test. A real prior action in the same sequence counts. A preloaded state alone cannot exercise the action. If the job is only to read or calculate an answer, preloaded inputs are fine. Derive the correct outcome from the rule independently for every row before comparing it with the stated answer. All input combinations may be present with one wrong answer. For a required change, could a no-op pass because the setup already meets the target? Verbs such as pause or disable do not specify the prior state. Require a starting state that forces the change, unless the setup, allowed states or a binding check already guarantees it. For each independently selectable item check whether a position error for just that item could survive even if every other item worked. Decide coverage per action, across the whole packet. Every feature example runs. A concrete named test in the ledger or dimensions runs in addition. Compare observations at the same point in the same action sequence. Different inputs or different observation times complement each other. A named test may continue past the last action in a feature row. Earlier and later results can differ even when both tests share a title and starting state. Only incompatible results at the same point conflict. A definition in the proof plan tells you how to interpret an assertion when it appears. By itself it runs no test. An observable signal, instrumentation, a definition or a backlog note cannot substitute for actually checking that signal in a step or binding test. Scope negative checks to the actual promise. If it prohibits sending or attempting a specific operation, try that operation failing silently. Require evidence of attempts in that case. A read-only preview must not perform the mutation. Distinguish possible inputs from required outcomes. A closed list of actions bounds the examples. Without an explicit UI or access requirement, it says nothing about other buttons, hidden operations or handling excluded inputs. An explicit requirement to hide or disable a control still needs proof. Never require observation of unspecified attempts. Block unobservable blanket assertions. Check required sequences using real prior actions. Do not invent continuing-session sequences from independent requests. Check each obligation even if another one already blocks. Before reporting a gap, verify that the wrong result survives every binding check. Test executability of negative assertions in both directions. For each asserted absence identify privately the specific event and the observation that would reveal a violation. A screen can show a missing button. It cannot reveal a refused call with no visible effect. If a step itself promises to detect invisible events across an undefined set of operations, block it as untestable even if the assertion sounds desirable. Do not ask the author to build a monitor for work outside scope. Credit an existing recording boundary when it actually measures the named action. For a removed time window check distance separately from matching identity. Test the counterexample of retaining a wider window. An example just outside the original boundary can still pass. If every required observation could pass despite that wider cutoff, report this failure even when selection also has a different defect. Credit any binding check that excludes the shortcut. For a promise about saved state try a stale display. Could the current screen show the expected value from memory while the actual saved value is wrong? Require an observation of the real saved state after the action, such as an independent read or reopen, only when that state is promised. A label describing the saved value on the same screen alone cannot establish persistence. For an exclusive assignment, including an item belonging to its own entry, try displaying every item on every entry. Require proof against incorrect additional attachments. Do not infer exclusivity from mere inclusion. When a test relies on transient private data in addition to the required outcome, ask what would happen if that temporary copy were simply discarded. Block a demand to retain it without a contract, even when carried over from an earlier draft. Distinguish test instrumentation. An instrumented input in the proof plan can establish independence from that input. Credit it when it actually measures all access. Do not infer a user-facing feature from the test fixture. Bind every promised result to its required observation time. When several facts must hold after a later action, independently try losing each one at that point while every other fact stays correct. Reading one field after reopening proves nothing about another field observed only earlier. A continuing entitlement or other preserved state must survive the specified reload even when a confirmation screen says it is intact. Do not invent later actions without a promise. Check the observation boundary for every role separately. When a rule specifies exactly what a person sees on a page, try leaving the main field correct and putting a conflicting second value elsewhere on that same page. Report it if allowed by every check. If the promise explicitly applies only to a named field, stay within that field. Mere inclusion allows additional content. When one action must change a value and the next action must leave it alone, could the second action make the missing change itself? If the contract requires the transition before that action, verify the actual value at that point as well as afterward. A later observation alone cannot distinguish a late change. Credit equivalent independent proof, and do not demand extra intermediate state when only the eventual outcome is specified. In a named test, a direct assertion of the expected single result (assert X) means equality unless the text allows additional results. Do not read equality as mere containment. This does not prove separately required field separation, exclusive attachments or page-wide absence. Check for accidental agreement between the real input and a shortcut. For selection from multiple entries, expand the Given with each row. If the chosen placeholder always occurs first (or always last), a fixture in that order can pass by always using the same position. Block this even when the selected names vary unless another test separates position from choice. A fixed list tested with different selections does so. For a removed ceiling, try a constant fallback or clamping at the first value above the old ceiling. Among examples beyond the old ceiling, if the correct outputs can vary but all tested outputs are the same, identify the missed wrong result. Credit distinguishing checks anywhere. Never require variation where the rule gives one constant result. Credit an ordinary independent reload as an observation of storage. Do not presume that reading the data repairs it. A separately specified business action such as validating, quoting or exporting is different and can conceal a late update.

Report each material gap with its accepted source, a concrete wrong implementation that passes every applicable check, and the result the owner would get. Inspect all Rules even if you find one gap early. Skip equivalent permutations, arbitrary fixture-specific exceptions, extra product obligations and preferred implementations. This assignment does not grade formatting or tracker mechanics.

## Reviewer result contract

Use three self-contained tiers: **Must Fix** for correctness or structural
defects, **Should Strengthen** for clarity or specificity gaps, and **Looks Good**
for specific acknowledgements (never padding). Map them to `error`, `warning`,
and `info`, respectively. An `error` requires `request_changes`; `approve` is
valid only when there are no `error` findings. Return findings through the typed
result contract.

<!-- SAFEWORD:SCENARIO_RUBRIC_END -->
