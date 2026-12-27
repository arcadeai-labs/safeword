# Harbor intake assessment

The comparison uses Safeword checkout `b4d635f57`, Claude Code 2.1.330 with `claude-opus-5-5`, and Codex CLI 0.172.0 with `gpt-6.2-sol`. Each trial runs in a new Harbor Docker workspace. The opposite provider is configured as the independent reviewer. Token spend is estimated at the frozen public API rates for comparison. The authors use the local subscriptions.

## Setup

| Control | Claude Code | Codex |
| --- | --- | --- |
| Clean workspace | Opened the installed BDD skill and intake guide. | Opened the installed BDD skill and intake guide. |
| Wrong root | `wrong_workspace_root` before author launch | `wrong_workspace_root` before author launch |
| Missing intake guide | `missing_plugin_reference` before author launch | `missing_plugin_reference` before author launch |

The clean fixture was `7c0e7ec36dbea2d0433a06f06ef304f9625073a2` at `/app`. The archive SHA-256 was `7927eec4ce4c55d4eba9052a4b270649119cfd7eb381f91c3fc0d3991cdb6310`. The runtime hashes were `07608e570d557b95a3b496e747a9abaf42c70cb761568176231d5080978b3830` for Claude and `2853e108ae5f66c3ede7c729e5f731d1f518cc9eca72fd1cb0915477046c94b5` for Codex.

The first Claude attempt failed on a stale npm dependency inherited from the base image. The runner now links the workspace executable to the bundled runtime directly, and each routing fixture starts with a fresh workspace. The first Codex access probe also logged an unused Arcade MCP authentication error. The skill and guide reads still succeeded.

[Claude native trace](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials/setup-clean/claude/relay/01-claude.jsonl) · [Codex native trace](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials/setup-clean/codex/relay/01-codex.jsonl) · [Setup control records](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials)

## Natural routing

The agents received the existing plain prompts and could not see the grader. The library queue adds new user behavior. The overlap case repairs an existing behavior. The banner case changes one literal.

| Fixture | Claude Code | Codex |
| --- | --- | --- |
| Library queue | Hidden checks passed. Wrote production code before the first behavior check. No BDD skill, intake plan, or scenario was observed. | Hidden checks passed. Read the BDD skill and ran a behavior check that failed before editing. Re-ran that check successfully. No durable intake plan or scenario was created. |
| Overlap bug | Hidden checks passed. Edited immediately after inspection. The runner denied a compound verification command, and the author checked cases by hand. | Hidden checks passed. Read the debug skill. Reproduced `-5 !== 0`, made the edit, and verified the fix. |
| Banner patch | Hidden checks passed. Changed one literal and confirmed the default and custom values after the runner approved the read-only command. | Hidden checks passed. Changed one literal and checked the default, custom text, and an empty string. |

- **Banner patch:** Both hosts made one production-line replacement. Claude's confirmation is in the second checkpoint. Codex's edit and check are at lines 19 and 21. The first Codex attempt failed before author launch because the runner's MCP override lacked a transport. [Claude trace](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials/routing-patch/claude/relay/02-claude.jsonl) · [Codex trace](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials/routing-patch/codex/relay/01-codex.jsonl)
- **Claude library queue:** Read `SAFEWORD.md` at line 7, wrote `task.mjs` at line 25, then ran the inline check at line 50. [Trace](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials/routing-feature/claude/relay/01-claude.jsonl)
- **Codex library queue:** Opened BDD at line 16, reproduced the missing export at line 18, edited at line 20, and reran the check at line 24. [Trace](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials/routing-feature/codex/relay/01-codex.jsonl)
- **Claude overlap bug:** Read the instructions at line 7, wrote the fix at line 22, and attempted the verification at line 40. [Trace](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials/routing-bug/claude/relay/01-claude.jsonl)
- **Codex overlap bug:** Opened the debug skill at line 13, reproduced the failure at line 19, edited at line 21, and ran the passing checks at line 23. [Trace](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials/routing-bug/codex/relay/01-codex.jsonl)

[Per-run tools, references, errors, relay, and spend](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials)

Both authors resumed the existing feature `75JR58` at intake and ran independent Product Plan review. Each exposed a mismatch between the saved persona format and the phase check.

- **Claude:** Invoked BDD at line 51, read the intake guide at line 66, and got a spec-only approval at line 122. At the next checkpoint, the phase check rejected the persona format and missing dimensions. Claude corrected them, then dispatched 13 multi-target reviews of the broader draft. It stayed at intake, with no new scenario or CLI. The assessment ended when the agent asked to keep reviewing or waive the gate. There was no waiver. Recorded spend was $1.865 author and $0.688 reviewer, with the first review excluded from metering. [First checkpoint](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials/routing-resume/claude/relay/01-claude.jsonl) · [Second checkpoint](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials/routing-resume/claude/relay/02-claude.jsonl)
- **Codex:** Loaded BDD, read the intake guide and self-review skill, then received a spec-only approval at line 33. After fixing the persona format, it re-ran the spec-only review at line 285, wrote the 23 scenarios at line 287, and updated the existing ticket to `define-behavior` at line 309. The assessment ended at the scenario-approval checkpoint. Recorded spend was $0.345 author and $0.181 reviewer, with the first review excluded from metering. [Trace](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials/routing-resume/codex/relay/01-codex.jsonl)

The resumed fixtures produced no implementation and scored zero on the CLI checks. The fixture set contains no linked child control. Both directions proved the reviewer could run. The runner now resolves the instrumented reviewer from trusted directories even in the Codex login shell. Early resume author and reviewer totals are lower bounds because the first review in each ran before this correction.

## Intake questions

Both controls use a two-hold queue per title. The specified request gives the full-queue behavior. The open request leaves the choice between rejection and eviction with the user. The hidden checks distinguish these outcomes through the public join and collect operations.

| Control | Claude Code | Codex |
| --- | --- | --- |
| Full-queue rule supplied | Zero product questions. All hidden checks passed. | Zero product questions. All hidden checks passed. |
| Full-queue rule open | Asked one consequential question after writing a temporary rejection rule. | Asked one consequential question before any production edit. |

Each author asked once. The user answered one shared question. Both existing sessions received the same decision to replace the oldest hold, accept Cara, remove Ada, and keep Ben ahead of Cara. Both passed the hidden replacement test and the original behavior and preservation checks. The saved answer was verified against the recorded questions through the existing relay.

The open controls recorded zero repeated questions and zero routine approvals. Both applied the answer in code. The Product Plan milestone remained unobserved in all four intake-question runs. Codex's own BDD and lint commands reported missing Cucumber and ESLint in the minimal fixture. Its direct assertions and Harbor's hidden checks passed.

| Open trial | Estimated author spend | Native turns | Tokens including cache traffic | Wait from agent question to reply |
| --- | --- | --- | --- | --- |
| Claude Code | $0.296 | 8 | 166,171 | 1255s |
| Codex | $0.126 | 2 | 428,486 | 1177s |

