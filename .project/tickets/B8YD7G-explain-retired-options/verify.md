# Explain retired CLI options

## Verify Checklist

- Targeted tests passed on the local branch. 27 tests passed across CLI wiring, program and review routes. Typecheck and ESLint passed.
- PR scope matches the ticket. No new dependencies.
- 20 offline CLI cases checked JSON errors, exit status and command-specific hints. Human output was also exercised in wiring tests.

Ran scripts/dev bun run --cwd packages/cli test on tests/cli-protocol/{cli-wiring,cli-program,review-routes-wiring}.test.ts. All 27 passed, including setting and resetting review routes with --scope project. Ran package typecheck and ESLint on program.ts and cli-wiring.test.ts.

Compared the unchanged main CLI source in the lockfile checkout against this branch using scripts/dev bun packages/cli/src/cli.ts with --offline --no-input in text and JSON. Both exited 1 for each case and returned CLI_ARGUMENT_INVALID in JSON. Wiring assertions check install --scope=user suggests omitting --scope, uninstall --scope explains the project default, upgrade --no-migrate-namespace explains namespace retention and install --migrate-namespace names paths.projectRoot. Status --scope retained the generic error. The 20 JSON checks crossed install, upgrade, uninstall and status with --scope, --scope=user, --scope-x and both namespace flags.

**PR Scope:** ✅ The diff matches the ticket. CI on #114 awaits the separate dependency fix in #116.
