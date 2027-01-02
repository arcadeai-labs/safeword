# Keep pending verification visible

## Verify Checklist

Updated against main `dd55a8f7` on 2027-01-02 UTC. This draft protects pending verification on Claude and Codex. It leaves retry policy, batching, Harbor and marketplace snapshots alone.

**PR Scope:** ✅ Changes cover session storage, ticket switching, the closing edit and Stop hooks, regression tests and generated records. Compared with main, the lifecycle manifest changes only the template digest. The expected trees and behavior hashes are unchanged.

**Recovery walkthrough:** Installed a disposable project offline with `--agents none`, selected Claude and Codex in its project config, and ran the generated plugin commands with local events. No live agent or shared profile was involved. With truncated session files, closing two different tasks produced one recovery marker per host and preserved each damaged file. Both hosts blocked. After repairing the files, both recovered the IDs and still blocked on the missing reports. After the sample addition test passed and the reports were supplied, both returned `{}` and both lists were empty. With two Claude files and the lock path obstructed, Stop blocked instead of silently finishing.

**Review focus:** The shared lock waits up to four seconds and can reclaim a dead writer’s lock. Tests run outside the lock. Claude checks the last edited checkout. Codex also checks linked worktrees. A damaged sibling must survive for repair, so the earlier test requiring its deletion now checks that the original bytes remain. A malformed pending list now blocks normally. Crash-report tests keep their original assertions and use independent faults at the host boundary.

**Test Suite:** ✅ All 239 focused tests in ten files and four release tests passed. Local verification passed 1,405 hook and schema tests, 315 offline Python tests with six skips, the build and all three type checks. The runs overlap. Scoped ESLint found no errors. The separate release tests cover shipped templates that the root linter ignores.

**Review follow-up:** Independent review `9d815866-86d6-4166-b498-8f151d0765f8` questioned a normal Codex Stop with an unreadable active ticket. The bundled command blocked and kept the ID. Both hosts reproduced the other warning. A later unreadable paused ticket kept the first ticket pending and blamed session storage. The reminder now leaves the damaged ticket queued for strict verification. Both bundled commands cleared only the first ticket and identified the damaged ticket on the next Stop. The earlier approval applies to the version before that correction.

## Focused checks

Run these from the repository root, one command at a time. The offline run used cached dependencies for fixture installs and skipped optional online skills downloads.

```sh
scripts/dev bun run --cwd packages/cli test --maxWorkers=1 \
  tests/lifecycle/origin-main-contract.test.ts \
  tests/hooks/quality-state-read.test.ts \
  tests/hooks/gate-escalation.test.ts \
  tests/hooks/self-report.test.ts \
  tests/integration/feature-session.test.ts \
  tests/integration/close-edit-done-gate.test.ts \
  tests/integration/codex-close-edit-done-gate.test.ts \
  tests/integration/skill-gate-integration.test.ts \
  tests/integration/plain-work-updates.test.ts \
  tests/uid-dependent-permission-tripwire.test.ts
scripts/dev bun run --cwd packages/cli test:release tests/shipped-typescript-templates-validation.release.test.ts --maxWorkers=1
scripts/dev bun run verify:local
```

## Evidence limits

Full and acceptance tests run in CI. The earlier combined check at `1055cb75` predates main’s new lock and local crash reporting. Its 258 focused passes do not establish that the current drafts work together. Recheck the combined changes after either hook draft lands.

A pause note is separate from the session file. An interrupted update to the note can require pausing the feature again. Tests of read-only pause notes skip under root and the interrupted-write test skips on Windows.
