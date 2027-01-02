---
id: NV2E8J
slug: judge-ready-by-the-right-checkout
type: task
phase: done
status: done
created: 2027-01-02T15:36:06.952Z
last_modified: 2027-01-02T15:36:06.952Z
---

# Check the code a pull request actually ships before it can be marked Ready

**Goal:** Marking a pull request Ready, opening one, and closing a Codex feature each check the checkout that holds the work

**Why:** Evidence for a different commit or checkout could let unfinished work through

**Scope:** `gh pr ready` and `gh pr create` are judged by the checkout and commit they ship: the named PR, `--head` branch or current branch. Closing a feature in Codex reads the scenarios beside the ticket being edited.

**Out of Scope:** Interpreting every shell program. The check catches an agent's honest mistakes; it is not a barrier against someone trying to get around it. It follows literal `cd`, `&&`, `||`, `;`, pipes, background jobs, `( … )` groups, and `env` prefixes. It does not follow computed paths, `{ … }` blocks, `if` or loops, functions, `export`, `eval`, scripts, or wrappers such as `sudo` and `nohup`. It assumes a `cd` succeeds unless `||` handles its failure, so a `cd` whose own redirection fails is misread, and it resolves `cd -P` without following symlinks. Plain `gh pr create` has no remote commit to compare, because it pushes the checkout.

**Done When:** Evidence from another checkout or commit is refused, a commit GitHub cannot report is refused, and verified work at the matching commit is still allowed.

**Tests:** `packages/cli/tests/hooks/pr-readiness-guard.test.ts`, `packages/cli/tests/integration/pr-readiness-delivery-gate.test.ts` and `packages/cli/tests/integration/codex-feature-close-checkout.test.ts`.

## Work Log

<!-- Progress history, not part of the accepted contract: record scope, Out of Scope, Done When, decisions, and inline task Tests above; log failed attempts and bug root causes below so retries do not loop. -->

- 2027-01-02T15:36:06.952Z Started: Created ticket NV2E8J
- Created after the first two fixes were written, as a follow-up from [pull request 126](https://github.com/arcadeai-labs/safeword/pull/126).
- Patching single `cd` shapes kept leaving cases Codex could find. Replaced with tracking where the shell may be after each operator, and compared with real bash on generated commands.
- Six review rounds. Every finding up to round five is fixed. Round six (Codex) still requested changes for the two `cd` limits named in Out of Scope: a failed redirection before `;`, and `cd -P` through a symlink followed by `..`. Both are recorded, not fixed, because each round was finding a rarer shell case and neither is a likely honest mistake.
- 2027-01-02 Phase: intake → done
