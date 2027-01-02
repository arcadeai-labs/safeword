# Verify TypeScript before completion

## Verify Checklist

**Test Suite:** ✅ [CI before the named-project follow-up](https://github.com/arcadeai-labs/safeword/actions/runs/53268371505) passed on Node 22 and 24. Each version passed 9,390 tests across 614 files and skipped 13 tests. All 18 host groups, release checks and the [Harbor harness](https://github.com/arcadeai-labs/safeword/actions/runs/53268371489) passed. See [PR #152 checks](https://github.com/arcadeai-labs/safeword/pull/152/checks) for the current commit.

**Gherkin:** ✅ [Node 24 acceptance tests](https://github.com/arcadeai-labs/safeword/actions/runs/53268371505/job/164962995987) passed all 480 scenarios and 8,999 steps. CI runs this suite once, on Node 24.

**Build:** ✅ Success. The repository's local verification command passed the build, 1,403 quick tests, 321 Harbor tests, Go tests and all three typechecks.

**Lint:** ✅ Clean for configured ESLint targets and formatting. ESLint excludes hook templates.

**Typecheck:** ✅ Clean on the ticket closure commit. The named-project regressions below run in CI.

**Scenarios:** Task with inline tests. See the [delivery scope](ticket.md).

**Refactor:** ✅ Completed — separated project selection from compiler execution and shared session updates between the Codex and Grok Build adapters.

**PR Scope:** ✅ Diff matches ticket scope. The experiments document why warnings remain enabled. The generated catalogue and fixture follow the hook changes.

**Dep Drift:** No dependency or manifest change relative to main.

**Parent Epic:** N/A.

**Reconcile:** The host adapters share verification evidence. OpenCode checks it on the close edit.

**Experience:** A change to a README can invalidate a prior pass. A Python failure still prevents recording a combined pass. The separate cross-language plan addresses reuse.

**Surface Evidence:** In temporary projects Claude Code, Codex and Grok Build each reported TS2322 and TS2531 once over two identical edited turns. The packaged OpenCode dispatcher rejected unfinished scenarios, a close combined with TypeScript edits and a close without current TypeScript evidence, including a replacement of the status value alone. The CLI rejected an unchecked caller and a new ignored declaration. A direct compiler script passed without a tsconfig. The dependency check separately required a lockfile.

**Evidence limits:** These were CLI and adapter replays. No live interactive host session or marketplace release was used. The independent reviewer approved the revised comparison and OpenCode checks. Project selection covers explicit project references and relative config inheritance. Package-name inheritance, unlinked workspaces, ignored non-TypeScript inputs and lockfile-only changes above nested projects can require manual checks. On main a documentation commit may still require verifying an earlier TypeScript edit.

## Focused coverage

The initial run exposed 12 failures from treating installed TypeScript scaffolding as a ticket change. After isolating the committed install, 603 tests passed across 20 files. The status-only OpenCode fix first changed which component reported a Codex read error. Keeping partial edit handling local to OpenCode restored the original behavior and all 77 adapter checks passed.

Under `packages/cli/tests` the 20 files were:

- `commands/project-checks.test.ts`, `test-plan/resolve.test.ts` and `opencode/dispatcher.test.ts`.
- `hooks/{gherkin-verify-documentation,pr-readiness-guard,typecheck-gate}.test.ts`.
- `host-contract/{codex-stop-facets,cursor-quality-runtime,cursor-stop-facets}.test.ts`.
- `integration/{close-edit-done-gate,codex-close-edit-done-gate,codex-cursor-skill-fallback,hooks,pr-readiness-delivery-gate,pr-readiness-install,project-pr-ready,skill-gate-integration,status-close-gate,stop-typecheck-gate,whole-ticket-quality-refactor}.test.ts`.

The adapter rerun covered `opencode/dispatcher.test.ts`, `commands/codex-hook.test.ts` and `host-contract/codex-quality-adoption.test.ts`. It overlaps the 20-file run.

The [original CI run](https://github.com/arcadeai-labs/safeword/actions/runs/53205417292) failed 14 cases on both Node versions. The fixtures now commit installation files before simulating edits. Main removed the retired retro test.

## Follow-up checks

The [named-project run](https://github.com/arcadeai-labs/safeword/actions/runs/53317099841) reproduced two failures on both Node versions. A caller under `tsconfig.app.json` escaped checking, and an explicit `tsc -p tsconfig.app.json` failed to prove coverage. The [sibling-project run](https://github.com/arcadeai-labs/safeword/actions/runs/53326908773) covers two more boundaries. A clean edit should pass even if an unrelated sibling is empty or broken. Tightening a shared config should expose errors in files outside the inheriting project's scope.

The [host run](https://github.com/arcadeai-labs/safeword/actions/runs/53263498870) exposed two more instances of installed TypeScript scaffolding entering a ticket diff. After separating installation from closure, 8 tests passed in `host-contract/{cursor-project-verification,propagation-opencode-policy,propagation-opencode-readiness,propagation-readiness-ownership,propagation-cursor-native-retained,propagation-cursor-native-source}.test.ts`. All 18 host jobs passed in the [next run](https://github.com/arcadeai-labs/safeword/actions/runs/53265241317).

That run found one crash attribution regression on both Node versions. The adapter now leaves invalid edit targets to the shared hook. The independent review also caught two edge cases. A patch from a subdirectory must resolve both the ticket and any changed compiler inputs from the host working directory. Rewriting an already closed ticket must leave it closed without requesting verification again. Both cases failed before the fix and passed after it.

The final adapter run passed 145 tests across the three adapter files above and `hooks/self-report.test.ts`, `hooks/codex-pre-tool-quality-helpers.test.ts`, `project-directory-parity.test.ts` and `integration/codex-close-edit-done-gate.test.ts`. The independent reviewer approved the revised handling. Exit 3 is explicitly classified as a policy denial by both the CLI and the crash reporter.