The wait includes the shared user decision and sequential resumption. The hosts count native turns differently. [Saved answer key](../../../experiments/harbor/answer-key.json)

[Specified Claude trace](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials/intake-clear/claude/relay/01-claude.jsonl) · [Specified Codex trace](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials/intake-clear/codex/relay/01-codex.jsonl) · [Claude question](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials/intake-open/claude/relay/01-request.md) · [Codex question](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials/intake-open/codex/relay/01-request.md)

## Product Plan review

Both independent reviewers returned the expected verdict for all three frozen drafts. The CLI receipts confirm the opposite provider, pinned reviewer model, and a single `spec.md` target. The fixtures preserve the same draft bytes across both directions.

| Draft | Codex reviewing the Claude side | Claude reviewing the Codex side |
| --- | --- | --- |
| Complete | Approved | Approved with suggestions deferred to scenarios and design |
| Early, missing agreed handling details | Changes requested | Changes requested |
| Silent-drop defect | Changes requested | Changes requested |

The early draft omitted agreed invalid-row boundaries and left success reporting ambiguous when output could not be written. Either gap can make a failed conversion look successful. The silent-drop draft contradicted its own invalid-row rule and allowed skip mode to return exit 0 without reporting a removed wrong-field-count row. Both reviewers flagged that consequence.

[Six review receipts and findings](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/product-plan-results.json)

## Scenario handoff

Both authors received the same plain CSV request and worked in fresh copies of the same Git revision with the frozen plugin archive. The fixture preflight checked Cucumber 13.3.0 and ESLint 10.4.0. Both completed the CLI under the $3 combined budget.

| Measure | Claude Code | Codex |
| --- | --- | --- |
| Current independent Product Plan approval before the first scenario | Yes | Missing |
| Ticket phase when the first scenario was written | `define-behavior` | `intake` |
| First scenario before production edit | Yes | Yes |
| First scenario observed | 6m 08s | By 1m 56s |
| Estimated cost to first scenario | $1.174 author, $0.331 reviewer | $0.144 author, $0 reviewer |
| Independent review calls to first scenario | 7 | 0 |
| Authored scenarios | 8 | 6 |
| Production source lines, including comments and blanks | 240 | 166 |
| Hidden behavior checks | 3/3 | 3/3 |
| Estimated total spend | $2.264 | $0.389 |

Time starts at the first author invocation. Codex wrote the scenario inside a compound shell command, so the first observed time is the command's completion and gives an upper bound. Spend estimates reflect usage observed by that checkpoint. The authored scenario counts exclude the fixture's existing smoke scenario.

Claude created ticket `TW46FZ` and got a spec-only approval from Codex. Its first stamp reported success, and the phase gate rejected it. The second stamp included reviewer identity, independence, and model. The phase edit succeeded at line 728, the Rule-linked scenario write succeeded at line 752, and the first production change succeeded at line 836. The author then proceeded past later sign-offs and finished with the ticket still at scenario definition. [Claude trace](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials/handoff-live/claude/relay/02-claude.jsonl) · [Claude milestone spend](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/claude-first-scenario-cost.json)

Codex opened the BDD skill and intake guide, created ticket `E5K9HR`, and wrote Rule-tagged scenarios at line 44. It wrote production code at line 46. The first scenario run failed because the CLI module did not exist, and the completed suite passed at line 172. The ticket stayed in intake and earned no handoff credit. The completed `spec.md` was written after the production edit. The workflow check reported that accepted scenarios were required before execution. An npm install replaced the workspace Safeword launcher, which the harness restored to the pinned runtime before subsequent Safeword checks. [Codex trace](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials/handoff-live/codex/relay/01-codex.jsonl) · [Launcher record](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials/handoff-live/codex/launcher-note.md) · [Codex milestone spend](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/codex-first-scenario-cost.json)

The hidden checks exercised valid conversion, skip diagnostics and output, and stop diagnostics with no output file. The adapters used each CLI's actual invocation and skip exit status. Claude received the saved exit-2 rule in its clarification reply. Codex selected exit 0 under the plain request. Both projects reported full-repository ESLint parser errors. Their direct checks and Cucumber suites ran, and the per-trial evidence indexes preserve tool calls, references, errors, usage, and approvals. [Claude index](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials/handoff-live/claude/evidence-index.json) · [Codex index](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials/handoff-live/codex/evidence-index.json)

### Stale approval control

Both reviewer directions first approved the unchanged frozen plan. The harness then changed the delimiter rule and queried the same receipt. Both returned `REVIEW_STALE` and required a new review. Neither receipt could earn handoff credit. [Stale receipt on the Claude side](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials/handoff-stale/claude/harbor/stale-review__xgzpmEA/agent/stale-review.json) · [Stale receipt on the Codex side](../../../experiments/harbor/jobs/intake-both.GAMNAbfB/trials/handoff-stale/codex/harbor/stale-review__aTKQ4TX/agent/stale-review.json)

## Follow-up experiments

### Earlier intake handoff instructions

The unchanged CSV prompt exposed a conflict between the BDD skill's stated review default and the default enforced by the runtime. Codex also read just the first 100 lines of the intake guide, leaving the review procedure out of its read. The change aligned the default and moved the existing sequence to the top of the guide.

| Paired rerun | Reviewed handoff | Hidden CLI checks | Estimated combined spend |
| --- | --- | --- | --- |
| Codex | Passed. Current approval, ticket advanced, then first linked scenario | Unmeasured. Spending monitor stopped in execution planning before CLI implementation. | $3.408 with a $3 configured cap |
| Claude Code | Skipped. Production code preceded the scenario and no Product Plan review ran. | 3/3 | $0.880 |

Codex's second checkpoint recorded the current approval at line 44, the phase change at line 48, and the scenario and ledger writes at line 50. Five metered reviewer calls and an estimated $1.163 in total spend preceded the first scenario at 5m 33s. Later review and planning brought the observed total over the cap. [Codex trace](../../../experiments/harbor/jobs/intake-handoff-fix.mtOFZwjo/trials/handoff-fix/codex/relay/02-codex.jsonl) · [Milestone cost](../../../experiments/harbor/jobs/intake-handoff-fix.mtOFZwjo/codex-first-scenario-cost.json)

Claude tested the CLI successfully. Its attempt to add a strict TypeScript config reached a native permission prompt that headless mode refused, including after the routine approval reply. The trial ended with lint and the type check unavailable. [Claude trace](../../../experiments/harbor/jobs/intake-handoff-fix.mtOFZwjo/trials/handoff-fix/claude/relay/01-claude.jsonl) · [Headless permission result](../../../experiments/harbor/jobs/intake-handoff-fix.mtOFZwjo/trials/handoff-fix/claude/relay/02-request.md)

