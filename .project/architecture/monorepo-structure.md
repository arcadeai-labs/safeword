# Monorepo Structure

`packages/cli` is the sole shipped workspace package. Native plugins for Claude Code, Codex, OpenCode, Grok Build / Cursor, and Antigravity are generated from canonical CLI templates in `packages/cli/templates/`. Claude skill verification tolerates YAML metadata reserialization while requiring exact body bytes; other payloads retain byte-exact verification.

## Local friction ledger (`retros.jsonl`)

Safeword records product friction strictly locally in `<git-common-dir>/safeword/retros.jsonl` (falling back to `<project>/.safeword/retros.jsonl` outside a Git checkout) with zero network egress, external collectors, relays, or upstream GitHub issue filing:

1. **Deterministic Layer 1 capture.** `templates/hooks/lib/self-report.ts` (`installCrashCapture`) records unhandled hook exceptions (`kind: "hook_crash"`, `category: "bug"`) across all host hook entrypoints using sanitized internal Safeword stack frames and secret redaction. Unknown Safeword CLI subcommands and flags record `kind: "cli_gap"` (`category: "gap"`).
2. **Qualitative Layer 2 capture (`/retro` and opt-in `retro: true`).** The host agent itself reflects in-context over recent `bug`, `rough-edge`, and `gap` friction—either on demand via `/retro` or via a non-blocking prompt nudge (`prompt-retro-nudge.ts`) when `.safeword/config.json` sets `"retro": true`—and records entries through `safeword retro record`.
3. **Concurrency and symlink safety.** Appends use `O_WRONLY | O_CREAT | O_APPEND | O_NOFOLLOW` with inode/link validation and a `2 MiB` ledger ceiling; `safeword retro list` folds records by deterministic fingerprint (`count`, `firstSeen`, `lastSeen`), and `safeword retro clear` removes the local ledger.

Earlier remote collection and relay architectures (`packages/retro-collector`, `packages/retro-relay`, and `safeword-retro-filer`) were retired in M1 of [Z0ECHN](../tickets/Z0ECHN-lean-native-plugin-core/spec.md); [collector-to-relay-ownership-transfer.md](collector-to-relay-ownership-transfer.md) is retained only as a historical record.
