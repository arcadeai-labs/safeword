# Startup retro provenance and legacy hook authority

Covers: startup, SessionStart, retro provenance, legacy Claude hooks, native plugin migration

The retro ledger's installation version or dogfood SHA describes the context at filing time. A session may have started on a different checkout, before an upgrade or merge. The active hook bytes matter when reproducing a startup report.

For a recurring message that main already appears to fix, replay the reported release's hook from its Git tag using the same project layout, then replay the current hook. For a dogfood SHA that is a merge, inspect the first parent as well as the merged tree.

Native Claude migration adds another boundary. `viableLegacyAuthority` in `packages/cli/src/claude-plugin/runtime/dispatch.ts` suppresses the native event group when a recognized historical hook and file are present. A current plugin can therefore coexist with old startup warnings until migration completes. Test the current dispatcher with isolated Claude config, plugin data, and the archived project settings if that distinction matters.

Example: the v0.83.1 hook triple reproduced deprecated `architecture`, false Biome lint warnings, and `vunknown`. Main fixed the first two, but the native plugin's version banner still read a missing project marker. Replaying each entry point exposed the independent defect without duplicating the earlier fixes.

For architecture rewrites, replay startup before and after installing dependencies. Harbor's Python virtual environment introduced dependency-owned Prisma schemas that changed the architecture fingerprint despite an unchanged source tree. Comparing with the environment temporarily outside the project proved the dependency-installation cause. A project-owned schema must still change the fingerprint after that environment is excluded.

See [quiet-startup-health](../tickets/FE3JQB-quiet-startup-health/ticket.md) for the report cluster and reproduction evidence.
