---
id: QJB3C3
slug: let-worktrees-run-tests-in-parallel
type: task
phase: verify
scope: The default package test lock in run-vitest-with-build-lock.mjs is keyed by checkout root, so runs in one checkout still serialize (shared dist/ build and package snapshot) while runs in different checkouts or worktrees proceed independently on machines with at least 16 GB of memory. Smaller machines keep one shared lock.
out_of_scope: Vitest worker counts, suite partitioning, the lock wait cap, the transition/recovery protocol, and the pre-push hook's own test selection.
done_when: Two default runs in different checkout roots overlap without waiting on machines with at least 16 GB, and take turns on smaller ones; two runs in the same checkout still serialize; SAFEWORD_TEST_LOCK_DIR still overrides the path (and can force a shared lock); stale and abandoned default-path locks are still reaped; a regression test failed before the fix.
issue: '#28'
status: in_progress
created: 2026-12-22T15:27:09.498Z
last_modified: 2026-12-26T01:10:00.000Z
---

# Let sessions in different worktrees run package tests in parallel

**Goal:** A package test run in one worktree no longer waits on or times out behind a run in another worktree

**Why:** The machine-wide lock made concurrent sessions and pre-push wait 60 s and then give up (#28, #35)

## Decision

Reverses an earlier deliberate choice to serialize every checkout machine-wide, which protected CPU and
memory. That made parallel agent sessions wait 60 s and give up with no test run. The lock must
protect the checkout's own `dist/` build and package snapshot, so the default lock is now per checkout.

Machines under 16 GB keep the shared machine-wide lock. One full suite peaked at about 2.8 GB on an 8 GB,
4-core server, so two or three at once could exhaust it. Runs there still queue behind other checkouts.
`SAFEWORD_TEST_LOCK_DIR` overrides either choice.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-22T15:27:09.498Z Started: Created ticket QJB3C3
- 2026-12-22T15:55:00Z Scope discovery and an exhaustive path enumeration found that a path with different
  letter case got a second lock on macOS; fixed with `realpathSync.native`, plus symlink and case tests.
- 2026-12-26T01:00:00Z Ported onto this repository's main. RED 6312a4cb64: the zero-wait run in a second
  checkout exits 75 (lock busy) while the helper still returns the machine-wide path. GREEN f732aee281:
  per-checkout key; lock suite 57 passed, 1 skipped.
- 2027-01-01T21:20:00Z Review fixes: kept the shared lock under 16 GB, and gave three test files per-process
  names for the `/tmp` files that the old lock had kept apart.
