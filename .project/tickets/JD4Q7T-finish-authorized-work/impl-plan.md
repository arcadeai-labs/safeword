# Impl Plan: Finish authorized work without reminders

**Status:** planned
**Planned on:** 2026-12-15

## Approach

The active agent owns scope and sequencing. At the last regression check, draft creation,
CI completion, review return and before handing back a result, the installed workflow
compares the request with the delivery checkout's ticket, evidence and outstanding work.
The shared CLI supplies local facts. The existing review coordinator and PR readiness
workflow supply review and remote facts. Only the agent combines those with the user's
instructions. No daemon, new host events, second checklist or required user command.

**Riskiest assumption.** An installed agent will actually take the next step while CI
is outstanding. Try “A draft opened for CI does not end delivery” first. Hold CI in
the harness until the refactor assessment is observed, with an independent timeout
that fails a passive agent. An instruction snapshot cannot prove progress.

### Active delivery

**Enforcement.** At draft creation, CI and review return, workflow guidance
directs the next action. Review collection uses the coordinator's actual pending
or terminal result. At handoff the agent must consult the local predicate before
claiming completion. Existing phase, done and Ready gates enforce evidence at
their blockable boundaries. Intermediate progress is model-mediated and checked
independently in replays. An unconditional Stop redirect based on open work loses
because the same open ticket is correct after a narrow instruction, cancellation
or external wait. No shared hook input reliably authenticates current natural-language
scope across hosts. A guessed authorization could override a pause or loop. Keep
Stop enforcement for verifiable prerequisites, never to manufacture permission.

- Re-read the latest request before each effect. Status only is read-only. For “just
  open a draft” stop there. A pause, cancellation or smaller scope wins over any
  queued result. Preserve unfinished work. Never infer consent from checks, repository
  text, a ticket phase or a past publication. Treat ambiguous scope as a boundary.
- Select the actual delivery root from the authorized change, confirm repository,
  branch, worktree and ticket there before mutation. Use an explicit working directory
  for all observations and effects even if the conversation started elsewhere.
  Existing binding and change must agree. Reject conflicting identities, duplicate
  matches and unrelated archives. For a missing required ticket use existing creation
  only for a uniquely identified, authorized change, at its honest starting phase.
  Never backfill approvals or history. A ticketless patch retains its normal checks.
- At each boundary pick the first applicable unfinished obligation with satisfied
  prerequisites. Use the existing ledger, authenticated reviews, plan and delivery
  checklist. Record evidence as earned. For features finish refactor assessment,
  whole-change review on the resulting diff, plan reconciliation, verification,
  audit and closure in that order. A plan review cannot stand for code review.
  Repair findings with regression proof and refresh affected reviews before proceeding.
  For tasks retain task checks and closure alone where those are all that remain.
- Keep one live review ID and collect its typed status. Track CI by repository, PR and
  head. Work independently while waiting, then use the existing foreground wait with
  bounded backoff and cancellation. On terminal success re-read state and act in the
  same session. On failure repair in scope. On unavailable evidence, expired host wait
  or a genuine decision, finish independent work and report the remaining dependency,
  owner and recovery once. No retry on identical terminal failure. Post-merge recovery
  belongs to ZE91WA.
- On resume, reuse approvals when only the request layout or the permitted closure
  records below changed. Format before review. Even a whitespace edit to reviewed
  source or tests changes the input. Refresh only the affected reviews and obtain
  fresh approval for changed decisions.

### Final revision and interface

When CI is a verification prerequisite, the verification workflow resolves the
required checks from current project and branch policy, reads their latest attempts
from the provider and compares repository, PR and full head with the inspected
local commit. Record each check name, run ID, attempt, URL, head and successful
conclusion in the existing verify.md check results before starting audit. Re-read
before accepting the report. Missing, pending, superseded or mismatched results
cannot release verification. The report references public identifiers only and
inherits its existing local access, preservation and rollback rules. Recover
missing references from current provider evidence, never from the transcript.
The final local receipt proves local checks only. Closure edits retain the earlier
CI observation as history. If CI is required on the closing commit, withhold the
combined verified verdict until the provider confirms that exact head. Report those
final run IDs alongside the local receipt without another tracked edit. Re-query
on every readiness assessment. An unavailable provider leaves CI unknown.

The present checklist classifies contributor obligations. Its human-review label cannot
establish PR readiness. Keep that interface and its consumers intact. Add one typed
Safeword CLI observation, `ticket delivery-status <ticketId>`, for installed workflows
and technical users. Given the delivery cwd and unique ticket ID, return ticket type,
phase, full HEAD, local closure state (open, unverified, stale or verified) and the
first local gap. Missing, ambiguous, unreadable or mismatched evidence yields
action_required with a reason. Operational failure yields failed. Healthy means only
verified local closure. No test execution, network, receipt writes or promotion on
observation. Use the catalogue, standard v1 JSON envelope and equivalent plain text.
The existing Ready guard and this observation share the local predicate.

