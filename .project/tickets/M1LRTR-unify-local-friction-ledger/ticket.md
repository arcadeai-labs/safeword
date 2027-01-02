---
id: M1LRTR
slug: unify-local-friction-ledger
type: task
parent: Z0ECHN
phase: done
status: done
created: 2026-12-30T22:00:00.000Z
last_modified: 2026-12-31T22:48:00.000Z
scope:
  - Replace the ~18.9k-LOC remote retro/relay/collector/filer/secretlint stack (`packages/retro-collector`, `packages/retro-relay`, `packages/cli/src/retro`, `stop-retro*.ts`, `safeword-retro-filer`, `project public-retros`) with a ~380-LOC local-only friction ledger (`<git-common-dir>/safeword/retros.jsonl`, `.safeword/retros.jsonl` outside Git) across all 6 supported hosts (`claude`, `codex`, `antigravity`, `grok-build`, `cursor`, `opencode`).
  - Expose deterministic Layer 1 capture (`hook_crash` via `installCrashCapture` and `cli_gap` via Commander unknown command/option handlers) plus qualitative Layer 2 capture (`/retro` and opt-in `"retro": true` `prompt-retro-nudge.ts` via `safeword retro record|list|clear`) with `O_APPEND | O_NOFOLLOW` concurrency/symlink hardening, `2 MiB` size ceiling, sanitized stack frames, and idempotent secret redaction.
  - Preserve Claude `Stop` scenario-handoff transitions unconditionally in `stop-quality.ts` after `stop-retro-filing.ts` removal.
  - Make Codex (`gpt-6.1-sol` -> `gpt-6.1-terra`) the default preferred cross-agent reviewer for every non-Codex host (`claude`, `antigravity`, `cursor`/`grok-build`, `opencode`), while `codex` keeps `claude` (`opus` -> `sonnet`) for cross-agent independence.
out_of_scope:
  - Milestones M2 through M6 of Epic `Z0ECHN` (`src/host-contract` retirement, 4-phase BDD collapse, synchronous review runner, ESLint preset unbundling, and v4.0 legacy delivery removal).
  - Mutating committed `plugin/` or `packages/cli/codex-plugin/` marketplace release snapshots prior to a CLI version bump.
done_when:
  - Remote retro packages, modules, hooks, subagents, workflows, and `@secretlint/*` runtime dependencies are removed (`-18,927` authored source LOC; `-60k+` net diff lines), and `safeword retro record|list|clear` operates locally with zero network egress.
  - Formal-methods invariants (`C1` ancestor-git isolation, `C2` slice-boundary fingerprint idempotence, `C4` concurrent cross-worktree `O_APPEND` preservation, `C5` symlink/hardlink refusal + secret redaction) hold across property and multi-process concurrency suites.
  - Every non-Codex author runtime (`claude`, `antigravity`, `cursor`, `opencode`) routes built-in cross-agent reviews to `codex` first, while `codex` routes to `claude` first, verified across CLI unit/wiring tests, BDD proof mappings, and Harbor runner policies.
  - Full end-to-end Harbor `delivery.run` feature-to-closed-ticket builds (`reservation`) pass `reward: 1` (`feature_works: 1`, `ticket_done: 1`, `conclusive: 1`) across Claude, Codex, and Antigravity (`agy`), alongside green lint, typecheck, depcruise, generated-surfaces, parity, host-contract, CLI-contract, BDD, and Vitest suites.
---

# Keep product friction local and default non-Codex reviews to Codex

**Goal:** Deliver Milestone M1 of Epic `Z0ECHN`—replacing the remote retro/collector/relay/filer subsystem with a fast, local-only friction ledger (`retros.jsonl`) across all hosts—and unify default cross-agent review routing on Codex for every non-Codex host.

**Parent References:** [Z0ECHN spec.md](../Z0ECHN-lean-native-plugin-core/spec.md)

## Work Log

- 2026-12-30T22:00:00.000Z Started M1 under Epic `Z0ECHN`: removed `packages/retro-collector`, `packages/retro-relay`, `packages/cli/src/retro/`, remote filing hooks/subagents/workflows, and `@secretlint/*` runtime dependencies; implemented unified local ledger (`packages/cli/templates/hooks/lib/self-report.ts`, `packages/cli/src/commands/retro.ts`, `prompt-retro-nudge.ts`, `/retro` skill & command) across Claude, Codex, Antigravity, Grok Build, Cursor, and OpenCode.
- 2026-12-31T19:30:00.000Z Ran `formal-methods` 5-claim executable verification (`C1`–`C5`): reproduced and fixed ancestor-`.git` leakage (`C1`), slice-boundary space non-idempotence (`C2`), 10-process read-modify-rename lost updates (`C4`, replaced with `O_APPEND | O_NOFOLLOW` + `2 MiB` ceiling + fold-on-read), and symlink/hardlink refusal + `/runtime/` stack sanitization + expanded secret redaction (`C5`).
- 2026-12-31T21:22:00.000Z Caught and fixed Claude `Stop` scenario-handoff regression in `stop-quality.ts` (`09d37c35e`) during live Harbor `delivery.run`; verified `3/3` full Harbor feature-to-closed-ticket builds green (`Claude`: `reward: 1`, `32m58s`; `Codex`: `reward: 1`, `1h26m52s`; `Antigravity`: `reward: 1`, `1h08m00s`).
- 2026-12-31T22:45:00.000Z Updated `packages/cli/src/review/policy.ts` and Harbor `expected_reviewer` so every non-Codex host (`claude`, `antigravity`, `cursor`/`grok-build`, `opencode`) defaults to `codex` first, while `codex` keeps `claude` first for cross-agent independence.
