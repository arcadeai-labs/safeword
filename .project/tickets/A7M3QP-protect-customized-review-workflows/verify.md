# Protect customized review workflows

## Verify Checklist

- Targeted tests passed on the local branch. 159/159 tests passed across reconciliation, schema and lifecycle CLI wiring. CLI typecheck and lint passed.
- PR scope matches the ticket. No new dependencies.
- Checked 38 npm releases from 0.78.8 through 3.0.4. A customized 3.0.2 caller preserved both companions and produced one warning in text and JSON. The independent remote workflow remained eligible for removal.

Ran scripts/dev bun run --cwd packages/cli test with tests/reconcile.test.ts, tests/schema.test.ts and tests/cli-protocol/plan-remove-wiring.test.ts. All 159 passed. Uninstall dry runs identified four removals in each of 37 stock releases and only the remote workflow in the customized release.

Using scripts/dev bun packages/cli/src/cli.ts with --offline --agents=none --no-input --json in disposable Git projects, ran upgrade and uninstall (preview then --yes --plan with its returned ID). With the customized 3.0.2 caller both operations kept all three review files, removed the remote workflow and returned one RETIRED_WORKFLOWS_PRESERVED warning. With stock 3.0.3 both removed all four with no retention warning. Previews exited 2 for confirmation and both apply paths exited 0.

**PR Scope:** ✅ The diff matches the ticket. CI on #113 awaits the separate dependency fix in #116.
