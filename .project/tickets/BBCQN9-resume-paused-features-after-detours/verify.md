# Verify: Resume a paused feature after any detour (BBCQN9)

Verified `91368c20` on 2027-01-01 UTC in [PR 137](https://github.com/arcadeai-labs/safeword/pull/137).
The full suites ran in [GitHub Actions](https://github.com/arcadeai-labs/safeword/actions/runs/53164646639).
The counts below are from local runs, because the CI job logs could not be downloaded.

## Verify Checklist

**Test Suite:** ✓ 1302/1302 tests pass in the 72 files that touch these hooks. The full Node 22 and Node 24 jobs and all host-contract shards passed in CI.
**Gherkin:** ✅ 479 scenarios and 8,982 steps passed locally. The proof checks passed in CI; locally, another checkout held the test lock.
**Build:** ✅ Passed in CI.
**Lint:** ✅ The CI lint job passed.
**Typecheck:** ✅ The CI lint job and a local `tsc --noEmit` passed.
**Scenarios:** ⏭️ Skipped — task with inline tests.
**Refactor:** ✅ Completed — removed the restore-on-save workaround, so pause logic lives in one place.
**PR Scope:** ✅ Diff matches ticket scope.
**Dep Drift:** ✅ Clean — no dependency changes.
**Parent Epic:** N/A
**Reconcile:** ✅ No pattern deviation.
**Experience:** ✅ Walked an agent through pausing, starting and closing another ticket, and resuming; worst step = remembering to resume, which the reminder covers; new steps vs before = 0.
**Surface Evidence:** ✅ The Claude hooks and the CLI ran as real processes. OpenCode ran through its host-contract test.
**Evidence limits:** ⚠️ No live agent session ran.

## Done When

| Criterion                                                        | Evidence                                                                                  |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Resuming works after another ticket is started, closed or shelved | `feature-session` runs each detour, and starting then closing, through the hooks and CLI   |
| Two paused features can each be resumed                          | `feature-session` pauses two features and resumes each by name                            |
| A feature closed or shelved while paused is gated when reopened  | `feature-session` covers `done` and `backlog`                                             |
| The reminder names a paused feature until it is resumed or closed | `feature-session` covers pausing and resuming; closing removes the note the reminder reads |
| Pause notes from earlier releases still work                     | `feature-session` and `quality-state-read` use the old format under a former Cursor key   |

Eight of these cases failed before the change.

## Independent review

Codex approved the code (`51580556-c69e-4edf-b561-662fafd3a136`) and this ticket
(`346376db-b1c8-44a8-a7c9-37a60c1f0e43`), both cross-agent and with no findings.

Cursor Bugbot then found that a paused feature marked `blocked` or `cancelled` kept or lost its pause
depending on which of its files was saved. A pause now ends whenever the feature stops being in
progress. Two new `feature-session` cases failed before that fix and pass now under Bun's test runner.
The full suites run in CI on that commit.

Codex's review of the fix (`bc328637-96a5-4ef1-bf22-08c0fb36f542`) asked for the pause to end in a
repository with no commits too. That was declined: the hook stops there before it binds any ticket, so
it leaves nothing to pause.
