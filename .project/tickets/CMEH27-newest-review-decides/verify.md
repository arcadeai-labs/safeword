# Verify — newest-review-decides (CMEH27)

Run 2026-12-22 on branch `newest-review-decides` (arcadeai-labs/safeword#2). The change is commit `9ab1c9e1e`, on `main` at `6879b6717` (after arcadeai-labs/safeword#1). Evidence marked _pre-export_ ran on the same change before this repository was exported; commits it names are not in this repository.

## Verify Checklist

**Test Suite:** ✓ Full suite passes in one run in each of public CI's test jobs on `9e1477830` (Node 22 and Node 24), with the Gherkin lane and the release-gate tests. Locally on `9ab1c9e1e`: CMEH27's suites `tests/review/job.test.ts` and `tests/review/scenario-handoff.test.ts` 177/177, retro-relay 198/198, retro-collector 153/153. Pre-export: 12440/12440 locally with the repository's pinned Go.
**Gherkin:** ✅ Acceptance lane passes in public CI's test jobs on `9e1477830`, which run it after the suite.
**Build:** ✅ Success in public CI on `9e1477830`; locally, all 5 generated surfaces are current after the rebase.
**Lint:** ✅ Clean (public CI lint on `9e1477830`; pre-commit hooks).
**Typecheck:** ✅ Clean (public CI lint job runs `tsc --noEmit`; pre-export: mypy clean).
**Scenarios:** ⏭️ Skipped (task ticket, no test-definitions.md). Inline `done_when`: 5/5 met.
**Refactor:** ✅ No change warranted. One ledger entry was deferred: five existing callers (`runningJob`, `reusableApprovedExecutableRedJob`, `reusableApprovedCompatibilityJob`, `latestJobId`, `scenarioReviews`) repeat the review-record directory scan. Consolidating it is a separate refactor.
**PR Scope:** ✅ Diff matches ticket scope. 16 files: the precedence rule in `packages/cli/src/review/job.ts`, the sign-off filter in `scenario-handoff.ts`, the receipt refusal reason in `templates/hooks/lib/{review-receipt,read-receipt}.ts`, their dogfood and Codex mirrors and lifecycle fixture digests, the tests and the CLI reference entry for `superseded`; plus this ticket.
**Dep Drift:** ✅ Clean (no dependency manifest changes)
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation. `superseded` reuses the existing `review status` result shape: an action_required state, one finding, a typed `nextActions` status command, and `data.status`.
**Experience:** ✅ No new friction beyond the intended fix. Walked an agent through approval → newer same-file objection → stamp. Worst step: when a same-file review is still running, the agent waits on it before the older approval counts. The message names that review and says to wait for it or cancel it. New steps vs before: 1 (a re-review after an objection), which is the behavior this ticket adds.
**Surface Evidence:** ✅ 5/6 affected surfaces have recorded proof; the Codex bundle is regenerated but not run in a live Codex host.

| Affected surface | Proof | Result |
| --- | --- | --- |
| `review status` CLI | `tests/review/job.test.ts` "the newest finished review of the same work decides (CMEH27)": real review records and the real CLI | pass |
| Stamp writer / phase-edit receipt | same suite, `receiptVerdict`: real `readReviewReceipt` + `receiptGateVerdict` under a trusted plugin root running the source CLI | pass (refuses; skip ok) |
| Plan admission | `tests/review/scenario-handoff.test.ts` "admits planning only from the newest finished scenario review" | pass |
| Scenario sign-off | `scenario-handoff.test.ts` accepted-approval, cancelled and continuation-pending cases: a recorded acceptance survives a newer cancelled or continuation-pending review and is revoked by a newer objection | pass |
| End-user walkthrough (real Codex), pre-export | ticket.md approved (e3b4e1a5); the same bytes objected (51625374); `safeword review status e3b4e1a5` reports it no longer counts; the stamp writer, run through a candidate plugin built from the change, refuses it and names 51625374; a fresh review (c450553e) approves and stamps | pass |
| Codex plugin bundle | regenerated (`check-generated-surfaces`: all 5 surfaces current) | skip: no live Codex run |

**Evidence limits:** ⚠️ The end-user walkthrough ran before export, on the same change. The Codex plugin bundle is regenerated but not run in a live Codex host. Local full runs need the repository's pinned go1.25.14 first on PATH.

**Supply chain:** ✅ Public CI's Dependency audit passed on `9e1477830` (high-severity audit with CI's ignore list). Merge ready passed on `9e1477830`.

**Quality review:** Codex (cross-agent), pre-export. Pass 1 requested changes (8b2ea972); both errors were fixed and pass 2 approved with no findings (4111eca5). The implement-exit review of all changed files (e1a92170) requested changes: a newer cancelled or continuation-pending scenario review revoked an already recorded sign-off. Fixed by hashing only reviews that can decide. Scope discovery and a bounded formal model of status and sign-off found no defect.

**Audit:** Audit passed (pre-export): 0 errors, 0 warnings open. dependency-cruiser found no violations (65 modules) and no config drift. One documentation gap (the CLI reference did not describe `superseded`) was fixed.
