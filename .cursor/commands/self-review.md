---
description: Self-review the spec inline and earn its Tier 1 review stamp (project)
---

# Self-Review

Review the artifact you just authored, then earn its review stamp so the next
step is unblocked. This is Tier 1 — a fast, built-in first pass: you review
your own work, no sub-agent involved. Tier 2 (the phase-exit review) is the
independent check; that happens separately.

## Review the spec

Use the active project's concrete root path as the working directory for shell
calls. Run `bun .safeword/hooks/resolve-project-knowledge.ts` and read
the current configured principles, personas, and surfaces it returns. Do not
rely on paths or content remembered from intake.

Read the active ticket's `spec.md` and check, against `personas.md` and the
ticket's `scope` / `out_of_scope`: every JTBD resolves to a real persona and
reads as a genuine job; each JTBD has ≥1 observable, product-level numbered Rule
(or legacy Acceptance Criterion); the criteria cover scope and stop at
`out_of_scope`; no implementation detail leaks into spec prose. If the review
surfaces a fix, edit `spec.md` and review the updated version.

## Earn the stamp

After reviewing the final `spec.md`, run the stamp helper as a normal shell
tool call.

```bash
bun .safeword/hooks/write-review-stamp.ts spec
```

Confirm the helper prints `[skill-invocation-log] review stamped for spec.md ✓`
before advancing. If it cannot write the stamp, resolve the error and retry.
The stamp binds to the spec's exact content. Any edit requires a fresh review
and stamp.

## Skip valve

Trivial or docs-only? Log a skip with a reason instead — it clears the same gate
and records why. To skip, pass `--skip "<reason>"` as one quoted argument. A
reason is required — an empty one won't clear the gate:

```bash
bun .safeword/hooks/write-review-stamp.ts spec --skip "<why this spec needs no review>"
```