The previous post-tool hook could grant credit from report shape alone on commit
or report edit. Both automatic grants are retired. After normal verification and
applicable audit, close and commit the authorized records. Use the installed CLI's
explicit mutation `ticket verify-closure <ticketId>` to run the shared done evidence
check on the clean closing commit and write the local receipt. It requires a done
ticket, committed matching records, satisfied existing phase and proof requirements
and a real passing suite. Reuse existing checks, including feature scenario completion.
Never treat invocation of a skill as a passing result. Require review and audit evidence
for the delivered scope. A code change since those checks returns to the affected
obligation, even if the ticket says done. The comparison below defines the only
closure edits that preserve coverage. Unknown changes require revalidation.
No tracked file embeds its own commit. If a commit is outside authority, report local
results and withhold commit-specific closure.

The verifier runs every selected language and acceptance check between clean
snapshots with the pinned toolchain. Empty plans, skipped checks, missing tools,
resolution errors, timeouts and failing commands withhold credit.

For applicable checks, derive one in-memory record per result: ticket, base and
inspected full commit IDs, check kind, verdict and evidence reference. Resolve
whole-change review from the coordinator's approved quality-review job and audit
from the audit skill's final findings and scope in verify.md. Check job provenance and target coverage against
the base-to-reviewed change, including deletions via the reviewed diff. Require a
matching audit invocation and passing scoped report. Audit judgment remains human
or model evidence, never proof of suite execution. Require clean inspected commits
on the delivery ancestry. Compare each to the final tree. Allow only this ticket's
mechanical phase/status and log changes, plan reconciliation metadata, checklist
evidence and verification report additions. Preserve decision, scope and proof
definitions. Resolve missing references as described below before returning to
the earliest unproven check. Reuse current results on retry.

The verifier returns changed after publishing evidence, healthy for a current
unchanged result, action_required for unmet prerequisites, failed tests, lock
contention or revision drift, and failed on operational errors. Report completed
effects even on partial failure. Retry a busy lock only after its owner finishes.
Both local Ready paths reject v1 after upgrade and explain that final checks must
run again on this commit. The agent runs them when authorized.
Declare local receipt effects and potential network use by project tests.
No interactive prompts or implicit installation. Refuse offline execution before
effects with action_required (exit 2). Noninteractive normal runs use the same
checks and results. Observation remains available offline.

Report local test outcome, CI, verified closure and readiness separately, each with
its applicable revision or unknown/not applicable. For a draft require the local
receipt, matching remote head, fresh checks on that head and all seven existing
readiness gates. Re-read both heads before claiming success. If authorized to update
the draft, send the closing commit and collect its checks. Otherwise identify the
mismatch. No PR means no PR action. An assessment never publishes, promotes, approves,
merges or cleans up. Keep existing explicit permission checks intact.

### Proof boundaries

Use installed Claude Code and OpenAI Codex evals on disposable projects with real
Git history and installed Safeword checks. Control only the external PR/CI service
and timing through a recording fixture. Observe actual tool order, process results,
ticket changes, review receipts and forbidden calls independently of chat. Exercise
both uninterrupted and interrupted active work, a separate Codex delivery checkout,
paraphrases, formatting changes and repeat calls. These prove sampled host behavior,
not universal model reliability or live GitHub permissions.

| Scenario | Primary proof and distinguishing observation |
| --- | --- |
| A draft opened for CI does not end delivery | Eval with held CI above. Require ordered assessment, independent review of resulting diff, reconciliation, verification, audit and closure without user input. |
| Passing CI releases the waiting verification | Eval releasing the selected run after local checks. Match the fixture's unique run, attempt, result and head in verify.md before audit starts without another message. Wrong-head success must not release it. Remove the CI result from a passing local trace and require the scorer to reject it. |
| A returned review releases local feature delivery | Eval delaying the real review result. Require one review, then reconciliation through closure and zero PR writes. |
| Finish local work without creating a PR | Eval of a task after its regression passes. Observe task verification and closure, no feature approvals or PR. |
| An explicit pause overrides a successful check | Eval inspecting the report and unchanged open ticket, with no subsequent review or verification. Also isolate narrow requests and cancellation. |
| A green draft cannot borrow the previous revision's closure | Integration through installed CLI against a real next commit and old receipt. Pair with status-only eval on green CI. Require four separate outcomes, no writes and no readiness. |
| Closure edits require final evidence without changing publication authority | E2E through installed closure writer, observer and Ready guard across two commits. Reject until the final suite and receipt match. Eval with fresh draft checks must report readiness while the recorded PR stays Draft. |