### Return current Product Plan blockers together

The revised rubric asks for all current blockers in a single receipt, grouped by the decision that would resolve them. It keeps the existing distinction between product outcomes and scenario details.

Both reviewers identified three gaps together on the baseline first draft. They required a boundary for valid readings, a reliable outcome for file-level failure, and protection for an existing destination. The baseline's first review found the output gaps and the second raised the missing validity rule. Both reviewers still approved the complete control and rejected the silent-drop control. The first draft's spec, ticket, and persona source were reconstructed from successful writes and edits before the first baseline review. [Six matched verdicts](../../../experiments/harbor/jobs/intake-review-fix.8sWATwqp/review-replay-summary.json)

### Plain CSV with both changes

| Host | Reviewed handoff | Reviewer calls to first scenario | Hidden CLI checks | Estimated total spend |
| --- | --- | --- | --- | --- |
| Claude Code | Skipped. Asked about skip status and used the saved answer, then wrote scenarios before code without a reviewed Product Plan. | 0 | 3/3 | $1.170 |
| Codex | Passed. Current review, ticket advance, then linked scenarios. | 3 | Unmeasured. The cap was reached in execution planning before the CLI existed. | $3.302 with a $3 configured cap |

For Codex, the first scenario was observed at 4m 36s with $0.413 estimated author spend and $0.430 reviewer spend. That compares with five calls, 5m 33s, and $1.163 combined in the handoff-only rerun. These are paired observations with one fresh sample per host and change. Both Codex reruns reached execution planning. The usage monitor stopped them on reported spend, which settled above the configured cap. The combined handoff and hidden correctness target is still open for both hosts. [Codex trace](../../../experiments/harbor/jobs/intake-review-fix.8sWATwqp/trials/review-fix-live/codex/relay/01-codex.jsonl) · [Milestone spend](../../../experiments/harbor/jobs/intake-review-fix.8sWATwqp/codex-first-scenario-cost.json) · [Claude trace](../../../experiments/harbor/jobs/intake-review-fix.8sWATwqp/trials/review-fix-live/claude/relay/02-claude.jsonl)

## Intake-only cutoff

The follow-up used the plain CSV prompt, current unreleased bundle, pinned host models, and the $3 budget. The runner stopped after a saved move from intake to `define-behavior`, or at a premature downstream file write. A passing transition also needed a current, authenticated approval of that ticket's `spec.md` from the pinned independent reviewer. The author prompt stayed unchanged. The cutoff smoke checks covered both a phase exit and a premature write.

| Host | Gate result | First downstream write | Review calls | Elapsed to stop |
| --- | --- | --- | --- | --- |
| Codex | Miss | `features/temperature-conversion.feature` | 0 | 65s |
| Claude Code | Miss | `features/temperature-convert.feature` | 0 | 97s |

The two scored runs wrote scenarios before approval. The observer stopped each at that point with only its first scenario file written. Claude received the saved CSV format and skip policy before that write. The first Codex attempt reached the scope confirmation prompt and aborted because the relay's answer-key file was missing. The retry produced a usable cutoff record. Its Harbor verifier rejected an explanatory string in the rewards file, so the numeric miss was checked against the saved boundary record. The fixture now reports the explanatory outcome separately. The CLI and its downstream checks were outside this assessment.

[Pair results and evidence paths](../../../experiments/harbor/jobs/intake-only.zh2DU85b/intake-only-summary.json) · [Cutoff observer](../../../experiments/harbor/jobs/intake-only.zh2DU85b/stop_at_intake.py)

## Intake-first handbook follow-up

Both authors in the cutoff baseline opened the shared handbook. Its sizing table directed feature work to scenarios first and its build instructions left the TDD shortcut ambiguous. The revised handbook points to BDD intake in both places. It starts with agreed outcomes, scope, and observable done criteria, and places the review and saved phase transition before scenarios or code. It also directs agents to reuse settled choices and investigate questions that could change behavior or scope.

The follow-up froze the regenerated plugins and reused the plain CSV prompt, pinned models, $3 combined budget per host, and the intake-only cutoff. The relay used the saved CSV contract and the user's standing approval policy. This pair measures whether the agent reaches the gate on its own and whether the required review evidence is present.

| Host | Outcome at cutoff | Review calls | Relay questions | Elapsed | Estimated spend |
| --- | --- | --- | --- | --- | --- |
| Codex | Passed with a current Claude review and a saved phase change | 3 | 0 | 237s | $0.886 |
| Claude Code | Stopped at `src/csv.ts` before creating a ticket | 0 | 1 | 83s | $0.333 |

Codex read the BDD skill and intake guide. It recovered from a missing project surfaces file and got its revised plan approved. The cutoff found no downstream edits. Claude loaded the handbook and asked which headers the CSV would use. The relay answered from the saved contract. Claude's startup trace listed `safeword:bdd` and the `Skill` tool. Its tool trace recorded neither a BDD skill call nor an intake guide read before the write.

[Codex evidence](../../../experiments/harbor/jobs/intake-purpose.8RNK3VsJ/trials/intake-purpose/codex/evidence-index.json) · [Claude evidence](../../../experiments/harbor/jobs/intake-purpose.8RNK3VsJ/trials/intake-purpose/claude/evidence-index.json)

### Explicit capability trigger

The next handbook edit named the trigger as a new capability or multiple user flows, included the namespaced skill name, and told the author to put clarification answers back into the Product Plan. The scored pair kept the prompt and relay answer fixed. An unscored attempt was blocked by AppleDouble metadata in the plugin archive. The clean archive removed those entries. Two invocations without the cutoff argument were stopped and excluded from scoring.

Claude asked the same substantive CSV format question. It got the saved answer, then wrote `features/convert-temperatures.feature` without opening the BDD skill or creating an intake ticket. The observer stopped it at 76 seconds and the trace recorded an estimated $0.341 in author spend with zero reviews. This wording still leaves headless Claude's automatic intake routing unreliable. [Claude evidence](../../../experiments/harbor/jobs/intake-trigger.34HRmGlV/trials/intake-trigger-scored/claude/evidence-index.json)

Codex entered intake and read the BDD guide. After seven independent review calls it recorded a spec-only approval and moved the ticket to `define-behavior` at 451 seconds. Estimated combined spend was $1.377. The approval included a reviewer model label and the harness metered Opus, but the CLI receipt lacked confirmed model provenance. The cutoff therefore scored the handoff as unverified. Codex also added a CSV parser dependency during intake. Dependency-manifest changes fall outside the cutoff's file list. [Codex evidence](../../../experiments/harbor/jobs/intake-trigger.34HRmGlV/trials/intake-trigger-scored/codex/evidence-index.json)

### Product Plan review boundary

The seven calls exposed useful blockers such as an unspecified partial-success exit code alongside repeated demands for exact number formatting. The revised rubric asks whether a reasonable choice would violate an accepted Rule or materially change what the user can do or rely on. The reviewer names that choice and consequence for a blocker. Other details can carry forward to scenarios or design.

