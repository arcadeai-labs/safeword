# Verify: stop-full-suite-per-scenario (6YFZKA)

**Test Suite:** ✓ 1404/1404 tests pass in the quick subset. Tests that cover the change: 874/874 in 54 files, listed below. The full suite was not run locally. CI runs it on the pull request, which cannot merge until it passes.
**Gherkin:** ⏭️ Skipped: no feature file or step changed. CI runs the acceptance tests
**Build:** ✅ Success, including the website
**Typecheck:** ✅ The root, website and OpenCode plugin type checks pass
**Lint:** ✅ ESLint, Prettier and markdownlint pass on the changed files
**Scenarios:** ⏭️ Skipped: task ticket, no test-definitions.md
**Hosts:** ✅ Template and installed-copy parity (224 pairs, 3 contracts), all 6 generated surfaces and `check:cli-contract` pass. The dogfood parity and Codex catalogue release tests pass 28/28. The committed Claude and Codex release snapshots keep the old wording until the next version bump, as `AGENTS.md` requires
**Quality review:** ✅ Independent Codex review approved the final wording with no findings (review 1403ce17). An earlier round asked for this evidence, which had not been attached
**PR Scope:** ✅ `TDD.md`, the testing guide, their installed copies, the two generated files, one wording test and this ticket
**Dep Drift:** ✅ Clean: no dependencies added
**Parent Epic:** N/A locally; GitHub parent is #140

## Agent evaluation

Claude Sonnet 5.6 worked through one feature with four scenarios. The unit suite and the acceptance suite each included
an unrelated 60-second test. Each test recorded when it ran, so the counts do not rely on what the agent said. All seven
sessions closed all four scenarios.

| Project's `test:bdd`     | Wording            | Sessions | Full unit runs | Full acceptance runs | Session time    |
| ------------------------ | ------------------ | -------- | -------------- | -------------------- | --------------- |
| Plain Cucumber           | Before this change | 2        | 4 and 4        | 4 and 4              | 612 s and 387 s |
| Plain Cucumber           | First version      | 2        | 0 and 0        | 0 and 0              | 96 s and 117 s  |
| Chained, drops selection | First version      | 1        | 0              | 0                    | 124 s           |
| Chained, drops selection | Final              | 2        | 0 and 0        | 0 and 0              | 161 s and 111 s |

After the change, every session reran all completed scenarios as each one closed. They also ran the tests for
`invoice.mjs`, which uses the changed `cart.mjs`. In the chained project, the first version's session worked around the
script by itself but dropped its `not @wip` exclusion. Both sessions with the final wording kept it. The seven sessions
cost an estimated $2.26.

**Evidence limits:** One or two sessions per row on one small fixture, on Claude only. The final wording was tested only in the chained project. The agents read `TDD.md` from the
project, without Safeword's plugin or hooks. A stand-in script ran each failing test in place of the independent
reviewer. The project instructions said that the suites take a few minutes.

## Tests that cover the change

`tests/skills/`, and under `tests/`: the scenario-close, scenario-proof-fidelity, executable-feature-tdd,
harness-degradation, work-log-stamp, reconciliation and plan-implementation documentation tests in `hooks/`; nine
`host-contract/` files for Claude, Codex, OpenCode and Antigravity delivery; the catalogue and historical tests in
`claude-plugin/`; `plugin-resource-contract`, `review/surface-parity`, `review/red-rubric-generation`, `verify-skill`
and `schema`.