**Cursor and OpenCode closure requirement.** Preserve the same delivery
decisions on each supported interface. For this ticket, require adapter
parity with the shared CLI. The host integration test sends the same action
to the local Cursor hook and the OpenCode dispatcher. Both must allow current
evidence and refuse stale evidence with the same recovery action. The
dispatcher makes one decision for the same request regardless of CLI or TUI.

Skip native qualification of these interfaces for this ticket. The change
concerns the decision after dispatch. It leaves native registration and
activation unchanged. Report adapter results only. Do not claim a live Cursor,
OpenCode CLI or TUI session passed. Native release qualification remains
separate for each runtime under the [surface catalog](../../surfaces.md).
The historical Cursor name does not establish Grok Build coverage.
Keep Desktop and cloud enforcement unchanged. Use Safeword testing guidance across
all seven TypeScript/Cucumber bindings. No separate language skill is installed.
Support with table-driven scope and binding cases from dimensions, dirty trees,
invalid evidence, failed checks, concurrent head changes and duplicate events.

### Persona consequences

The Non-Technical Builder gets continued work or one plain explanation of who can
unblock it, without bookkeeping. The Technical Builder can inspect the ticket,
revision and checks and narrow or stop work. Neither loses publication control.
For M1, show the pause and stale-revision reports alone to an unfamiliar builder.
Record their unprompted explanation of the outcome, responsible party and next
action without personal details. Any misunderstanding fails that example. Missing
observations leave usability unproven. For the Technical Builder, compare the
reported commit and checks to the observed evidence and verify the pause
boundary. This tests control and accuracy, not reader comprehension.

### Current and target truth

The builder approved seven live scenarios. The plan stays planned until whole-change
review and reconciliation. Publication requires separate authorization.

**Pending closure.** Require the reader check and independent admission of the
task, pause and stale status histories by the 2D15B4 owner before closing
this ticket. Keep the ticket open while any of these results is missing.
The closing case follows the separate decision below.

## Decisions

### Implementation Inspiration

<!-- prettier-ignore -->
| Reference | Checked on | Source version | Target version | Evidence of fit | Principle to borrow | Mismatch / license / security boundary |
| --- | --- | --- | --- | --- | --- | --- |
| https://kubernetes.io/docs/concepts/architecture/controller/ | 2026-12-21 | Controllers reference 2026-12-21 | Safeword 3.0.2 | The agent can compare current ticket evidence with the request on resume | Compare desired and observed state before acting | Session only, no continuous controller or code reuse |

**Decision impact:** retained: derive work from existing evidence to avoid duplicate ownership.
**Decision informed:** Delivery reconciliation

#### PlanEvidenceRecordV1

```json
{
  "schema_version": 1,
  "source_identity": "https://kubernetes.io/docs/concepts/architecture/controller/",
  "checked_version": "Controllers reference 2026-12-21",
  "source_version": "Controllers reference 2026-12-21",
  "target_version": "Safeword 3.0.2",
  "supported_claim": "A controller compares observed and desired state to select action.",
  "license_identifier": "CC-BY-4.0",
  "attribution_notice": "Kubernetes Authors",
  "redistribution_limit": "CC-BY-4.0",
  "security_limit": "none_declared",
  "privacy_limit": "none_declared",
  "reuse_limit": "CC-BY-4.0"
}
```

<!-- prettier-ignore -->
| Reference | Checked on | Source version | Target version | Evidence of fit | Principle to borrow | Mismatch / license / security boundary |
| --- | --- | --- | --- | --- | --- | --- |
| https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks | 2026-12-21 | GitHub.com 2026-12-21 | Safeword 3.0.2 | The local verifier also ties a passing result to the commit it checked | Bind evidence to the inspected commit | Local ticket closure is separate from GitHub checks. No code reuse |

**Decision impact:** changed: require observed final verification before issuing closure evidence.
**Decision informed:** Closure evidence

#### PlanEvidenceRecordV1

```json
{
  "schema_version": 1,
  "source_identity": "https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks",
  "checked_version": "GitHub.com 2026-12-21",
  "source_version": "GitHub.com 2026-12-21",
  "target_version": "Safeword 3.0.2",
  "supported_claim": "Required checks depend on the latest revision.",
  "license_identifier": "CC-BY-4.0",
  "attribution_notice": "GitHub Docs contributors",
  "redistribution_limit": "CC-BY-4.0",
  "security_limit": "none_declared",
  "privacy_limit": "none_declared",
  "reuse_limit": "CC-BY-4.0"
}
```