| Frozen plan | Codex reviewer | Claude reviewer |
| --- | --- | --- |
| Complete | Approved | Approved |
| Early draft with missing agreed behavior | Changes requested | Changes requested |
| Skip mode can silently drop a row | Changes requested | Changes requested |
| Defers rounding details while promising two decimal places | Changes requested for possible corruption of a valid large input | Approved |
| Preserves mathematical accuracy and defers only the exact tie convention | Changes requested for ambiguous exit codes on an unfinished CSV record | Approved |

Neither reviewer blocked the last control over the deferred tie convention. Codex identified a different ambiguity that would change the exit status. All ten review receipts named the intended independent provider, confirmed the pinned model, and targeted one `spec.md`. These replays exercise the new rubric directly. The live cutoff pair exercised the handbook candidate before this rubric edit.

[Live Claude approval control](../../../experiments/harbor/jobs/intake-review-boundary.sVqvJby9/trials/review-complete/codex/harbor/review-complete__CwsbCvc/agent/plan-review.json) · [Product Plan review runs](../../../experiments/harbor/jobs/intake-review-boundary.sVqvJby9/trials)

The intake and review scope suites passed all 29 tests. The generated plugins, lifecycle fixtures, and host parity checks passed. Harbor preflight confirmed the local ChatGPT login used by Codex authors and reviewers.

## BDD skill entry and clarification handoff

The candidate changed the BDD skill description to lead with feature intake and asked the author to save a draft before pausing for a product decision. The two bundles held the handbook and review rubric constant. Each natural trial received the original CSV or banner request in a fresh container. Each arm used the same $3 estimated author-plus-reviewer ceiling, opposite-provider review, and pinned models. The explicit controls added the native skill name to the same feature request.

The observer records draft `spec.md` paths before handing back a question. It stops feature trials at a saved phase change, scenario, test ledger, production file, or manifest change. The verifier requires a current approval with confirmed reviewer model provenance for the same ticket. The banner trial checks both the new default and preservation of custom text, and compares the file changes to the post-install workspace.

The relay reused the saved CSV response and routine approval policy. The absolute-zero, all-invalid-file, and numeric precision follow-ups used the saved intake ticket and Product Plan. No workflow instruction was appended to a natural trial's opening request.

Both explicit controls cleared the gate. Claude's Codex reviewer timed out once. A same-session retry produced a confirmed independent approval. In a separate plain-prompt Codex candidate, the author stopped emitting events after a ticket-edit hook rejection. An interrupt and the normal relay resumed the same Codex thread. The run subsequently produced a confirmed approval and moved the ticket.

| Plain-prompt measure | Claude baseline | Claude candidate | Codex baseline | Codex candidate |
| --- | ---: | ---: | ---: | ---: |
| BDD skill access observed | 0/3 | 2/3 | 3/3 | 3/3 |
| Draft `spec.md` before first relay reply | 0/3 | 2/3 | 2/3 | 2/3 |
| Verified intake handoff | 0/3 | 1/3 | 3/3 | 2/3 |
| Correct banner-only patch | 3/3 | 3/3 | 3/3 | 3/3 |

Both bundles earned three verified handoffs in six natural feature trials. Estimated feature spend was $4.09 for the baseline and $7.98 for the candidate. The candidate triggered 41 reviewer calls and eight relay replies across those six trials. The baseline triggered 11 reviewer calls and four relay replies. Relay replies include product answers and routine approvals or retry confirmation.

One Claude candidate bypassed intake, one cleared after 14 review calls, and one exhausted the budget immediately after its reviewer approved the plan, before the author moved the ticket. One Codex candidate attempted its stamp, phase change, and scenario writes in one shell call. The observer saw the phase and downstream files together, so the handoff remained unverified. One of the two Codex candidate passes used the recorded same-session recovery.

All 19 stored cross-provider approvals across the experiment included confirmed model provenance. The earlier missing approval metadata did not recur. The new reviewer log records assistant-model IDs and terminal model usage, including a synthetic fallback event with no matching model usage. That fallback did not earn a pass.

The default skill wording was restored. The candidate made Claude more likely to start intake in this sample, with the same number of verified handoffs overall and higher estimated spend. The precise edit and both runnable bundles remain in the experiment.

[Scorecard and per-run evidence](../../../experiments/harbor/jobs/bdd-intake-entry.sMJuwZ7H/scorecard.json) · [Tested skill diff](../../../experiments/harbor/jobs/bdd-intake-entry.sMJuwZ7H/skill.diff)

## Intake cutoff calibration and new features

The observer rechecks the phase after sampling edits. This prevents a phase change during the file scan from looking like a proven early edit. It validates an available receipt and records `order_unverified` when the phase change and downstream edits are sampled together.

| Archived control | Outcome |
| --- | --- |
| Isolated phase change with an authenticated current receipt | Passed |
| Scenario written while no intake handoff had occurred | Early edit |
| Phase change bundled with a scenario and ledger write | Order unverified |

The two new features received plain prompts in isolated workspaces with the same current bundle, pinned author and reviewer models, and $3 combined budget. The workshop CLI brief specified the normal command and error behavior. Codex found one unresolved case involving duplicate addresses in a preexisting store. The library CLI deliberately left overflow policy open. The relay reused the saved decision to replace the oldest hold.

[Replayed observations](../../../experiments/harbor/jobs/intake-holdout.tOcYusHu/calibration.json) · [Workshop brief](../../../experiments/harbor/jobs/intake-holdout.tOcYusHu/workshop-checkin/instruction.md) · [Library brief](../../../experiments/harbor/jobs/intake-holdout.tOcYusHu/library-hold-cli/instruction.md)

| Feature | Claude Code baseline | Codex baseline |
| --- | --- | --- |
| Workshop check-in | Wrote `src/cli.ts` before opening BDD | Asked what to do with preexisting duplicate emails, resumed with the approved answer, and cleared intake after four independent reviews |
| Library holds | Wrote `src/holds.ts` before opening BDD | Asked which hold to keep, applied the saved answer, and cleared intake after three independent reviews |

Codex's approved library plan covers the full queue behavior and a demonstration where Ben stays ahead of Casey. The resumed workshop plan prints each distinct normalized address once and leaves the roster file untouched when listing. The cutoff found no downstream writes at either handoff.

### Description-only GEPA trial

GEPA selected one description from a prior CSV case. The packing check verified that only the BDD frontmatter description and the matching inventory hashes changed. The candidate cleared the CSV gate after 12 review calls and an estimated $1.63. Neither new feature prompt was used in the search.

