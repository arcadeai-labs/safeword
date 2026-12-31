# Limit cleanup to requested targets

## Verify Checklist

- Targeted tests passed on the local branch. 59 script tests passed. ESLint and all five generated surface checks passed.
- PR scope matches the ticket. No new dependencies.
- Ran the script in preview and --yes modes with mock process tools for implicit, port, pattern and combined targets. Only the template hash changed in the lifecycle manifest.

Ran scripts/dev bun run --cwd packages/cli test tests/scripts/cleanup-zombies.test.ts twice. Both runs passed all 59 tests. With Vite the default search included port 5173, vite, playwright, chromium and electron. Explicit port skipped pattern searches. Custom patterns searched once with or without a port. Process signals were simulated.

**PR Scope:** ✅ The diff matches the ticket. CI on #115 awaits the separate dependency fix in #116.
