# One Safeword CLI lookup for every hook

**Status:** Accepted
**Date:** 2026-10-13

**Context.** Hooks previously resolved the CLI independently. Trust checks (the GREEN receipt guard, the retrospective gate) accepted only a plugin path, so they failed wherever hooks run from project files (Cursor, project-local delivery; #5807, #5026). Action hooks fell back to `bunx safeword@latest` or an unpinned `bunx safeword`, which can run a different version than the installed hooks and downloads from npm on demand. The Claude plugin generator rewrote those `@latest` strings at build time.

**Decision.** `hooks/lib/safeword-cli.ts` is the only place hooks resolve the CLI. `trustedSafewordClis` serves trust checks and never returns a CLI the project can edit. The resolver identifies a running plugin from `SAFEWORD_PLUGIN_CLI` or `CLAUDE_PLUGIN_ROOT`. When a skill runs a bundled helper from Bash, the resolver can also identify the plugin from the module’s own `<plugin>/runtime/hooks/lib/` path. Only that plugin’s bundled CLI qualifies. If the copy is missing or the project can write to it, the resolver returns no CLI. Another build with the same version string can produce a different fingerprint and reject approved receipts as stale (#7501). Hosts without a plugin get the Codex plugin cache for the pinned version, then `bunx safeword@<.safeword/version>` run from the home directory so project files cannot shadow it. `safewordClis` serves plain actions: this repo's source (only when the checkout is the `safeword` package, so Safeword's own development runs its edits), the plugin's bundled copy, the installed `node_modules/.bin/safeword` (only when it is the pinned version), then the same pinned `bunx`.

**Reviews in Safeword's own checkout.** A gate accepts only the trusted build's fingerprint, so a review run from source between releases can't clear it. `reviewClis` therefore tries the trusted builds first in this checkout and the source last. Elsewhere it matches `safewordClis`. To try unreleased reviewer instructions, run the source CLI directly; that review does not clear a gate. Trust checks also pass the trusted CLI the running agent's name when the environment confirms it. The CLI then checks only the planning guide that agent reads. An unconfirmed agent gets every check.

**Consequences.** Plugin hosts (Claude Code, Codex) keep running their own bundled copy. Hosts without a plugin run exactly the installed version, and the first `bunx` run may need the network. No hook runs `@latest`; a hook with no resolvable CLI skips its action, and trust checks fail closed. Auto-upgrade still deliberately runs the newest version.

**Where the project's version lives.** Only hooks copied into a project and an installed cloud test workflow read `.safeword/version`, so install writes it only for them and removes it elsewhere. Setting up that workflow writes it too. Without the file, the `safeword` entry in `package.json` answers for the project in status, the downgrade check and auto-upgrade. Plugin hooks never read either; error reports name the running plugin's version.

**Alternatives.** Drop the plugin bundles and always use `bunx`: rejected because plugins then depend on npm at hook time and could drift from their own version. Add `bunx` only to the GREEN guard: rejected because the other copies would keep drifting.

**Reassess when.** Cursor ships a plugin with a bundled runtime, or a host exposes the plugin's own runtime path to project-delivered hooks.

**Implementation.** Tickets `8VG20K` and `PZ3KSC`; `hooks/lib/safeword-cli.ts`, its unit and contract tests, and the GREEN guard, retrospective gate, review runner, architecture, learnings, retro, lint, and test-runner call sites.