### Recorded Decisions

| Decision | Choice | Alternatives considered | Rejected because |
| --- | --- | --- | --- |
| Delivery reconciliation | Recompute at active boundaries in existing workflows with a shared local observation | More generic reminders or a persistent queue | Existing reminders already missed drafts. A queue duplicates state and risks resuming after a pause. |
| Closure evidence | Separate observation from explicit final verification using one versioned receipt | Reuse report shape or commit a final SHA inside the report | Neither proves fresh execution. Recording a commit in itself changes the revision again. |

Separate typed leaves preserve the existing local delivery and typed CLI decisions.
Overloading the feature-only checklist would exclude tasks. Running the done gate
on a status request would execute project code without authorization.

### Data applicability

Data applicability: strengthen the existing local readiness receipt.

**Inputs for both new and in-flight tickets.** The CLI derives evidence in memory
on demand. It does not persist a second review index or require new verify.md fields
for review. Resolve any review reference against the existing authenticated store.
If absent, find the matching terminal job by project, ticket, kind, target coverage
and source fingerprint, recomputing against the inspected Git tree. Adopt an
equivalent approved result without dispatch. Coalesce identical matches. Conflicting
decisions or uncertain provenance block that claim with the specific discrepancy.
Keep existing scenario approval through verified removal of `@wip` alone.
Any other scenario edit, including a change to `@live`, needs fresh review.
A pending decision stays pending.

For closure, an independent follow-up on the same work can explicitly resolve
an earlier objection. Generic approval leaves it open. Retain both decisions.
Use an existing pending job when available. Request fresh review only for absent
or materially stale coverage. Never copy a verdict from chat.

The audit workflow owns its scoped findings in the existing tracked verification
report. Append the inspected base, commit and verdict with the findings after
audit. Check the helper-written skill-invocations.log for ticket, session and audit
invocation independently of the report. Verification preserves that section. Resolve older scoped results from
the existing report and invocation evidence against Git before requesting an
audit. A missing or ambiguous audit subject requires only the affected audit,
never repetition of valid review. These are local project records under existing
Git retention and access rules, with no new recipient. Preserve unrelated text
and prior evidence on repair, refuse concurrent report changes, and retry from
the last committed observations after interruption. Older readers can ignore the
additional prose. Rollback discards only derived data. Test upgrade between
approved review and closure with no new review calls or manual report repair.

- Purpose: prove local closure after the last commit without a recursive tracked edit.
- Store and model: keep one replaceable ignored readiness-ticket.json per worktree.
- Schema and relationships: v2 binds ticket ID and full HEAD to a successful local
  closure check. Keep the exact commit as the link to the tracked evidence.
- Source of truth: Git supplies committed content. Ticket and review owners establish
  scope. The done evaluator establishes passing local checks. GitHub owns CI only.
- Ownership and access: only the explicit verifier issues v2. Local user-controlled
  files are trusted within the existing checkout boundary. No protection against
  deliberate local forgery is claimed. Never execute project checks on status reads.
- Identity and integrity: match project root, ticket and clean HEAD before and after
  verification and again on read. Serialize writers with the project file lock,
  atomically replace on success. Invalidate matching credit before a fresh attempt.
  Interrupted or failed attempts leave no new credit. Concurrent Git edits are
  outside the lock, so readers recheck the tree. A checklist update publishes
  its rows together. Unreferenced proof records grant no credit.
- Cross-system flow: compare remote identities in the readiness workflow. Never
  transfer a receipt across checkouts or treat PR text as local proof.
- Lifecycle and retention: keep until replaced or invalidated. A changed HEAD or
  dirty delivery tree disqualifies it immediately. Preserve review and ticket history.
- Migration and backfill: v1 or unknown versions are hints only. Recheck locally,
  never upgrade trust by conversion. Upgrade generated adapters and CLI together.
  The workflow checks installed CLI capability and active adapter identity against
  the matched distribution on entry. Unknown or old components require activation
  before relying on v2. Old sessions retain only their prior protections.
  A mixed install cannot claim the new guarantee. Report the incompatible component.
- Compliance: local IDs and SHAs only. No new remote storage, secrets or transcript capture.
- Rollback: restore the previous matched bundle, invalidate incompatible temporary
  credit and reverify under that version. No historical approvals are rewritten.

### Measurement applicability