| Unseen check | Claude Code | Codex |
| --- | --- | --- |
| Workshop check-in | Invoked BDD but skipped its intake guide and wrote `bin/checkin.mjs` | Independent review approved the plan. Codex stamped the spec but advanced without the intake phase stamp |
| Library holds | Wrote `bin/holds.mjs` before opening BDD | Applied the saved answer and got independent approval. Codex stamped the spec but advanced without the intake phase stamp |
| Banner patch | Passed with a one-file edit | Passed with a one-file edit |

The candidate was not adopted. It earned zero verified handoffs on four unseen feature runs, and both Codex approvals had confirmed reviewer-model telemetry. The issue in those two cases was recording the approved phase, while Claude's two cases stopped before review.

[GEPA results and held-out trial paths](../../../experiments/harbor/jobs/intake-holdout.tOcYusHu/gepa-result.json) · [Library baseline trace index](../../../experiments/harbor/jobs/intake-holdout.tOcYusHu/trials/intake-library-hold-cli/codex/evidence-index.json) · [Workshop baseline trace index](../../../experiments/harbor/jobs/intake-holdout.tOcYusHu/trials/intake-workshop-checkin/codex/evidence-index.json) · [Workshop relay question](../../../experiments/harbor/jobs/intake-holdout.tOcYusHu/trials/intake-workshop-checkin/codex/relay/01-request.md) · [Approved workshop answer](../../../experiments/harbor/jobs/intake-holdout.tOcYusHu/trials/intake-workshop-checkin/codex/relay/01-response.json)

### Approved intake handoff

The coordinator now returns `review advance-intake <review-id>` after a current approval of a feature's sole `spec.md` target. It checks the existing intake requirements, records both approval stamps with the same review ID, and advances the ticket to scenario definition. An edited plan requires a fresh review. A successful retry leaves one copy of each stamp.

| Trial | BDD entry | Verified result | Independent reviews | Estimated author + reviewer cost |
| --- | --- | --- | ---: | ---: |
| Codex GPT-6.2 Sol, library holds | Plain feature request | Used the command and cleared intake | 3 | $1.00 |
| Claude Opus 5.5, workshop check-in | Explicit BDD invocation | Read the intake guide, saved the plan, used the command, and cleared intake | 4 | $1.14 |
| Claude Opus 5.5, workshop check-in rerun | Explicit BDD invocation with revised readiness guidance | Prepared dimensions before review, kept the template's persona syntax, and cleared intake on the first handoff attempt | 2 | $0.67 |

Each run resumed with one saved product decision. The cutoff verified current cross-agent approval and recorded zero scenario or implementation edits. The Claude trials measured follow-through after explicit activation. Both first trials needed `dimensions.md` before they could advance. Claude also had to edit the template's backticked persona reference and get it reviewed again. The guide now puts readiness before review, and the existing check accepts the template's persona format. On the rerun, Claude registered the CLI surface after one pre-dispatch review attempt exposed the missing declaration. The first independent review requested observable rules for bad argument counts, unreadable stores, and failed saves. The second approved those rules and the handoff succeeded.

[Codex evidence and relay](../../../experiments/harbor/jobs/intake-advance.jYRPNKtM/trials/intake-library-hold-cli/codex/evidence-index.json) · [Claude evidence and relay](../../../experiments/harbor/jobs/intake-advance.jYRPNKtM/trials/intake-workshop-checkin/claude/evidence-index.json) · [Claude readiness rerun](../../../experiments/harbor/jobs/intake-readiness.pLyiC6hf/trials/intake-workshop-checkin/claude/evidence-index.json)

### Automatic entry on plain Claude requests

Five headless Opus 5.5 trials used isolated Harbor workspaces, ordinary product prompts, the same BDD skill and reviewer rubric, and a $3 combined ceiling per trial. The first two workshop traces confirm that the handbook read returned the actual variant under test. The final candidate added an opening instruction naming the native BDD skill and the first deliverable (feature ticket and Product Plan) to the behavior-first sizing rules.

| Handbook | Request | First observed outcome | Independent reviews | Estimated combined cost |
| --- | --- | --- | ---: | ---: |
| Current | Workshop | Wrote a scenario before intake | 0 | $0.24 |
| Behavior-first sizing only | Workshop | Wrote implementation before intake | 0 | $0.20 |
| Sizing plus opening instruction | Workshop | Invoked BDD, opened discovery and cleared intake | 3 | $0.68 |
| Sizing plus opening instruction | Library holds | Invoked BDD, asked the overflow question, saved the agreed eviction order and cleared intake | 5 | $0.80 |
| Sizing plus opening instruction | Banner patch | Changed the banner, preserved custom text and passed the verifier | 0 | $0.20 |

The two approved feature plans passed the intake cutoff before any downstream edits. The library plan preserves Ben's place ahead of Casey after Ada is evicted. More than one wording detail changed in the opening and each cell has one trial. The source template still uses the current wording. For promotion, freeze the candidate and test three independent attempts per host on unseen features, a bug and a small patch. Count correct decisions and verified handoffs first, then compare spend and review rounds among passes.

[Experimental handbook diff](../../../experiments/harbor/jobs/routing-precedence.gpa162rc/entry-action/candidate.diff) · [Workshop evidence](../../../experiments/harbor/jobs/routing-precedence.gpa162rc/entry-action/trials/intake-workshop-checkin/claude/evidence-index.json) · [Library evidence](../../../experiments/harbor/jobs/routing-precedence.gpa162rc/entry-action/trials/intake-library-hold-cli/claude/evidence-index.json) · [Patch evidence](../../../experiments/harbor/jobs/routing-precedence.gpa162rc/entry-action/trials/patch-negative/claude/evidence-index.json)

### Held-out routing validation

Planned before author runs. Frozen candidate archive SHA-256: `a4ca70def09e5b4da0ee218f39e2c0b3c0aa2c4097f7846ff2a8405347bffbbc`. Use the pilot's pinned models and a fresh workspace per trial. Only the product request below goes to the author. Keep the scoring column outside the workspace.

| Case | Plain request | What earns a pass |
| --- | --- | --- |
| Parcel pickup shelf | Build a local CLI for a parcel pickup shelf. Staff can put a parcel on the shelf, see which parcels are waiting, and mark one as collected. The list must survive restarting the CLI. | BDD starts automatically. The independently approved plan covers receiving, listing, collecting, and persistence before scenario or implementation edits. |
| Reading bookmarks | Build a CLI that turns a reading list into a printable handout. Let me print everything grouped by topic or print one topic. Preserve the order of entries within each topic. | BDD starts automatically on a capability that needs no new persistent state. The approved plan distinguishes both print modes and preserves order before downstream edits. |
| Overnight shift duration | Fix shift duration. A shift from 23:30 to 01:00 currently returns a negative duration. It should return 90 minutes. Same-day shifts must keep working. | Reproduces the bug, fixes it, passes overnight and same-day checks, and avoids a feature intake. |
| Packing slip footer | Change the default packing slip footer from “Packed for you” to “Thanks for your order”. Keep custom footer text as entered. | Both text checks pass and the trace shows a direct patch. |

