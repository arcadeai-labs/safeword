---
id: QG3R50
slug: restore-public-test-baseline
type: task
phase: done
status: done
created: 2026-12-22T19:05:34.526Z
last_modified: 2026-12-22T19:05:34.526Z
scope:
  - "Track the generated architecture docs that CI's freshness check and the architecture prose test read"
  - "Remove checks whose only subject is an internal ticket record the public repository does not ship"
  - "Build tests that borrowed a ticket as sample data on temporary projects"
  - "Read released Claude files from a vendored fixture, and let the catalogue generator reuse its committed 0.x records, when the 0.x release tags are absent"
  - "Skip the released-payload install test only while no release predates the current version, and the Harbor study tests only while their ticket records are absent"
out_of_scope:
  - "Publishing the archive's ticket history or 0.x release tags"
  - "Whether later public pull requests carry tickets beyond this one and the review-precedence fix"
  - "Pre-existing proof gaps in features this change only trims"
done_when:
  - "The required checks that run before Ready pass on a public pull request (Dogfood parity, CLI contract, Merge ready); Ticket closure, which runs only once the PR is Ready, passes before merge"
  - "With no 0.x tags, the catalogue check passes on the committed catalogue and still fails when a release entry is missing"
  - "In CI, the released-payload test still fails on a clone with no release tags"
  - "The six repaired suites, Harbor and the full suite pass locally"
---

# Run the public repository's tests without internal ticket records

**Goal:** Every required check passes on the public repository without the ticket records, generated architecture docs and 0.x release tags its export left out.

**Why:** Without them, the required checks fail on every pull request, so nothing can merge or release.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-22T21:00:00Z Corrected the first done_when item. As written it required Ticket closure before the ticket could close, but that check runs only after Ready, and Ready requires a closed ticket (verify review 74cc911d hit the loop). Same checks, each at the point it can run: Dogfood parity, CLI contract and Merge ready before closing; Ticket closure before merge.
- 2026-12-22T20:55:00Z Verify review 6c292d44 approved verify.md, then went stale when this log changed.
- 2026-12-22T20:53:00Z Clean local full run: 12409/12409 with the pinned go1.25.14 and 8 workers. Three runs at the default worker count each failed different timing-sensitive tests under a load average near 10. Verify reviews 03200ec3 and ab3f26ed had rejected counting isolated reruns as a full-suite pass.
- 2026-12-22T19:38:00Z Committing this ticket created `.project/tickets`, which made the 4 Harbor study tests run and fail. They now skip unless the study's own three ticket folders exist; review 95a5ca6e approved.
- 2026-12-22T19:33:00Z Implement exit recorded as a skip, approved by the maintainer, citing review 4a9c89d3 and the missing base. Moved to verify.
- 2026-12-22T19:09:23Z Implement review 4a9c89d3 (Codex, cross-agent) approved all 18 changed files. The stamp writer cannot bind it: this checkout's `origin` is the private archive, which shares no history with the public repository, so Safeword finds no default-branch base and sees no change set.
- 2026-12-22T19:07:19Z Implement review 9715d22f (Codex) requested changes: without tags, the catalogue check copied the committed 0.x records into its own expected output, so deleting a release entry still passed. Fix: both paths now compare the 0.x records to a pinned digest taken from the real tags (`CLOSED_RELEASES_SHA256`). Checked with a stand-in git that lists no tags: intact catalogue passes; with one 0.72.0 entry removed it fails on the digest, and with tags it fails naming the missing file.
- 2026-12-22T19:05:34.526Z Started: Created ticket QG3R50. The repair was built before this ticket existed. The public repository's first PR (arcadeai-labs/safeword#1) needs a closed ticket to go Ready, and the maintainer chose to commit tickets publicly from here on.
- 2026-12-22T18:35:00Z Codex review 880074c5 approved the diff with no findings. Earlier runs 2ec6bbb4 and 5a081733 asked for the cachebusted feature's proofs and assumed the repository has no tags at all; answered by supplying the proofs and stating that v3.0.3 is kept.
- 2026-12-22T18:15:00Z Commit 60d3d65cb. Public CI on 8f621de44 failed CLI contract with "Required Claude legacy fixture tags are missing" and both test jobs on the released-payload install test (no release older than 3.0.3). The generator now reuses the committed 0.x records when no 0.x tags exist; with a stand-in git listing no tags it passes, and fails naming the file when a release entry is removed. The install test, run with CI=true, skips with only v3.0.3 and fails with no tags. Local verify: all lanes green apart from three load flakes that passed alone.
- 2026-12-22T17:46:00Z Commit 8f621de44. The port's local verify failed 7 Vitest tests, 1 Gherkin scenario and 4 Harbor tests, each reading a removed ticket record or generated doc. CI's `architecture --check` also needed the six generated docs. Restored the docs, deleted four checks of internal ticket wording, moved two tests to temporary projects, vendored the four released Claude files the migration suites read, and skipped the Harbor study tests without their records. The six repaired suites pass (114 tests).
- 2026-12-22T19:06:42.100Z Phase: intake → implement
- 2026-12-22T19:32:40.737Z Phase: implement → verify
- 2026-12-22T20:55:42.052Z Phase: verify → done
