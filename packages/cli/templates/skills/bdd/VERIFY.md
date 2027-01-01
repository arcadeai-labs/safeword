---
description: |-
  USE WHEN in BDD verify phase OR all scenarios marked [x]. Evidence gate — cross-scenario refactor, then /verify and /audit.
---

# Verify: Evidence Gate

**Entry:** Check the ticket phase before running `/verify`. Continue automatically.

1. **Still in implement?** Finish outstanding refactor work in TDD.md. For multiple loops, complete the cross-scenario row and invoke `/quality-review` once this session to collect the same review, even if you already checked its status. For an approved, unchanged diff, use `bun .safeword/hooks/write-review-stamp.ts --phase implement --review-id <review-id>` before editing. Preserve the reviewed diff. Follow TDD.md to reconcile `impl-plan.md`, review any changes to decisions or code and satisfy any required design review before setting `phase: verify` in `ticket.md`. Use Edit or Write (Codex: apply_patch) and commit both files together when authorized.
2. **Run /verify** — save passing checks in `verify.md`. If a substantive change needs review, return to implement exit first.
3. **Run /audit** — only load the skill after the full passing `verify.md` is on disk. Never preload it alongside /verify. Keep the report uncommitted through audit and report review. Let /audit record the result. If a check changes the implementation, refresh affected review and verification first.

If tests are flaky, investigate before proceeding.

## Verify Exit

Before proceeding to done:

1. **verify.md exists** in the ticket folder (written by /verify on success)
2. **Confirm the audit passed.** For any required review, target `verify.md` alone with the available spec, implementation and tests as `--context`. Include a ticket or checklist only when a claim depends on it, such as scope defined only in a legacy ticket. On approval, record it with `bun .safeword/hooks/write-review-stamp.ts --phase verify --review-id <review-id>` and follow DONE.md. Leave accurate evidence intact when a reviewer suggests clearer wording. If clarification is required, append it below the audit and resubmit the report. Correct false claims and repeat the audit if the audited evidence, findings or inspected change must change.
3. Record any outstanding decision in the closing ticket edit. Keep check details in the report.

The stop hook hard-blocks `phase: done` if verify.md is missing or empty.

**Avoid bloat.**