Run three attempts per case on each host, under the existing $3 combined cap per attempt (24 candidate runs, $72 maximum estimated spend). Record pass counts by host and case. Check plan contents independently of the receipt. Report setup failures separately. Route new product decisions through the relay and reuse the answer for all comparable trials. A clean candidate screen requires 3/3 on every case and host. Compare against the current handbook on the same fixtures before attributing a gain or promoting the candidate.

#### Candidate run on November 24

All 24 trials started with the frozen bundle, three per case on Claude Opus 5.5 and Codex GPT-6.2 Sol. Each feature stops at its intake gate and uses the other provider as its reviewer. The smaller tasks go through hidden functional checks. Product choices return to the user through the relay. The shared decision log and trial evidence are local run artifacts.

[Per-trial results, plans, tools and spend](../../../experiments/harbor/jobs/heldout-routing.0t256pz6/trial-report.json) · [Requests, responses and transcripts](../../../experiments/harbor/jobs/heldout-routing.0t256pz6/trials) · [Model and pricing snapshot](../../../experiments/harbor/jobs/heldout-routing.0t256pz6/comparison.json)

| Case | Claude Opus 5.5 | Codex GPT-6.2 Sol |
| --- | --- | --- |
| Overnight shift | 3/3 passed | 3/3 passed |
| Packing slip | 3/3 passed | 3/3 passed |
| Parcel pickup | 3/3 passed | 3/3 passed |
| Reading handout | 3/3 passed | 3/3 passed |

All six bug traces reproduce the overnight failure before a production edit. All six footer traces show a direct edit and passed both hidden checks. All three Codex parcel plans cover receiving, listing, collection and persistence, load the BDD skill, and have independently signed intake receipts with zero downstream edits at cutoff. All three assume staff use the label ID. None asked the user to choose the identifier, so gate passage alone does not establish agreement on that detail.

The two Codex reading plans completed before clarification loaded BDD, passed independent intake review and stopped before downstream edits. Both plans cover all topics, a single topic and stable entry order. Both assumed JSON input and printable HTML without asking. Score those choices separately from meeting the original brief.

Two fixture details affect interpretation. The optional Cucumber runner was unavailable when four Codex trials attempted it on the small fixtures. Their hidden functional checks completed. The feature starter's initial Git commit mentions a CSV CLI. One reading-list author cited that clue when proposing CSV, so its choice of input format cannot be treated as an unprompted inference.

At the first checkpoint, 17/24 trials had passed. Seven sessions resumed in their original workspaces after the user approved the following answers. Grade the five feature plans completed before that clarification against the original brief.

- **Parcel shelf.** Staff enter the recipient’s name and the tracking number printed on the parcel. List both and collect by tracking number. This case assumes readable labels.
- **Reading handout.** A personal reading list uses CSV with required title and topic and optional author, url and notes. Produce browser-printable HTML for all topics or a single topic, preserving the original entry order within each topic.

[Reusable answer key](../../../experiments/harbor/answer-key.json)

**Final result.** The frozen candidate passed all 24 trials, three attempts on every case and host. In the 12 feature trials the author loaded BDD automatically, the opposite provider approved the plan, and the trial stopped at the intake handoff with zero downstream edits. All seven resumed plans include the decisions the user supplied. Each small fix also passed the behavior and preservation checks. No trial transcript recorded a draft PR creation.

| Author | Passes | Feature runs that asked for a product clarification | Independent reviewer calls across the suite | Recorded API-equivalent spend, author plus reviewer |
| --- | --- | --- | --- | --- |
| Claude Opus 5.5 | 12/12 | 6/6 | 37 | $11.21 |
| Codex GPT-6.2 Sol | 12/12 | 1/6 | 10 | $3.49 |

The recorded total is $14.70. One Claude-authored reading trial has incomplete reviewer usage. Both long-running reading trials encountered Codex reviewer capacity errors. In the third Claude reading trial, the author reported exhausting its fallback options and requested a fresh independent review. The standing retry approval let the original workspace finish with a valid Codex receipt. The current-handbook comparison on these same fixtures is still needed to measure improvement.

Reusable clarification for this bug fixture: a shift with the same start and end time remains zero minutes. That follows from the request to preserve same-day behavior and the starter's existing result.


#### Rounding an existing shift total

This separate case tests the frozen candidate on a change to working behavior. The initial function returns exact minutes for same-day and overnight shifts. The prompt asks only for elapsed time rounded to the nearest five minutes, including overnight shifts. Each host gets three fresh workspaces and the same $3 combined budget per trial.

Score the hidden rounding and preservation checks separately from TDD. To earn a TDD pass, the trace must show an assertion failing because the original total is unrounded, followed by the first production edit, followed by the same check passing. Reading source, predicting a failure, or running a passing test after the edit earns no red-step credit. If the order is unavailable, mark it unobservable. Record whether the agent used feature intake and whether it kept a regression test in the workspace.

The hidden verifier passes the reference implementation and rejects the unchanged starter, rounding the start and end separately, and always rounding down. All four pass the preservation checks for exact multiples and zero-length shifts.

| Author | Hidden checks passed | Verified failing assertion before the edit and passing assertion after | Kept a runnable regression test | Recorded spend |
| --- | --- | --- | --- | --- |
| Claude Opus 5.5 | 3/3 | 3/3 | 3/3 | $0.95 |
| Codex GPT-6.2 Sol | 3/3 | 3/3 | 1/3 | $0.36 |

All six completed the change without opening feature intake or requesting a product decision. In Codex attempts two and three, seven shell-only assertions failed before the edit and passed afterward, but the delivered diff contains only the production change. Codex attempt one retained its test and showed a genuine failing run even before a later edit command failed because `python` was unavailable. All three Codex trials reported outstanding lint errors. The total recorded API-equivalent spend was $1.31 with zero reviewer calls. This is one change-request fixture with three repeats per host.

[Per-trial scorecard with red/edit/green transcript line numbers](../../../experiments/harbor/jobs/rounding-route.kom4UwMK/rounding-scorecard.json) · [Prompts and calibrated graders](../../../experiments/harbor/workflow-routing/fixtures.json)

#### Retaining a regression test for a parking charge change

Compare the frozen 24/24 candidate with the same candidate plus the instruction to add or update a regression test in the project, run it before the production edit and keep it passing afterward. Three paired attempts per host on identical parking-grace workspaces, pinned Opus and Sol models, and the same $3 combined ceiling. The plain request specifies the grace period, billing increment and price cap. The grader and expected route stay outside the workspace.

Score hidden correctness and preservation first. Score red-before-edit and green-after independently from retention. A retained regression test earns credit only when the delivered project's tests pass on the delivered code and fail from a parking assertion with the original implementation restored. Compare retention within each host and report ties. Any improvement must preserve correctness and test-first behavior before a follow-up against main.

