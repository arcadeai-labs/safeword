---
name: self-review
description: Runs when safeword's review gate asks for a spec review — an inline
  self-review of the just-authored spec.md that earns its Tier 1 review stamp.
  Not a user-facing entry point, and never spawns a sub-agent.
user-invocable: false
---

## Packaged runtime

Resolve [the bundled Safeword runtime](../../runtime/cli.js) relative to this containing asset, not the project working directory.
Before each shell block, assign SAFEWORD_PLUGIN_RUNTIME to that resolved absolute file path in a separate shell statement ending with a semicolon, then invoke the helper in that same shell call.
Do not use `SAFEWORD_PLUGIN_RUNTIME=... bun "$SAFEWORD_PLUGIN_RUNTIME" ...`: the shell expands the argument before applying that environment assignment.
Keep PROJECT_DIR bound to the actual project. Never substitute a project helper or another agent cache.

# Self-Review

Review the artifact you just authored, then earn its review stamp so the next
step is unblocked. This is **Tier 1** — a fast, built-in first pass: you review
your own work, no sub-agent involved. Tier 2 (the phase-exit review) is the
independent check; that happens separately.

**Stakes set depth.** Tier 2 may never run — review as if your stamp is the last
word before code gets built on this spec, because often it is. Cheap floor means
fast, not shallow.

## Review the spec

Use the active project's concrete root path as the working directory for shell
calls. Run `bun "$SAFEWORD_PLUGIN_RUNTIME" project review-knowledge --json` and use its
current `principles`, `personas`, and `surfaces` source paths and content—not
labels remembered from intake. These resolve from `paths.principles`,
`paths.personas`, and `paths.surfaces` when configured. Read those sources with the active ticket's
`spec.md` and `scope` / `out_of_scope` frontmatter:

- **Every JTBD resolves to a real persona** and reads as a genuine job (`When
I…, I want…, so I can…`), not a restated feature.
- **Each JTBD carries ≥1 numbered Rule** (or legacy Acceptance Criterion)
  stating an observable, product-level invariant — not an implementation detail.
- **The criteria cover the ticket's scope** and stop at its `out_of_scope` line —
  no silent scope creep, no orphan capability.
- **Every affected surface resolves against the configured surfaces inventory**
  or is explicitly marked spec-local; no invented reusable context and no
  configured surface silently renamed in `spec.md`.
- **Nothing leaks implementation** (file names, function names, libraries) into
  spec-level prose.
- **A Product Plan owner's Killer Demo earns its payoff**, using the
  [intake standard](../../skills/bdd/references/DISCOVERY.md#killer-demo): check the value and its
  visible proof, not just filled fields. A child contribution does not need a
  second demo.

If the review surfaces a fix, edit `spec.md` and review the updated version.

## Earn the stamp

After reviewing the final `spec.md`, run the stamp helper as a normal shell
tool call.

```bash
bun "$SAFEWORD_PLUGIN_RUNTIME" project runtime write-review-stamp -- spec
```

Confirm the helper prints `[skill-invocation-log] review stamped for spec.md ✓`
before advancing. If it cannot write the stamp, resolve the error and retry.
The stamp binds to the spec's exact content. Any edit requires a fresh review
and stamp.

## Skip valve

If the artifact is genuinely trivial to review (boilerplate, a docs-only
change), log a skip with a reason instead of a review — it clears the same gate
and records why:

```bash
bun "$SAFEWORD_PLUGIN_RUNTIME" project runtime write-review-stamp -- spec --skip "<why this spec needs no review>"
```

To skip, pass `--skip "<reason>"` as one quoted argument. A reason is required — an empty one won't clear the gate.
