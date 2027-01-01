---
id: CCP8R8
slug: test-plan-false-failures
type: task
phase: done
scope: With nextest, Rust plans pass when a workspace has no ordinary tests or no library target; Go workspace test/build plans keep module paths with spaces whole and fail when go list fails.
out_of_scope: The Go deps lane (done in ticket ARS2EV), Windows support for the Go workspace commands, nextest versions older than 0.9.75. How crates are matched to a workspace, including counting a `workspace.dependencies` path that no member uses.
done_when: Regression tests fail before and pass after; real cargo/go fixtures pass when their tests pass and fail when a unit test, doc test or spaced-module test fails.
status: done
created: 2026-12-22T15:51:44.627Z
last_modified: 2026-12-22T15:51:44.627Z
---

# Stop test-plan from failing pure-binary Rust projects and Go modules with spaces

**Goal:** Valid Rust and Go repos get a test plan that passes when their tests pass.

**Why:** With nextest, a Rust project with no library (or no tests) fails its plan; Go test/build plans break on module paths with spaces.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-22T15:51:44.627Z Started: Created ticket CCP8R8
- 2026-12-22T16:30:00.000Z Reproduced with cargo-nextest 0.9.143: `cargo nextest run --workspace` exits 4 ("no tests to run") for a binary crate, a lib with only doc tests, and mixed workspaces; `cargo test --doc` exits 101 ("no library targets found") when nothing has a library. Go: `go test $(go list ... | xargs)` fails on a `use "./b c"` module.
- 2026-12-22T16:30:00.000Z Decision: `--no-tests=warn` flag rather than `NEXTEST_NO_TESTS=warn`, because plans run under cmd.exe on Windows where a `VAR=value` prefix fails. Cost: nextest older than 0.9.75 (2024-08-23) rejects the flag loudly.
- 2026-12-22T16:30:00.000Z RED 3ca2cb20d (7 failing), GREEN baa50190e. Doc tests are appended only when a covered crate has a library (`[lib]`, or `src/lib.rs` unless `autolib = false`; unreadable manifests count as a library). Go test/build use one null-delimited invocation behind a guarded `go list`.
- 2026-12-22T16:30:00.000Z Real-tool check of CLI-emitted plans on 12 fixtures: 6 Rust (binary, binary workspace, mixed, lib without tests pass; broken member doc test and failing bin unit test fail) and 6 Go (spaced, go.work-only, go.work + root pass; failing test in the spaced module, malformed and empty go.work fail). All matched.
- 2026-12-22T16:01:22.899Z Phase: intake → implement
- 2026-12-26T02:52:00.000Z Reapplied to public `main` at `0d286e2369` in one change with ARS2EV. The commits named above are in the private archive. With cargo 1.98.1, nextest and Go 1.25.14, `main` still fails a passing Rust binary (101), a Rust app with no tests (4) and a Go workspace under a folder with a space (1). This change passes all three.
- 2026-12-26T15:48:00.000Z Codex review ef9d6abe found a binary-only workspace that still fails: its `workspace.dependencies` names a library by path, no member uses it, and Safeword counts that library as a member. Reproduced with cargo 1.98.1: `main`'s plan fails the same way (101), so this change does not cause it. Declined here: workspace matching also decides which crates get their own lane, and dropping the crate would give it a lane that Cargo refuses to run ("current package believes it's in a workspace when it's not"). Scope now states the limit.
- 2026-12-26T16:01:09.253Z Phase: implement → verify
- 2026-12-26T16:02:40.874Z Phase: verify → done