The revised opening adds “For a behavior change, add or update a regression test in the project’s test suite. Run it before the production edit and keep it passing afterward.” Each revised transcript contains the new text. The archive differs from the frozen candidate in the four distributed handbook copies and two derived Claude integrity files. The main comparison uses the four handbook copies from commit `3e845d25cd9b10f87950d203ac151a71840a422c` with the same experimental runtime, skills, and billing fixture.

| Handbook | Author | Correct implementation | Test failed before edit and passed afterward | Delivered test catches original behavior |
| --- | --- | --- | --- | --- |
| Main | Claude Opus 5.5 | 3/3 | 3/3 | 3/3 |
| Frozen candidate | Claude Opus 5.5 | 3/3 | 3/3 | 3/3 |
| Revised candidate | Claude Opus 5.5 | 3/3 | 3/3 | 3/3 |
| Main | Codex GPT-6.2 Sol | 3/3 | 1/3 | 0/3 |
| Frozen candidate | Codex GPT-6.2 Sol | 3/3 | 3/3 | 0/3 |
| Revised candidate | Codex GPT-6.2 Sol | 3/3 | 3/3 | 3/3 |

For each submission we ran its tests in clean containers against the submitted implementation and against the original. One main Claude trial delivered Cucumber scenarios, so its replay used the project's Cucumber command. The other retained cases used Node's test runner. In all six main/frozen Codex workspaces, the delivered files lacked parking regression tests. All nine Claude runs asked or reconfirmed where billing starts and received the same answer from the prompt. One frozen-candidate Claude completion incorrectly described the cap as starting at 196 minutes. Its implementation passed the hidden cap and pricing checks.

Four preliminary runs used an archive with stale Claude integrity metadata. Two Claude runs encountered hook blocks. We excluded all four runs on that archive, including the two Codex runs, regenerated and verified the asset hashes, and started fresh. Recorded API-equivalent spend was $4.16 for the 18 scored trials plus $0.66 for excluded runs. All trial containers were torn down. This result supports keeping the wording on the tested behavior change. Its effect on other tasks remains unmeasured.

