# Verify TypeScript before completion

## Verify Checklist

**Test Suite:** 558 tests passed across 18 focused files after merging main. After the review fixes, all 389 tests in the project checks, plan resolver, readiness guard, readiness delivery, PR promotion and OpenCode dispatcher files passed. These counts overlap.

**Gherkin:** Pending pull request CI.

**Build:** ✅ Success. The repository's local verification command passed the build, 1,403 quick tests, 321 Harbor tests, Go tests and all three typechecks.

**Lint:** ✅ Clean for configured ESLint targets and formatting. ESLint excludes hook templates.

**Typecheck:** ✅ Clean. The workspace typecheck passed again after the final compiler changes.

**Scenarios:** Task with inline tests. See the [delivery scope](ticket.md).

**Refactor:** ✅ Completed — separated project selection from compiler execution and shared session updates between the Codex and Grok Build adapters.

**PR Scope:** ✅ Diff matches ticket scope. The experiments document why warnings remain enabled. The generated catalogue and fixture follow the hook changes.

**Dep Drift:** No dependency or manifest change relative to main.

**Parent Epic:** N/A.

**Reconcile:** The host adapters share verification evidence. OpenCode checks it on the close edit.

**Experience:** A change to a README can invalidate a prior pass. A Python failure still prevents recording a combined pass. The separate cross-language plan addresses reuse.

**Surface Evidence:** In temporary projects Claude Code, Codex and Grok Build each reported TS2322 and TS2531 once over two identical edited turns. The packaged OpenCode dispatcher rejected unfinished scenarios and rejected a close without current TypeScript evidence. The CLI rejected an unchecked caller and a new ignored declaration. A direct compiler script passed without a tsconfig. The dependency check separately required a lockfile.

**Evidence limits:** These were CLI and adapter replays. No live interactive host session or marketplace release was used.

## Focused coverage

Under `packages/cli/tests` the 18 files were:

- `commands/project-checks.test.ts`, `test-plan/resolve.test.ts` and `opencode/dispatcher.test.ts`.
- `hooks/{gherkin-verify-documentation,pr-readiness-guard,typecheck-gate}.test.ts`.
- `host-contract/{codex-stop-facets,cursor-quality-runtime,cursor-stop-facets}.test.ts`.
- `integration/{codex-cursor-skill-fallback,hooks,pr-readiness-delivery-gate,pr-readiness-install,project-pr-ready,skill-gate-integration,status-close-gate,stop-typecheck-gate,whole-ticket-quality-refactor}.test.ts`.

The [original CI run](https://github.com/arcadeai-labs/safeword/actions/runs/53205417292) failed 14 cases on both Node versions. The fixtures now commit installation files before simulating edits. Main removed the retired retro test.
