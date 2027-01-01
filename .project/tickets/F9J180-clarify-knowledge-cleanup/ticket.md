---
id: F9J180
slug: clarify-knowledge-cleanup
type: feature
phase: done
status: done
scope:
  - Full uninstall follows an explicit ownership rule for project knowledge
out_of_scope:
  - Choosing a destructive policy by assuming the current implementation is correct
done_when:
  - Decide and document the treatment of untouched default and relocated knowledge templates
  - Keep edited and redirected files byte-identical across default and full reset
  - Make the preview, file effects, user documentation and code comments agree
product_plan_contract: v1
parent: P5PCW1
parent_job: protect-safeword-guarantees.TBU1
milestone: M1
created: 2026-12-22T04:43:17.607Z
last_modified: 2026-12-27T15:46:00.000Z
---

# Make full reset predictable for teams with project knowledge

**Goal:** Resolve whether untouched principles templates survive full cleanup and align the implementation, guidance and tests.

**See:** [spec.md](./spec.md) for personas, jobs-to-be-done, and outcomes.

## Evidence and acceptance checks

Policy decided and implemented: every `configKey`-backed project knowledge entry (`principles.md`, `personas.md`, `glossary.md`, `surfaces.md`, and configured `architecture` files, alongside `ARCHITECTURE.md` and `.project/architecture/**`) is preserved on `safeword uninstall --full` / `reset --full` regardless of whether its path is default or overridden and even when unedited right after `safeword install`.

`planConditionalManagedRemoval` in `packages/cli/src/reconcile.ts` now checks `if (definition.configKey !== undefined) continue;` directly, matching the contract documented in `computeUninstallPlan`. Regression coverage in `packages/cli/tests/reconcile-configured-paths.test.ts` exercises stock unedited bytes, edited bytes, and configured `architecture` paths across full uninstall.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope and decisions above. -->

- 2026-12-22T04:43:17.607Z Started: Created ticket F9J180
- 2026-12-22T04:44:17.912Z Linked findings and acceptance checks to [P5PCW1](../P5PCW1-protect-safeword-guarantees/ticket.md).
- 2026-12-27T15:46:00.000Z Completed: Preserved all `configKey`-backed project knowledge markdown files on full uninstall even when unedited (`reconcile.ts` + `reconcile-configured-paths.test.ts`).