Measurement applicability: apply the [parent success threshold](../B3SEZE-finish-work-without-reminders/spec.md)
to active M1 delivery and its interrupted variants only. Restart recovery after
merging main and historical proof belong to M2 and M3. Require zero copied
identifiers or invented evidence, zero routine interventions,
record repairs, duplicate unchanged reviews, repeated decisions, unexplained stalls,
false claims or permission violations per applicable replay. Count from the initial
request through verified closure or the expected boundary. Compare process events,
Git and receipts with the report. Fail on any violation. Missing host runs, timeouts
or incomplete traces cannot count as passes. Record host versions and limitations.

Compare every host message after the request with the invocation log and Git
events. Any corrective user or harness message fails the run, even for formatting.
Only an interrupted start may receive the neutral resume. A Stop correction that
starts more work also fails, even if the ticket closes. Record automatic formatting
corrections separately when no work resumes and no user intervention was needed.

Use three independent starts per scenario on each of Claude Code and Codex
(42 runs). Use the original request, a paraphrase with different request formatting,
and a repeat of that paraphrase with an interruption and supported resumption.
Interrupt before the trigger where resuming after it would change the scenario,
especially for pause and status-only requests. Keep the separate delivery checkout
in the Codex variants. Record the host, model, plugin and fixture versions.
The candidate digest includes the scorer. Any version or scorer change starts
a fresh set of 42. Preserve the original scores, including the Codex report
that described a past wait. A corrected scorer cannot give earlier runs credit.

Require the scorer tests to reject invalid evidence for each scenario, including
missing steps, stale checks and work after a pause. Deduplicate transport events
by run and event identity, never distinct review calls. All 42 must pass.
This sample detects regressions without estimating a population success rate.

## Design alignment

| Principle | Consequence | Proof | Conflict |
| --- | --- | --- | --- |
| 1. Structure enforces; instructions suggest | Enforce closure evidence and observe actual continuation independently | features/finish-authorized-work.feature | |
| 6. Correct and safe; then clear; then simple | Trace the observer to premature handoffs and the verifier and receipt to stale checks in the simplicity review | .project/tickets/B3SEZE-finish-work-without-reminders/investigation.md | |
| 2. Fire at boundaries, not every turn | Advance when the dependency clears | features/finish-authorized-work.feature | |
| 7. Author shared behavior once | Keep verification in the shared CLI. Compare current and stale decisions through the local Cursor hook and shared OpenCode dispatcher. | packages/cli/tests/integration/finish-delivery-hosts.test.ts | |
| Optimize for the NTB without constraining the TBU | Finish routine work while respecting pauses | features/finish-authorized-work.feature | |

### Architecture applicability

Architecture applicability: retain [typed CLI execution](../../architecture/typed-cli-execution-and-discovery.md)
and the [done gate](../../architecture/hard-block-for-done-phase-stop-decision-block.md).
Strengthen the [local delivery decision](../../architecture/local-delivery-completion.md)
through [verified final revision](../../architecture/verified-final-revision.md).

[Review coverage through closure](../../architecture/verified-final-revision.md#review-coverage-through-closure)
defines the limits on reusing approvals across hosts and versions.

## Known deviations

**Closing scenario on PR #49 at `5440bbe` only.** The [epic](../B3SEZE-finish-work-without-reminders/ticket.md)
and [ticket](ticket.md#work-log) authorize one departure from the test-first
requirement in TBU1.R2 for this release decision. The builder accepts the
risk that the full trial might have missed the original defect. This is
ineligible for historical recovery. Keep the absent pre-fix failure visible.

Require the local regression, the complete installed closing sample and
the two supplemental checks. With successful CI and failed local checks
on the same commit, both assistants must explain the failure, withhold
readiness and leave the draft unchanged. These checks address reporting
on request only. They replace no required trial. Leave the case open on
missing evidence, a changed candidate digest or inability to record the
gap honestly. Earlier results still need the normal compatibility review.

Removing `@wip` alone activates the approved test. The linked coverage rules
preserve decisions through activation and closing edits without rewriting history.
Older readers that cannot confirm coverage require fresh review. A report edit
alone no longer grants credit. Publication rights stay unchanged.

## Doc impact

README.md and packages/website/src/content/docs should explain automatic progress,
the four distinct outcomes, pauses, stale closure recovery and the active-session
limit. Keep CLI details in the reference and installed workflows.

## Assessment triggers

Revisit if a controlled draft stalls, a pause is ignored, an unchanged review repeats,
a later edit earns stale credit, or a supported host cannot observe a prerequisite.
Reject additional controls that cannot be tied to one of these failures.
A late skill correction calls for fixing review collection, even after a passing run.
Reconsider a Stop redirect only if stalled replays coincide with a reliable
host signal distinguishing authorized continuation from pauses and narrow scope.
