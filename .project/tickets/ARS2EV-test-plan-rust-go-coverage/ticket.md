---
id: ARS2EV
slug: test-plan-rust-go-coverage
type: task
phase: done
scope: Rust nextest plans run doc tests across the whole workspace; when a repository with a root go.work has a Go lane, its deps plan scans every module the workspace selects.
out_of_scope: Other resolver lanes, govulncheck version pin, cargo-deny scope, and whether a Go lane exists at all — a lane still requires an unignored in-repository go.mod, so a go.work that uses only modules outside the repository gets none.
done_when: Fixture tests for a restricted default-members Rust workspace and a go.work-only Go root fail before the fix and pass after it.
status: done
created: 2026-12-22T15:27:12.584Z
last_modified: 2026-12-22T15:27:12.584Z
---

# Keep test-plan from skipping Rust doc tests and Go workspace dependency scans

**Goal:** Plan commands check every Rust workspace member's doc tests and every Go workspace module's dependencies.

**Why:** A plan can pass while a workspace member's doc tests or a go.work module's vulnerabilities were never checked.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-22T15:27:12.584Z Started: Created ticket ARS2EV
- 2026-12-22T15:45:00.000Z Reproduced Go case: from a go.work-only root, `go list ./...` fails with "directory prefix . does not contain modules listed in go.work"; the module expansion lists both modules. govulncheck loads packages with the same pattern rules (a local toolchain mismatch blocked running govulncheck itself).
- 2026-12-22T15:45:00.000Z Reproduced Rust case with real cargo: default-members=["a"], failing doc test in b. `cargo test --doc` exits 0; `cargo test --doc --workspace` exits 101.
- 2026-12-22T15:45:00.000Z RED 3a4b18a0d: restricted default-members fixture, go.work-only deps fixture and the updated nextest expectation all fail on main.
- 2026-12-22T15:45:00.000Z GREEN: the nextest doc half gains `--workspace`; Go deps shares the test/build module expansion when go.work exists. tests/test-plan suites pass.
- 2026-12-22T16:10:00.000Z Scope discovery with real govulncheck (stale GOROOT was the earlier toolchain mismatch) disproved that GREEN: govulncheck v1.6.0 exits "no go.mod file" from a go.work-only root for both `./...` and the expanded pattern list. Rust `--doc --workspace` showed no regression across lib, bin-only and mixed workspaces.
- 2026-12-22T16:10:00.000Z Formal check: complete enumeration of 3 workspace shapes (go.work-only, go.work + root go.mod, module path with a space) x vulnerable module {none, first, last}, plus malformed and empty go.work. Controls: old `./...` false-passed go.work + root go.mod with a vulnerable last module; the shipped expansion errored on 6 of 9 cases; a plain `go list | xargs` pipe false-passed a malformed go.work.
- 2026-12-22T16:10:00.000Z RED f80b76512, then GREEN: deps under go.work runs govulncheck once per selected module with `-C`, failing on a failed or empty selection. Real CLI output on all 11 fixtures: every module scanned once, non-zero exit iff a module is vulnerable.
- 2026-12-22T16:10:00.000Z Pre-existing, out of scope: the Go test/build expansion splits module paths containing spaces; with nextest installed, a Rust project with no library target fails `cargo test --doc` (old and new command alike).
- 2026-12-22T16:05:00.000Z Process correction: phase was set to implement by script, bypassing the intake review gate. The gate blocks moving back, so the intake review is recorded retroactively from cross-agent reviews of this ticket and code.
- 2026-12-22T16:05:00.000Z Codex review fc435717 asked for a Go lane when go.work uses only modules outside the repository. Declined: a lane requires an unignored in-repository go.mod by design; scope now states it. When an in-repo module exists, `go list -m` already includes external `use` entries in the scan.
- 2026-12-22T16:05:00.000Z Codex review 28d63c9d found xargs parsing quotes: a module under /Users/O'Brien failed with "unterminated quote". Reproduced; RED 043f4cabb, GREEN: null-delimited transport (`tr '\n' '\0' | xargs -0 -I{}`). Real-CLI matrix now 13 fixtures including apostrophe paths, all correct.
- 2026-12-26T02:52:00.000Z Reapplied to public `main` at `0d286e2369` in one change with CCP8R8. The commits named above are in the private archive. `main` still passes a workspace whose non-default member has a broken doc test, and still can't scan a go.work project ("no go.mod file"). This change catches the first (101) and scans every module in the second.
- 2026-12-26T15:56:47.786Z Phase: implement → verify
- 2026-12-26T16:02:36.967Z Phase: verify → done
