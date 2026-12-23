# Verify: Evidence Gate

**Entry:** Check the ticket phase before running `$safeword:verify`. Continue automatically.

1. **Still in implement?** Finish outstanding refactor work in TDD.md, including the cross-scenario row for multiple loops. Collect a pending whole-change review with `review status <review-id>`. For an approved, unchanged diff, use `bun "${CODEX_HOME:-$HOME/.codex}/plugins/cache/safeword/safeword/3.0.4/runtime/cli.js" project runtime write-review-stamp -- --phase implement --review-id <review-id>` before editing. Preserve the reviewed diff. Reconcile `impl-plan.md`. Use Edit or Write (Codex: apply_patch) for `ticket.md`, including the work log. Set `phase: verify` and commit both files together when authorized. Changed decisions or code need fresh review.
2. **Run $safeword:verify** — save passing checks in `verify.md`. If a substantive change needs review, return to implement exit first.
3. **Run $safeword:audit** — only load the skill after the full passing `verify.md` is on disk. Never preload it alongside $safeword:verify. Keep the report uncommitted until audit and report review finish so it needs only one commit. Audit the inspected commit and append the result. If a check changes the implementation, refresh affected review and verification first.

If tests are flaky, investigate before proceeding.

## Verify Exit

Before proceeding to done:

1. **verify.md exists** in the ticket folder (written by $safeword:verify on success)
2. **Confirm the audit passed.** For any required review, target `verify.md` alone with implementation and tests as `--context`. Omit plans and tickets that will change at closure. On approval, record it with `bun "${CODEX_HOME:-$HOME/.codex}/plugins/cache/safeword/safeword/3.0.4/runtime/cli.js" project runtime write-review-stamp -- --phase verify --review-id <review-id>` and follow DONE.md. Leave accurate evidence intact when a reviewer suggests clearer wording. If clarification is required, append it below the audit and resubmit the report. Correct false claims and repeat the audit if the audited evidence, findings or inspected change must change.
3. Record any outstanding decision in the closing ticket edit. Keep check details in the report.

The stop hook hard-blocks `phase: done` if verify.md is missing or empty.

**Avoid bloat.**