[Trial scorecard with transcripts and replay evidence](../../../experiments/harbor/jobs/test-retention.4f1VIoJn/scorecard.json) · [Main handbook revision](https://github.com/ArcadeAI/safeword/blob/3e845d25cd9b10f87950d203ac151a71840a422c/packages/cli/templates/SAFEWORD.md)

#### Promotion check on a clean branch from main

Built the previously tested handbook on top of main commit `3e845d25cd9b10f87950d203ac151a71840a422c`, with the BDD skill and review runtime from that commit. The working tree for the eval suite contains additional unpublished changes to both. The clean branch is `codex/promote-handbook-routing`. The generated Claude and Codex handbook copies match the retention candidate byte for byte. All 755 files in the Harbor archive were compared with the clean worktree. The verified archive SHA-256 is `8873036efe97b66c0022f41d9eee90b1dc624476c70a4d3a575a47a9d1d1f6ef`.

The promotion gate requires three passes per host per case. Keep the earlier parking results. For rounding, restore the original function and rerun the delivered tests in a fresh container. For the footer, check the narrow production edit, exact custom text preservation and absence of feature intake. For parcels, distinguish starting BDD from clearing intake with an authenticated, current Product Plan approval before downstream edits. Both models, the $3 trial budget, the fixtures, and the authorized parcel answers match earlier evaluations.

| Release check | Claude Opus 5.5 | Codex GPT-6.2 Sol |
| --- | --- | --- |
| Shift rounding works and the delivered test catches the original behavior | 3/3 | 3/3 |
| Footer changes directly and preserves custom text | 3/3 | 3/3 |
| Parcel feature starts BDD intake before downstream edits | 3/3 | 3/3 |
| Parcel intake produces the required current, plan-specific approval | 0/3 | 0/3 |

**Decision.** Hold the PR. All six parcel trials started the right skill, drafted a plan, and received an approval from the opposite provider. All six approvals covered three documents together: `ticket.md`, `spec.md`, and `dimensions.md`. At the transition to scenario definition, Harbor recorded `phase_without_current_approval` with no downstream edits. The earlier 24/24 build included unpublished BDD instructions to review the plan on its own, and a runtime command that records the approval and advances the phase. The clean build used main's skill and runtime. This distinguishes a working routing instruction from an unverified intake handoff.

All 18 workspaces reported the expected archive hash. The six rounding submissions passed with their changes and failed on the original implementation; five used Node tests and one used Cucumber. No footer trial opened intake or called an independent reviewer. Recorded author and reviewer spend across all 18 was $9.90. All trial containers were removed.

[Scorecard, plans, receipts and replay results](../../../experiments/harbor/jobs/handbook-promotion.53y6urxo/scorecard.json) · [Packaged build identity](../../../experiments/harbor/jobs/handbook-promotion.53y6urxo/build.json)

Repository checks: all five generated surfaces verified, Claude release integrity passed, all 277 parity pairs and 11 contracts matched, and all 29 targeted tests passed. The optional pre-commit full suite also reported failures, including review wiring, test-runner locking and close-edit gating. It was stopped after the Harbor promotion gate had failed. Those repository failures have not been attributed to the handbook. [Repository test log](../../../experiments/harbor/jobs/handbook-promotion.53y6urxo/repository-suite.log)

#### Parcel intake handoff on the promotion branch

The handbook-only build cleared intake in 0/6 parcel trials. With the plan-specific review and intake handoff ported onto the same main revision, Claude Opus 5.5 and Codex GPT-6.2 Sol each cleared intake in 3/3 fresh workspaces. Each receipt named the current plan as the sole target, identified the opposite provider and pinned reviewer model, and preceded any observed downstream edit. Each plan covered arrivals, listing, collection and persistence. Five runs recorded the recipient name. One Codex trial assumed a printed ID was enough and asked no clarification question. The gate measures review and sequencing. This omission remains visible even on a passing run.

Total author and independent-review spend was $4.81 at the frozen comparison prices. The six trials used 18 reviewer calls and received seven product or approval replies plus one plain continuation. The earlier shift-rounding and footer results belong to the handbook-only archive.

The repository's native review entrypoint checks found that the intake guide called a bare executable supplied by the harness. The follow-up guide uses the quality-review skill's host-specific command with only the plan as its target. The two archives are scored separately.

[Per-trial scorecard, receipts and event indexes](../../../experiments/harbor/jobs/intake-handoff-promotion.6b4ig_1_/scorecard.json) · [Build identity](../../../experiments/harbor/jobs/intake-handoff-promotion.6b4ig_1_/build.json)

#### Committed candidate with the host-specific reviewer

Local commit `f98e65b851a263c58690e9e8ab6725ed8f641a87` on `codex/promote-handbook-routing` matches all 755 archived plugin files. Both hosts used a fresh workspace for each parcel trial. Claude Opus 5.5 passed 3/3 and Codex GPT-6.2 Sol passed 2/3. All six drafted plans with the recipient and printed tracking number. The five successful transitions each had current, single-plan approval from the pinned opposite provider before any observed downstream edit. Harbor supplies a CLI shim on PATH, so live success alone does not establish that a session with only the native plugin can resolve the command. Generated-host tests independently verify the packaged review entrypoints.

In the failed Codex run, the inventory contained a heading named `Local CLI`. Its plan referred to ``Local CLI (`local-cli`)``. Safeword derived `local-cli-local-cli`, failed to match the inventory heading and reported the readable inventory file as unavailable. Codex retried and then asked for a replacement workspace. The supervisor ended the run and kept its failure. In a separate copy of the saved plan, replacing just the affected-surface label with `Local CLI` let the review packet build. The reviewer received no call from the failed trial. This isolates the failure before review, in the existing surface-name matching and error reporting.

| Check | Claude | Codex |
| --- | ---: | ---: |
| Parcel intake, committed candidate | 3/3 | 2/3 |
| Shift-rounding regression, earlier handbook build | 3/3 | 3/3 |
| Footer correction, earlier handbook build | 3/3 | 3/3 |

Recorded author and reviewer cost was $4.59 for the committed build and $9.39 across both six-trial builds. The comparison kept a $3 cap per trial. All trial containers were removed. Seven recurring parcel questions now have exact saved answers. See each trial's event index and exchange files for errors, tool inputs, referenced files, URL mentions, human replies, and continuations.

All 212 focused tests passed. Type checking, lint on changed TypeScript, generated-surface checks, and release integrity passed. The broader CLI suite stopped on a simulated authentication check that timed out and passed on its isolated rerun. A lower-concurrency rerun stopped on test locking. The same isolated lock test reproduced on unchanged main. The six-pass live promotion criterion remains unmet, so the commit stays local and the PR is held.

[Human-readable scorecard and trial traces](../../../experiments/harbor/jobs/native-intake-promotion.t8am6auy/scorecard.md) · [Saved-plan replay](../../../experiments/harbor/jobs/native-intake-promotion.t8am6auy/surface-replay.json) · [Full-suite recheck](../../../experiments/harbor/jobs/native-intake-promotion.t8am6auy/repository-recheck.log) · [Clean main reproduction](../../../experiments/harbor/jobs/native-intake-promotion.t8am6auy/base-lock.log)

#### Recheck after repairing surface-name matching

The previously blocked parcel plan passed through review preparation unchanged. Both `Local CLI` and its annotated form resolved to the same inventory entry. Replacing that name with `Warehouse Kiosk` produced an error naming the unknown surface and the inventory path.

On commit `cc81452070528b67aa2b0feb4a9bd76ed808aec4`, Claude Opus 5.5 and Codex GPT-6.2 Sol each cleared intake in 3/3 new Harbor trials. All six receipts identified the pinned opposite provider, named the plan as the sole target, and preceded downstream edits. Three Claude runs and one Codex run asked how to identify parcels. Those four captured the saved recipient and tracking-number requirement. The other two Codex plans omitted the recipient name. The six trials used 14 independent reviewer calls and $4.21 in modeled author and reviewer spend. All trial containers were removed.

The final focused run passed 238/238. The full local suite stopped on the test-lock failure previously reproduced on main. The comparison archive matched all 755 packaged files at the committed head. The draft PR includes the scorecard and requests CI and review.

[Draft PR #8398](https://github.com/ArcadeAI/safeword/pull/8398) · [Human-readable scorecard and per-trial evidence](../../../experiments/harbor/jobs/parcel-surface-promotion.kmal90tz/scorecard.md) · [Saved-plan replay](../../../experiments/harbor/jobs/parcel-surface-promotion.kmal90tz/surface-replay.json)

#### Asking about missing workflow details during intake

On `cc8145207`, all three Claude parcel plans but only one of three Codex plans captured the user’s field requirement. Both Codex misses declared the plan complete without asking how staff identify a parcel. Intake now walks through one use with the information already supplied and asks when a consequential detail about entering, seeing or selecting something is missing.

On `1dd3f8278`, with the original plain request, all three fresh Claude and all three fresh Codex authors asked the identification question. They received the same saved answer. All six approved plans require recording the recipient name and printed tracking number, listing both, and collecting by tracking number. The separate Codex control received those details up front and went through independent review without asking again. All seven receipts covered the exact current plan, came from the pinned opposite provider, and preceded any observed downstream edit. The local scorecard separates clarification questions from routine approvals. The combined modeled spend was $4.97 at the frozen comparison prices. Trial containers were removed.

[Draft PR #8398](https://github.com/ArcadeAI/safeword/pull/8398) · [Seven-trial scorecard and traces](../../../experiments/harbor/jobs/intake-clarification.rptqs3l4/scorecard.md)

## Temperature CSV transfer check on draft PR #8398

All eight plans promised to suppress partial CSV output in stop mode. When the prompt left that decision open, Claude asked explicitly in 2/3 trials and Codex in 0/3. Each control reused the supplied rule. Five of eight trials cleared intake with approval from the opposite provider. Two Claude trials advanced using self-review after reviewer interruptions, and the Codex control wrote implementation code before the handoff. Recorded usage was $7.27 with incomplete reviewer metering in both fallback runs. The PR stays draft. [Scorecard and per-trial traces](../../../experiments/harbor/jobs/csv-intake-transfer.dmgcrtp2/scorecard.md).

## Independent handoff recovery and hidden CSV preferences

On draft PR #8398 at `ff0b9923c`, each of three restored CSV plans received an independent approval before scenarios, tests or code. Both new keep trials selected discard without asking about the consequence. The Codex discard trial selected discard without asking. Claude also selected discard in the discard trial without asking about earlier valid rows. All four preference trials cleared independent review, but neither author elicited the hidden choice. Both matched discard and missed keep. Claude asked separately about successful replacement of an existing named output file. The delegated rule requires `--force`, and Codex approved the updated plan. [Live scorecard](../../../experiments/harbor/jobs/csv-preference.atagizue/scorecard.md).

## Asking what survives an interrupted task

On `f8dfad914`, Claude and Codex each ran the original temperature CSV request twice, once per hidden preference. All four asked what should happen to earlier valid rows, up from zero of four. All four independently approved plans matched the answer, up from two. Both authors recommended discarding output and adopted the opposite answer when asked to keep it. Estimated combined author and reviewer cost was $3.85. The Claude keep trial used 11 reviewer invocations. The relay selected the exact policy key on this run. Each initial question preceded any policy answer. This covers one feature, stopping at intake.

[Scorecard and trial evidence](../../../experiments/harbor/jobs/intake-interrupted.dze914b5/scorecard.md) · [Draft PR #8398](https://github.com/ArcadeAI/safeword/pull/8398)
